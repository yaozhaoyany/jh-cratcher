import { promises } from "node:fs";
import { EventEmitter } from "node:events";
import path from "node:path";
import * as frida from "frida";
import WebSocket, { WebSocketServer } from "ws";

import { platform } from "./platform";
import { parse_cli_options, CliOptions } from "./cli";
import { create_logger, Logger } from "./logger";
import { createLoopbackServers } from './loopback';

// IPC can close before Frida emits its final detach event.
const sendToParent = (message: any) => {
    if (!process.connected || !process.send) return;
    try { process.send(message, () => {}); } catch (_) { /* parent is gone */ }
};

const codex = require("./third-party/RemoteDebugCodex.js");
const messageProto = require("./third-party/WARemoteDebugProtobuf.js");

class DebugMessageEmitter extends EventEmitter {}

type HookConfig = {
    Version: number;
    LoadStartHookOffset: string;
    CDPFilterHookOffset: string;
    CastToJsonHookOffset?: string;
    SceneOffsets?: number[];
    MiniAppConfigStructOffsets?: {
        LaunchConfigOffsets:number[];
        RemoteDebugConfigOffsets:number[];
        SceneOffset:number;
        WebSocketURLStringOffset:number;
        RemoteDebugModeOffset:number;
    };
};

const debugMessageEmitter = new DebugMessageEmitter();

const bufferToHexString = (buffer: ArrayBuffer) => {
    return Array.from(new Uint8Array(buffer))
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
};

const debugServer = (options: CliOptions, logger: Logger): WebSocketServer  => {
    const servers = createLoopbackServers(options.debugPort,(host,error)=>{
        sendToParent({type:'bridge-diagnostic',data:{stage:'listener-error',host,error:error.message}});
        logger.error('[server] loopback listener error',host,error.message);
    });
    const wss = servers.primary;
    logger.info(
        `[server] debug server running on ws://localhost:${options.debugPort}`,
    );
    logger.info(`[server] debug server waiting for miniapp to connect...`);

    let messageCounter = 0;

    const onMessage = (message: ArrayBuffer) => {
        logger.main_debug(
            `[miniapp] client received raw message (hex): ${bufferToHexString(message)}`,
        );
        let unwrappedData: any = null;
        try {
            const decodedData =
                messageProto.mmbizwxadevremote.WARemoteDebug_DebugMessage.decode(
                    message,
                );
            unwrappedData = codex.unwrapDebugMessageData(decodedData);
            logger.main_debug(`[miniapp] [DEBUG] decoded data:`);
            logger.main_debug(unwrappedData);
        } catch (e) {
            logger.error(`[miniapp] miniapp client err: ${e}`);
        }

        if (unwrappedData === null) {
            return;
        }

        if (unwrappedData.category === "chromeDevtoolsResult") {
            // need to proxy to CDP client
            debugMessageEmitter.emit("cdpmessage", unwrappedData.data.payload);
        }
    };

    for (const server of servers.all) server.on("connection", (ws: WebSocket) => {
        logger.info("[miniapp] miniapp client connected");
        sendToParent({type:"bridge-status",phase:"miniapp-connected"});
        ws.on("message", onMessage);
        ws.on("error", (err) => {
            logger.error("[miniapp] miniapp client err:", err);
        });
        ws.on("close", () => {
            logger.info("[miniapp] miniapp client disconnected");
            const remaining=servers.clients().filter(client=>client.readyState===WebSocket.OPEN).length;
            sendToParent({type:"bridge-status",phase:remaining?'miniapp-client-closed':'miniapp-disconnected',remaining});
        });
    });

    debugMessageEmitter.on("proxymessage", (message: string) => {
        servers.clients().forEach((client) => {
                if (client.readyState === WebSocket.OPEN) {
                    // encode CDP and send to miniapp
                    // wrapDebugMessageData(data, category, compressAlgo)
                    const rawPayload = {
                        jscontext_id: "",
                        op_id: Math.round(100 * Math.random()),
                        payload: message.toString(),
                    };
                    logger.main_debug(rawPayload);
                    const wrappedData = codex.wrapDebugMessageData(
                        rawPayload,
                        "chromeDevtools",
                        0,
                    );
                    const outData = {
                        seq: ++messageCounter,
                        category: "chromeDevtools",
                        data: wrappedData.buffer,
                        compressAlgo: 0,
                        originalSize: wrappedData.originalSize,
                    };
                    const encodedData =
                        messageProto.mmbizwxadevremote.WARemoteDebug_DebugMessage.encode(
                            outData,
                        ).finish();
                    client.send(encodedData, { binary: true });
                }
            });
    });
    return wss;
};

const proxyServer = (options: CliOptions, logger: Logger): WebSocketServer => {
    const wss = new WebSocketServer({ port: options.cdpPort });
    logger.info(
        `[server] proxy server running on ws://localhost:${options.cdpPort}`,
    );
    logger.info(
        `[server] link: devtools://devtools/bundled/inspector.html?ws=127.0.0.1:${options.cdpPort}`,
    );

    const onMessage = (message: string) => {
        debugMessageEmitter.emit("proxymessage", message);
    };

    wss.on("connection", (ws: WebSocket) => {
        logger.info("[cdp] CDP client connected");
        ws.on("message", onMessage);
        ws.on("error", (err) => {
            logger.error("[cdp] CDP client err:", err);
        });
        ws.on("close", () => {
            logger.info("[cdp] CDP client disconnected");
        });
    });

    debugMessageEmitter.on("cdpmessage", (message: string) => {
        wss &&
            wss.clients.forEach((client) => {
                if (client.readyState === WebSocket.OPEN) {
                    // send CDP message to devtools
                    client.send(message);
                }
            });
    });
    return wss;
};

