import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {checkUpdate} from '../scripts/check-wmpf-update.mjs';
async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'jh-update-'));t.after(()=>rm(root,{recursive:true,force:true}));
 await mkdir(join(root,'vendor/wmpfdebugger/frida/autodetect'),{recursive:true});
 await writeFile(join(root,'wmpf-update.json'),JSON.stringify({enabled:true,checkIntervalHours:24,failureRetryMinutes:5,requestTimeoutMs:100,autoStage:true}));
 await writeFile(join(root,'vendor/wmpfdebugger/upstream-hook-baseline.js'),'const hook=1;\n');
 await writeFile(join(root,'vendor/wmpfdebugger/frida/autodetect/modern-win32.js'),'const detector=1;\n');
 return root;
}
const sha='a'.repeat(40);
function mock(hook='const hook=1;\n',detector='const detector=1;\n'){
 return async url=>({ok:true,json:async()=>[{sha}],text:async()=>url.endsWith('/hook.js')?hook:detector});
}
test('unchanged source is current; repeated runs use cache',async t=>{
 const root=await fixture(t);assert.equal((await checkUpdate(root,{fetcher:mock(),now:1000})).status,'current');
 const cached=await checkUpdate(root,{fetcher:()=>{throw Error('must not fetch');},now:2000});assert.equal(cached.cached,true);
});
test('new source is pinned and staged without overwriting adapted code',async t=>{
 const root=await fixture(t),result=await checkUpdate(root,{fetcher:mock('const hook=2;'),now:1000});
 assert.equal(result.status,'review-required');assert.equal(await readFile(join(result.staged,'frida_hook.js'),'utf8'),'const hook=2;');
 assert.equal(await readFile(join(root,'vendor/wmpfdebugger/upstream-hook-baseline.js'),'utf8'),'const hook=1;\n');
});
test('offline check falls back to local version',async t=>{
 const root=await fixture(t);assert.equal((await checkUpdate(root,{fetcher:async()=>{throw Error('offline');},now:1000})).status,'offline');
});
test('malformed downloaded code is not staged',async t=>{
 const root=await fixture(t);assert.equal((await checkUpdate(root,{fetcher:mock('function {'),now:1000})).status,'offline');
});
