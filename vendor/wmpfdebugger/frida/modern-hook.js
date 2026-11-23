const getPlatform = () => {
    // retval: "windows" | "linux" | "darwin"
    return Process.platform;
}
const getMainModule = (version) => {
    const osPlatform = getPlatform();
    if (osPlatform === 'windows') {
        if (version >= 13331) {
            return Process.findModuleByName("flue.dll");
        }
        return Process.findModuleByName("WeChatAppEx.exe");
    } else if (osPlatform === 'linux') {
        return Process.findModuleByName("WeChatAppEx");
    } else if (osPlatform === 'darwin') {
        return Process.findModuleByName("WeChatAppEx Framework");
    }
};
const patchCDPFilter = (base, config) => {
    // xref: SendToClientFilter OR devtools_message_filter_applet_webview.cc
    // xref: CastToJson
    if (config.CastToJsonHookOffset) {
        // credit: @Redbeanw44602, pr #262
        const osPlatform = getPlatform();
        if (osPlatform === "windows" || osPlatform === "darwin") {
            // TODO: this was not tested on darwin
            const castToJsonFunc = new NativeFunction(
                base.add(config.CastToJsonHookOffset),
                "pointer",
                ["pointer", "pointer"]
            );
            const callback = new NativeCallback(function(thiz, jsonOut, cborInput) {
                castToJsonFunc(jsonOut, cborInput);
                return jsonOut;
            }, "pointer", ["pointer", "pointer", "pointer"]);
            Interceptor.replace(base.add(config.CDPFilterHookOffset), callback);
        }
        if (osPlatform === "linux") {
            const castToJsonFunc = new NativeFunction(
                base.add(config.CastToJsonHookOffset),
                "pointer",
                ["pointer", "pointer", "pointer"]
            );
            const callback = new NativeCallback(function (jsonOut, thiz, cborInput, cborLen) {
                castToJsonFunc(jsonOut, cborInput, cborLen)
                return jsonOut
            }, "pointer", ["pointer", "pointer", "pointer", "pointer"]);
            Interceptor.replace(base.add(config.CDPFilterHookOffset), callback);
        }
        return;
    }
    // legacy flue fallback
    const offset = config.CDPFilterHookOffset;
    Interceptor.attach(base.add(offset), {
        onLeave(retval_) {
            // see https://github.com/evi0s/WMPFDebugger/pull/262
            const retval = getPlatform() == 'windows'
                ? retval_.readPointer()
                : retval_;
            if (retval.isNull()) return;
            try {
                const val = retval.add(8).readU32();
                send(`[patch] CDP filter on leave, retval+8 = ${val}`);
                if (val === 6) {
                    retval.add(8).writeU32(0x0);
                    send("[patch] CDP filter patched");
                }
            } catch (e) {
                send(`[patch] CDP filter error: ${e}`);
            }
        }
    });
};
// Record decisions before returning: a load event alone does not mean the
// launch scene passed the upstream allowlist or a connection was initialized.
const reportedLaunchDecisions = new Set();
const reportLaunchDecision = (a1, scene, mode, decision) => {
    const key = `${a1}:${scene}:${mode}:${decision}`;
    if (reportedLaunchDecisions.has(key)) return;
    if (reportedLaunchDecisions.size >= 256) reportedLaunchDecisions.clear();
    reportedLaunchDecisions.add(key);
    send(`[hook] launch decision: scene=${scene}, mode=${mode}, action=${decision}`);
};
const handleOnLoadStart = (a1, config) => {
    let miniappLaunchConfigPtr;
    let remoteDebugConfigPtr;
    let miniappScenePtr;

    const structOffsets = config.MiniAppConfigStructOffsets
        ? config.MiniAppConfigStructOffsets
        : config.SceneOffsets;
    // legacy scene config
    if (config.SceneOffsets) {
        miniappLaunchConfigPtr = a1
            .add(structOffsets[0])
            .readPointer()
            .add(structOffsets[1])
            .readPointer()
            .add(structOffsets[2])
            .readPointer();
        remoteDebugConfigPtr = miniappLaunchConfigPtr
            .add(structOffsets[3])
            .readPointer()
            .add(structOffsets[4])
            .readPointer();
        miniappScenePtr = remoteDebugConfigPtr.add(structOffsets[5]);
    } else {
        // later wmpf builds (win32)
        const launchConfigOffsets = structOffsets.LaunchConfigOffsets;
        const remoteDebugConfigOffsets = structOffsets.RemoteDebugConfigOffsets;
        miniappLaunchConfigPtr = a1
            .add(launchConfigOffsets[0])
            .readPointer()
            .add(launchConfigOffsets[1])
            .readPointer()
            .add(launchConfigOffsets[2])
            .readPointer();
        remoteDebugConfigPtr = miniappLaunchConfigPtr
            .add(remoteDebugConfigOffsets[0])
            .readPointer()
            .add(remoteDebugConfigOffsets[1])
            .readPointer();
        miniappScenePtr = remoteDebugConfigPtr.add(structOffsets.SceneOffset);
    }
    // 1000: from issue #83 <-- will crash the process
    // 1007: from issue #80
    // 1008: from issue #53
    // 1011: scan QR code
    // 1012: recognize QR code from long-pressed image (issue #128)
    // 1027: from issue #78
    // 1035: from issue #78
    // 1037: opened from another mini program
    // 1053: from issue #25
    // 1074: from issue #32
    // 1145: from search
    // 1178: from phone (issue #117)
    // 1256: from recent
    // 1260: from frequently used
    // 1302: from services
    // 1308: minigame?
    const sceneNumberArray = [
        1005, 1007, 1008, 1011, 1012, 1027, 1035, 1037, 1053, 1074, 1145, 1178,
        1256, 1260, 1302, 1308,
    ];
    const scene = miniappScenePtr.readInt();
    // Observed in the Windows 26134 desktop launchapplet URI path;
    // the modern detector also recovered this layout from the local 26514 PE.
    // (auto-dgm-BT-24-1795008001017.json.bridge.json). Keep this adaptation
    // separate from the upstream legacy/multiplatform scene allowlist.
    const desktopShortcut = scene === 1023 && getPlatform() === 'windows' &&
        [26134,26514].includes(config.Version) && !!config.MiniAppConfigStructOffsets;
    const mode = config.MiniAppConfigStructOffsets
        ? remoteDebugConfigPtr.add(structOffsets.RemoteDebugModeOffset).readInt()
        : 'legacy';
    if (!sceneNumberArray.includes(scene) && !desktopShortcut &&
        !(config.MiniAppConfigStructOffsets && scene === 1101)) {
        reportLaunchDecision(a1, scene, mode, 'skip-unsupported-scene');
        return false;
    }
    if (config.MiniAppConfigStructOffsets && miniappScenePtr.readInt() === 1101) {
        const existingMode = remoteDebugConfigPtr.add(structOffsets.RemoteDebugModeOffset).readInt();
        const existingUrl = miniappLaunchConfigPtr.add(structOffsets.WebSocketURLStringOffset);
        const tag = existingUrl.add(23).readS8();
        const length = tag < 0 ? Number(existingUrl.add(8).readU64().toString()) : tag;
        if (existingMode === 1 && length === 19) {
            const buffer = tag < 0 ? existingUrl.readPointer() : existingUrl;
            if (buffer.readUtf8String(length) === "ws://localhost:9421") {
                reportLaunchDecision(a1, scene, mode, 'skip-existing-config');
                return false;
            }
        }
    }
    reportLaunchDecision(a1, scene, mode, 'configure-debug');
    send(`[hook] scene: ${scene}`);
    send("[hook] hook scene condition -> 1101");
    miniappScenePtr.writeInt(1101);

    if (config.SceneOffsets) {
        // legacy path, we are done here
        return true;
    }
    // setup the websocket back connection URL for new flue builds
    // it's now adjustable as well :)
    const websocketUrl = "ws://localhost:9421";
    const websocketUrlStringPtr = miniappLaunchConfigPtr
            .add(structOffsets.WebSocketURLStringOffset);
    const stringMarker = websocketUrlStringPtr.add(23).readS8();
    if (stringMarker < 0) {
        // long representation: { data pointer, length, capacity | high bit }.
        const capacity = websocketUrlStringPtr.add(16).readU64().and('0x7fffffffffffffff');
        if (capacity.compare(uint64(websocketUrl.length + 1)) < 0 || websocketUrlStringPtr.readPointer().isNull()) {
            throw new Error('WebSocket URL string buffer has insufficient capacity');
        }
        websocketUrlStringPtr.readPointer().writeUtf8String(websocketUrl);
        websocketUrlStringPtr.add(8).writeU64(websocketUrl.length);
    } else {
        // short representation: 23 inline bytes followed by a one-byte length.
        if (websocketUrl.length > 22) throw new Error('WebSocket URL exceeds inline string capacity');
        websocketUrlStringPtr.writeUtf8String(websocketUrl);
        websocketUrlStringPtr.add(23).writeU8(websocketUrl.length);
    }
    send(`[hook] websocket url -> ${websocketUrl}`);
    const remoteDebugModePtr = remoteDebugConfigPtr
            .add(structOffsets.RemoteDebugModeOffset);
    send(`[hook] remote debug mode: ${remoteDebugModePtr.readInt()} -> 1`);
    remoteDebugModePtr.writeInt(1);
    return true;
};
const patchOnLoadStart = (base, config) => {
    // xref: AppletIndexContainer::OnLoadStart
    Interceptor.attach(base.add(config.LoadStartHookOffset), {
        onEnter(args) {
            send(
                `[inteceptor] AppletIndexContainer::OnLoadStart onEnter, ` +
                `indexContainer.this: ${args[0]}`,
            );
            // Only force initialization when configuration actually changed.
            const changed = handleOnLoadStart(args[0], config);
            if (changed && args[1].and(0xff).toInt32() !== 1) {
                args[1] = args[1].and(ptr("0xffffffffffffff00")).or(1);
            }
        },
        onLeave(retval) {
            // do nothing
        },
    });
};
const parseConfig = () => {
    const rawConfig = `@@CONFIG@@`;
    if (rawConfig.includes("@@")) {
        // test addresses
        return {
            Version: 18955,
            LoadStartHookOffset: "0x25B52C0",
            CDPFilterHookOffset: "0x30248B0",
            SceneOffsets: [1408, 1344, 488],
        };
    }
    return JSON.parse(rawConfig);
};
const main = () => {
    const config = parseConfig();
    const mainModule = getMainModule(config.Version);
    patchOnLoadStart(mainModule.base, config);
    patchCDPFilter(mainModule.base, config);
};

main();
