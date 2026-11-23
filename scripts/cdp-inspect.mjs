// Read-only CDP diagnostics. Uses Node 22's built-in WebSocket; no npm install.
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const endpoint = process.argv[2] || 'ws://127.0.0.1:62000';
const parsed = new URL(endpoint);
if (!['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname) || parsed.protocol !== 'ws:') {
  throw new Error('Only a local ws:// debugging endpoint is supported');
}
const ws = new WebSocket(endpoint);
const pending = new Map();
const contexts = new Map();
const scripts = new Map();
let sequence = 0;
let paused = false;
ws.addEventListener('message', ({ data }) => {
  let message;
  try { message = JSON.parse(data); } catch { return; }
  if (message.id) {
    const task = pending.get(message.id);
    if (task) {
      pending.delete(message.id);
      clearTimeout(task.timer);
      message.error ? task.reject(new Error(message.error.message)) : task.resolve(message.result);
    }
  }
  if (message.method === 'Runtime.executionContextCreated') {
    const c = message.params.context;
    contexts.set(c.id, { id: c.id, name: c.name, origin: c.origin });
  }
  if (message.method === 'Runtime.executionContextDestroyed') contexts.delete(message.params.executionContextId);
  if (message.method === 'Runtime.executionContextsCleared') contexts.clear();
  if (message.method === 'Debugger.scriptParsed') {
    const s = message.params;
    // Avoid saving URL queries, which can carry session data.
    scripts.set(s.scriptId, { scriptId: s.scriptId, url: (s.url || '').split(/[?#]/)[0], executionContextId: s.executionContextId });
  }
  if (message.method === 'Debugger.paused') paused = true;
  if (message.method === 'Debugger.resumed') paused = false;
});
function command(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`${method}: no miniapp response within 10s`)); }, 10000);
    pending.set(id, { resolve, reject, timer });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
try {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Connection timed out')), 5000);
    ws.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
    ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('Cannot connect to local debugger')); }, { once: true });
  });
  await command('Runtime.enable');
  await command('Debugger.enable');
  const checks = [];
  for (const context of contexts.values()) {
    try {
      const result = await command('Runtime.evaluate', {
        contextId: context.id,
        expression: 'JSON.stringify({wx:typeof wx,cloud:typeof wx!=="undefined"&&typeof wx.cloud,callFunction:typeof wx!=="undefined"&&typeof wx.cloud?.callFunction,savedContext:typeof globalThis.__cardListPOC!=="undefined",savedOutput:typeof globalThis.__cardListOutput!=="undefined"})',
        returnByValue: true,
        timeout: 3000,
      });
      checks.push({ contextId: context.id, status: result.exceptionDetails ? 'evaluation_error' : JSON.parse(result.result.value) });
    } catch (error) { checks.push({ contextId: context.id, error: error.message }); }
  }
  const output = resolve('runs', `cdp-inspect-${Date.now()}.json`);
  await mkdir(resolve('runs'), { recursive: true });
  await writeFile(output, JSON.stringify({ checkedAt: new Date().toISOString(), paused, contexts: [...contexts.values()], checks, scripts: [...scripts.values()] }, null, 2));
  console.log(JSON.stringify({ output, paused, contexts: contexts.size, scripts: scripts.size, checks }, null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally { ws.close(); }