const autoDetectConfig = async (
    session: frida.Session,
    projectRoot: string,
    wmpfVersion: number,
): Promise<HookConfig> => {
    let detectorContent: string;
    try {
        detectorContent = (
            await promises.readFile(
                path.join(
                    projectRoot,
                    "frida/autodetect",
                    process.platform === 'win32' ? 'modern-win32.js' : `${process.platform}.js`,
                ),
            )
        ).toString();
    } catch (e) {
        throw new Error("[frida] auto-detect script not found");
    }

    const detector = await session.createScript(detectorContent);
    const detectedConfig = new Promise<Omit<HookConfig, "Version">>(
        (resolve, reject) => {
            detector.message.connect((message: frida.Message) => {
                if (message.type === "error") {
                    reject(
                        new Error(
                            `[frida] auto-detect failed: ${message.description}`,
                        ),
                    );
                    return;
                }

                const payload = message.payload as {
                    type?: string;
                    config?: Omit<HookConfig, "Version">;
                    error?: string;
                };
                if (payload.type === "jh-scene-analysis") {
                    sendToParent({type:"bridge-diagnostic",data:message.payload});
                }
                if (payload.type === "wmpf-offsets" && payload.config) {
                    sendToParent({type:"bridge-status",phase:"offsets-detected",version:wmpfVersion,config:payload.config});
                    resolve(payload.config);
                } else if (payload.type === "wmpf-offsets-error") {
                    reject(
                        new Error(
                            `[frida] auto-detect failed: ${payload.error ?? "unknown error"}`,
                        ),
                    );
                }
            });
        },
    );

    try {
        await detector.load();
        return { Version: wmpfVersion, ...(await detectedConfig) };
    } finally {
        await detector.unload();
    }
};

const fridaServer = async (options: CliOptions, logger: Logger): Promise<frida.Session> => {
    const localDevice = await frida.getLocalDevice();
    const { pid: wmpfPid, version: wmpfVersion } = await platform.findWmpfProcess()
    sendToParent({type:"bridge-status",phase:"runtime-detected",version:wmpfVersion,pid:wmpfPid});

    // attach to process
    const session = await localDevice.attach(wmpfPid);
    session.detached.connect((reason,crash)=>{
        sendToParent({type:'bridge-diagnostic',data:{stage:'runtime-detached',reason,summary:crash?.summary}});
    });

    // find hook script
    const projectRoot = path.resolve(__dirname, "..");
    let scriptContent: string | null = null;
    try {
        scriptContent = (
            await promises.readFile(path.join(projectRoot, "frida/modern-hook.js"))
        ).toString();
    } catch (e) {
        throw new Error("[frida] hook script not found");
    }

    let configContent: string | null = null;
    if (options.autoDetect) {
        logger.info(`[frida] auto-detecting hook offsets...`);
        const config = await autoDetectConfig(session, projectRoot, wmpfVersion);
        configContent = JSON.stringify(config);
        logger.info(`[frida] detected hook offsets: ${configContent}`);
    } else {
        try {
            configContent = (
                await promises.readFile(
                    path.join(
                        projectRoot,
                        `frida/config/${process.platform}`,
                        `addresses.${wmpfVersion}.json`,
                    ),
                )
            ).toString();
            configContent = JSON.stringify(JSON.parse(configContent));
        } catch (e) {
            throw new Error(`[frida] version config not found: ${wmpfVersion}`);
        }
    }

    if (scriptContent === null || configContent === null) {
        throw new Error("[frida] unable to find hook script");
    }

    // load script
    const script = await session.createScript(
        scriptContent.replace("@@CONFIG@@", configContent),
    );
    script.message.connect((message: frida.Message) => {
        if (message.type === "error") {
            sendToParent({type:'bridge-diagnostic',data:{stage:'hook-error',error:message.description,stack:message.stack}});
            logger.error("[frida client]", message);
            return;
        }
        if (message.type === 'send' && (typeof message.payload === 'string' && /^\[(hook|inteceptor)\]/.test(message.payload))) {
            sendToParent({type:'bridge-diagnostic',data:{stage:'hook-event',message:message.payload}});
        }
        logger.frida_debug("[frida client]", message.payload);
    });
    await script.load();
    sendToParent({type:"bridge-status",phase:"runtime-ready",version:wmpfVersion});
    logger.info(
        `[frida] script loaded, WMPF version: ${wmpfVersion}, pid: ${wmpfPid}`,
    );
    logger.info(`[frida] you can now open any miniapps`);
    return session;
};

const main = async () => {
    const options = parse_cli_options();
    const logger = create_logger(options);
    const debugWss = debugServer(options, logger);
    // jh-cratcher adaptation: CDP travels over parent/child IPC, no proxy listener.
    const proxyWss = { close() {} };
    process.on("message", (message: any) => {
        if (message?.type === "cdp") debugMessageEmitter.emit("proxymessage", JSON.stringify(message.payload));
    });
    debugMessageEmitter.on("cdpmessage", (message: string) => {
        try { sendToParent({ type: "cdp", payload: JSON.parse(message) }); } catch (_) {}
    });
    const fridaSession = await fridaServer(options, logger);

    const shutdown = async () => {
        logger.info("[server] shutting down...");
        debugWss.close();
        proxyWss.close();
        await fridaSession.detach();
        process.exit(0);
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
    process.on("disconnect", shutdown);
};

(async () => {
    await main();
})();
