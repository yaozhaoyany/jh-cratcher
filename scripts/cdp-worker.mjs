// Local CDP file bridge. Run from the repository; Ctrl+C stops it.
// No remote HTTP, shell commands, package installation, or automatic resume.
import { mkdir, readFile, writeFile, rename, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
const root = resolve('runs/cdp-control');
await mkdir(root, {recursive:true});
const socket = new WebSocket('ws://127.0.0.1:62000');
let sequence = 1100000000 + Math.floor(Math.random() * 100000000);
const pending = new Map();
const allowed = new Set(['Runtime.enable', 'Runtime.disable', 'Runtime.evaluate', 'Runtime.getProperties', 'Runtime.callFunctionOn', 'Debugger.enable', 'Debugger.getScriptSource', 'Debugger.searchInContent', 'Debugger.evaluateOnCallFrame', 'Debugger.setBreakpoint', 'Debugger.setBreakpointByUrl', 'Debugger.removeBreakpoint', 'Debugger.pause', 'Debugger.resume', 'Debugger.stepInto', 'Debugger.stepOver', 'Debugger.stepOut', 'Debugger.setBreakpointOnFunctionCall', 'Debugger.setBreakpointsActive']);
const state = {connected:false, contexts:{}, scripts:{}, pause:null};
let dirty = true;
async function save(name, value) {
  const path = resolve(root, name);
  await writeFile(path + '.tmp', JSON.stringify(value, null, 2));
  await rename(path + '.tmp', path);
}
function send(method, params={}) {
  if (!allowed.has(method)) throw new Error('Unsupported method: ' + method);
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(method + ': timeout')); }, 15000);
    pending.set(id, {resolve, reject, timer});
    socket.send(JSON.stringify({id, method, params}));
  });
}
socket.addEventListener('message', ({data}) => {
  let event;
  try { event=JSON.parse(data); } catch { return; }
  const task=pending.get(event.id);
  if (task) {
    pending.delete(event.id); clearTimeout(task.timer);
    event.error ? task.reject(new Error(event.error.message)) : task.resolve(event.result);
  }
  const p=event.params;
  if (event.method==='Debugger.scriptParsed') {
    state.scripts[p.scriptId]={scriptId:p.scriptId,url:(p.url||'').split(/[?#]/)[0],executionContextId:p.executionContextId}; dirty=true;
  }
  if (event.method==='Runtime.executionContextCreated') {
    const c=p.context; state.contexts[c.id]={id:c.id,name:c.name,origin:c.origin}; dirty=true;
  }
  if (event.method==='Runtime.executionContextDestroyed') {delete state.contexts[p.executionContextId];dirty=true;}
  if (event.method==='Runtime.executionContextsCleared') {state.contexts={};dirty=true;}
  if (event.method==='Debugger.paused') {
    state.pause={reason:p.reason,hitBreakpoints:p.hitBreakpoints,frames:p.callFrames.map(f=>({callFrameId:f.callFrameId,functionName:f.functionName,location:f.location,url:f.url,scopeChain:f.scopeChain.map(s=>({type:s.type,objectId:s.object.objectId}))}))};dirty=true;
  }
  if (event.method==='Debugger.resumed') {state.pause=null;dirty=true;}
});
socket.addEventListener('close',()=>{state.connected=false;dirty=true;});
await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(new Error('Connection timeout')),5000);
  socket.addEventListener('open',()=>{clearTimeout(timer);resolve();},{once:true});
  socket.addEventListener('error',()=>{clearTimeout(timer);reject(new Error('Cannot connect to CDP'));},{once:true});
});
state.connected=true;
// Refresh execution-context events; this does not resume the miniapp.
await send('Runtime.disable');
await send('Runtime.enable');
await send('Debugger.enable');
await save('status.json',state);
console.log('CDP worker ready. Keep this terminal open. Ctrl+C stops it.');
console.log('Control directory: '+root);
while (state.connected) {
  if (dirty) {dirty=false;await save('status.json',state);}
  const files=(await readdir(root)).filter(n=>/^command-[a-zA-Z0-9_-]+\.json$/.test(n)).sort();
  for (const file of files) {
    const path=resolve(root,file);
    // Claim each command once. Never replay a command after a disconnect.
    await rename(path,path+'.processing');
    let result;
    try {
      const command=JSON.parse(await readFile(path+'.processing','utf8'));
      result={ok:true,result:await send(command.method,command.params)};
    } catch(error) {result={ok:false,error:error.message};}
    await save(file.replace('command-','result-'),result);
    await rename(path+'.processing',path+'.done');
  }
  await new Promise(resolve=>setTimeout(resolve,400));
}
await save('status.json',state);
console.log('CDP connection closed; worker stopped.');
