// Check upstream, pin downloads to one commit, and stage changes for validation.
// Never execute downloaded code or overwrite the adapted running bridge.
import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {Script} from 'node:vm';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
const hash=text=>createHash('sha256').update(text.replace(/\r\n/g,'\n')).digest('hex');
export async function checkUpdate(root,{fetcher=fetch,now=Date.now(),force=false}={}){
 const config=JSON.parse(await readFile(resolve(root,'wmpf-update.json'),'utf8'));
 if(!config.enabled)return {status:'disabled'};
 const directory=resolve(root,'runs/wmpf-updates'),statePath=resolve(directory,'state.json');
 await mkdir(directory,{recursive:true});
 let previous={};try{previous=JSON.parse(await readFile(statePath,'utf8'));}catch{}
 const interval=previous.status==='offline'?config.failureRetryMinutes*60000:config.checkIntervalHours*3600000;
 if(!force&&previous.checkedAt&&now-previous.checkedAt<interval)return {...previous,cached:true};
 async function get(url){const r=await fetcher(url,{headers:{Accept:'application/vnd.github+json','User-Agent':'jh-cratcher'},signal:AbortSignal.timeout(config.requestTimeoutMs),redirect:'error'});if(!r.ok)throw new Error('Upstream HTTP '+r.status);return r;}
 let state;
 try{
  const response=await get('https://api.github.com/repos/evi0s/WMPFDebugger/commits?path=frida&per_page=1');
  const commits=await response.json(),sha=commits?.[0]?.sha;
  if(typeof sha!=='string'||!/^[a-f0-9]{40}$/i.test(sha))throw new Error('Invalid upstream commit identifier');
  const files=[['frida/hook.js','vendor/wmpfdebugger/upstream-hook-baseline.js'],['frida/autodetect/win32.js','vendor/wmpfdebugger/frida/autodetect/modern-win32.js']];
  const candidates=await Promise.all(files.map(async([remote,baseline])=>{
   const text=await(await get(`https://raw.githubusercontent.com/evi0s/WMPFDebugger/${sha}/${remote}`)).text();
   if(Buffer.byteLength(text)>2*1024*1024)throw new Error('Unexpected upstream source size');
   new Script(text,{filename:remote});
   const current=await readFile(resolve(root,baseline),'utf8');
   return {remote,text,sha256:hash(text),changed:hash(text)!==hash(current)};
  }));
  const changed=candidates.filter(c=>c.changed).map(c=>c.remote);
  state={status:changed.length?'review-required':'current',checkedAt:now,commit:sha,changed};
  if(changed.length&&config.autoStage){
   const stage=resolve(directory,sha);await mkdir(stage,{recursive:true});
   for(const c of candidates)await writeFile(resolve(stage,c.remote.replaceAll('/','_')),c.text);
   await writeFile(resolve(stage,'manifest.json'),JSON.stringify({commit:sha,executable:false,files:candidates.map(({remote,sha256})=>({remote,sha256}))},null,2));
   state.staged=stage;
  }
 }catch(error){state={status:'offline',checkedAt:now,message:error.message};}
 await writeFile(statePath+'.tmp',JSON.stringify(state,null,2));await rename(statePath+'.tmp',statePath);
 return state;
}
export function printUpdate(state){
 if(state.status==='current')console.log('WMPF dependency: upstream checked; adapted version is current.');
 else if(state.status==='review-required')console.log('WMPF dependency: upstream changes staged for compatibility review; keeping current bridge.');
 else if(state.status==='offline')console.log('WMPF dependency: update check unavailable; using local bridge.');
 else console.log('WMPF dependency: automatic checks disabled.');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 printUpdate(await checkUpdate(resolve(dirname(fileURLToPath(import.meta.url)),'..'),{force:true}));
}
