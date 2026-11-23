// Inspect a miniapp. --request-pause can pause it; never resumes or steps.
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const url = process.argv.slice(2).find(arg => !arg.startsWith('--')) || 'ws://127.0.0.1:62000';
const requestPause = process.argv.includes('--request-pause');
const address = new URL(url);
if (address.protocol !== 'ws:' || !['127.0.0.1', 'localhost', '[::1]'].includes(address.hostname)) throw new Error('Local CDP only');
const socket = new WebSocket(url);
// WMPFDebugger broadcasts replies to all clients. Avoid ordinary DevTools IDs.
let nextId = 100000000 + Math.floor(Math.random() * 900000000);
const pending = new Map();
const scripts = new Map();
let pause;
const diagnostics = {};
const eventCounts = {};
socket.addEventListener('message', ({data}) => {
  let event;
  try { event = JSON.parse(data); } catch { return; }
  if (event.method) eventCounts[event.method] = (eventCounts[event.method] || 0) + 1;
  if (event.id && pending.has(event.id)) {
    const task = pending.get(event.id);
    pending.delete(event.id);
    clearTimeout(task.timer);
    event.error ? task.reject(new Error(event.error.message)) : task.resolve(event.result);
  }
  if (event.method === 'Debugger.scriptParsed') scripts.set(event.params.scriptId, event.params);
  if (event.method === 'Debugger.paused') pause = event.params;
});
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`${method} timed out`)); }, 10000);
    pending.set(id, {resolve, reject, timer});
    socket.send(JSON.stringify({id, method, params}));
  });
}
try {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Connection timed out')), 5000);
    socket.addEventListener('open', () => { clearTimeout(timer); resolve(); }, {once:true});
    socket.addEventListener('error', () => { clearTimeout(timer); reject(new Error('Cannot connect to debugger')); }, {once:true});
  });
  diagnostics.debuggerEnable = await send('Debugger.enable');
  // Existing paused state is normally replayed on Debugger.enable.
  await new Promise(resolve => setTimeout(resolve, 1500));
  if (!pause && requestPause) {
    try { diagnostics.pauseReply = await send('Debugger.pause'); }
    catch (error) { diagnostics.pauseError = error.message; }
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
  // Do not evaluate a probe here: a pending Debugger.pause could stop the probe
  // itself, producing a misleading snapshot instead of an application frame.
  const frames = [];
  const sourceCache = new Map();
  for (const frame of (pause?.callFrames || []).slice(0, 12)) {
    const location = frame.location;
    const item = {functionName: frame.functionName, url: (frame.url || scripts.get(location.scriptId)?.url || '').split(/[?#]/)[0], location};
    try {
      if (!sourceCache.has(location.scriptId)) {
        sourceCache.set(location.scriptId, (await send('Debugger.getScriptSource', {scriptId:location.scriptId})).scriptSource);
      }
      const lines = sourceCache.get(location.scriptId).split('\n');
      const line = lines[location.lineNumber] || '';
      if (line.length > 4000) {
        const column = location.columnNumber || 0;
        item.snippet = line.slice(Math.max(0, column - 1500), column + 2500);
        item.snippetStartColumn = Math.max(0, column - 1500);
      } else {
        const start = Math.max(0, location.lineNumber - 12);
        item.snippet = lines.slice(start, location.lineNumber + 24).join('\n');
        item.snippetStartLine = start + 1;
      }
    } catch (error) { item.sourceError = error.message; }
    frames.push(item);
  }
  const dir = resolve('runs', `cdp-snapshot-${Date.now()}`);
  await mkdir(dir, {recursive:true});
  const output = resolve(dir, 'snapshot.json');
  await writeFile(output, JSON.stringify({checkedAt:new Date().toISOString(), pauseRequested:requestPause, pausedEventReceived:!!pause, reason:pause?.reason, frames, scriptCount:scripts.size, diagnostics, eventCounts}, null, 2));
  console.log(JSON.stringify({output, pauseRequested:requestPause, pausedEventReceived:!!pause, frameCount:frames.length, diagnostics}, null, 2));
  if (!pause) console.log('No paused event received; actual execution state is unknown.');
} catch (error) { console.error(error.message); process.exitCode=1; }
finally { socket.close(); }
