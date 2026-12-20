// Two-input headless collector. WMPF bridge is a managed child, CDP uses IPC.
import { fork } from 'node:child_process';
import { readFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';
import {configuredPlan} from './configured-plan.mjs';
import {writeJsonAtomic} from './atomic-json.mjs';
import {packDirectoryName} from './pack-directory.mjs';
import {checkUpdate,printUpdate} from './check-wmpf-update.mjs';
import {ensureBridgeDependencies} from './ensure-bridge-deps.mjs';
import {SessionReadiness} from './session-readiness.mjs';
import {holdBridge} from './hold-bridge.mjs';
import {launchMiniapp} from './launch-miniapp.mjs';
import {parseArguments,acquireLock} from './collector-lifecycle.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
let options;
try{options=parseArguments(process.argv.slice(2));}catch(error){console.error(error.message);process.exit(2);}
const {game,number,keepAlive,observe=false,observeOrders=false}=options;
const startedAt=new Date();
let output;
async function prepareOutput(gameKey,packNumber,packName){
 const time=new Date();
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{
  timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',
  hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
 }).formatToParts(time).map(part=>[part.type,part.value]));
 const directory=resolve(root,'outputs',gameKey,packDirectoryName(packNumber,packName));
 await mkdir(directory,{recursive:true});
 output=resolve(directory,`${parts.year}-${parts.month}-${parts.day}_${parts.hour}-${parts.minute}-${parts.second}_${time.getTime()}.json`);
}
const runs=resolve(root,'runs'); await mkdir(runs,{recursive:true});
const lockPath=resolve(runs,'collect-auto.lock');
let lock;
try{lock=await acquireLock(lockPath);}catch(error){console.error(error.message);process.exit(1);}
const bridgeOutput=resolve(runs,`auto-${game}-${number}-${startedAt.getTime()}.json.bridge.json`);
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let engine,sequence=1000000,context,active=false;
const pending=new Map(), contexts=new Map();
let engineError;
let miniappConnected=false;
const bridgeEvents=[];
let runtimeReady=false,waitingSince=Date.now(),lastWaitNotice=0,failure;
let autoLaunchRequested=false;
let connectionEpoch=0;
let bridgeWrite=Promise.resolve();
function persistBridge(){
  bridgeWrite=bridgeWrite.catch(()=>{}).then(async()=>{
    const snapshot={events:bridgeEvents,error:failure||engineError?.message};
    await writeJsonAtomic(bridgeOutput,snapshot);
  });
  return bridgeWrite;
}
process.once('SIGINT',()=>{
  if(observe&&engine?.connected){
    for(const id of contexts.keys())engine.send({type:'cdp',payload:{id:++sequence,method:'Runtime.evaluate',params:{contextId:id,expression:'globalThis.__jhCategoryObserver?.stop()'}}});
  }
  engineError=new Error('Interrupted by user');
  if(engine?.connected){if(observe)setTimeout(()=>{if(engine?.connected)engine.disconnect();},300);else engine.disconnect();}
  for(const task of pending.values()){clearTimeout(task.timer);task.reject(engineError);}pending.clear();
});
async function save(state) {await writeJsonAtomic(output,state);}
function command(method,params={}) {
  if (engineError) return Promise.reject(engineError);
  return new Promise((resolve,reject)=>{
    const id=++sequence;
    const timer=setTimeout(()=>{pending.delete(id);reject(new Error(method+': timed out'));},8000);
    pending.set(id,{resolve,reject,timer});
    engine.send({type:'cdp',payload:{id,method,params}});
  });
}
async function evaluate(expression, awaitPromise=false) {
  const response=await command('Runtime.evaluate',{contextId:context,expression,returnByValue:true,awaitPromise,timeout:5000});
  if (response.exceptionDetails) throw new Error('Miniapp expression failed; check session/module compatibility');
  return response.result?.value;
}
try {
  await ensureBridgeDependencies(root);
  printUpdate(await checkUpdate(root));
  let plan=[];
  if(!observe){
  const config=JSON.parse(await readFile(resolve(root,'collection-config.json'),'utf8'));
  plan=await configuredPlan(config,game,number,async(key,catalogFile)=>{
    const url=`https://m-static-src.jihuanshe.com/configs/category_tree/${catalogFile}?time=${Date.now()}`;
    const response=await fetch(url,{signal:AbortSignal.timeout(15000),redirect:'error'});
    if(!response.ok)throw new Error(`Catalog ${key} HTTP ${response.status}`);
    const catalog=await response.json();
    // Preserve the actual server aliases even if resolving the plan fails.
    const catalogOutput=resolve(runs,`catalog-${catalogFile}`);
    await writeJsonAtomic(catalogOutput,catalog);
    console.log('Catalog saved: '+catalogOutput);
    return catalog;
  },console.log);
  console.log('Collection plan: '+plan.map(item=>`${item.category}/${item.number}`).join(', '));
  }
  // Cold startup needs a running miniapp runtime and a subsequent app load event.
  // An existing WMPFDebugger must be stopped first to free its runtime port 9421.
  engine=fork(resolve(root,'scripts/managed-engine.cjs'),[],{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe','ipc']});
  let tail='';
  engine.stdout.on('data',d=>{tail=(tail+d).slice(-1200);});
  engine.stderr.on('data',d=>{tail=(tail+d).slice(-1200);});
  engine.on('error',e=>{engineError=e;});
  engine.on('exit',code=>{
    engineError=new Error(`Bridge stopped (${code}). ${tail.replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g,'[REDACTED]')}`);
    for(const p of pending.values()){clearTimeout(p.timer);p.reject(engineError);}pending.clear();
  });
  engine.on('message',message=>{
    if(message.type==='bridge-diagnostic'){
      bridgeEvents.push({at:new Date().toISOString(),...message});
      if(['hook-event','hook-error','listener-error','runtime-detached'].includes(message.data?.stage))console.log('Bridge diagnostic: '+JSON.stringify(message.data));
      if(!miniappConnected&&message.data?.stage==='hook-event'&&message.data.message?.includes('action=skip-unsupported-scene')){
        console.log('Launch reached the hook, but its scene is not supported by the current adapter. The actual scene was saved in bridge.json; repeating the same shortcut will not fix it.');
      }
      if(!miniappConnected&&message.data?.stage==='hook-event'&&message.data.message?.includes('action=skip-existing-config')){
        console.log('Launch already has debug configuration, but no connection has arrived. This is a reconnect/initialization case; configuration was left unchanged.');
      }
      void persistBridge().catch(()=>{});return;
    }
    if(message.type==='bridge-status'){
      bridgeEvents.push({at:new Date().toISOString(),...message});
      if(message.phase==='miniapp-connected'){miniappConnected=true;connectionEpoch++;}
      if(message.phase==='miniapp-disconnected'){miniappConnected=false;connectionEpoch++;contexts.clear();}
      if(message.phase==='runtime-ready'){
        runtimeReady=true;waitingSince=Date.now();lastWaitNotice=Date.now();
        autoLaunchRequested=true;
        console.log('Bridge ready; opening Jihuanshe through its verified WeChat shortcut URI.');
        void launchMiniapp(root,{report:state=>{
          bridgeEvents.push({at:new Date().toISOString(),type:'bridge-status',phase:'miniapp-window-prepared',...state});
          console.log(state.existingWindowClosed?'Closed the existing Jihuanshe window normally; requesting a fresh launch.':'No existing Jihuanshe window matched; requesting launch.');
          void persistBridge().catch(()=>{});
        }}).then(launched=>{
          bridgeEvents.push({at:new Date().toISOString(),type:'bridge-status',phase:launched?'miniapp-launch-requested':'miniapp-launch-not-configured'});
          autoLaunchRequested=launched;
          if(!launched)console.log('Automatic launch is disabled; open the miniapp to connect.');
          void persistBridge().catch(()=>{});
        }).catch(error=>{
          autoLaunchRequested=false;
          engineError=new Error('Automatic miniapp startup failed: '+error.message);
          bridgeEvents.push({at:new Date().toISOString(),type:'bridge-diagnostic',data:{stage:'miniapp-launch-failed',error:error.message}});
          console.log('Automatic miniapp launch failed: '+error.message);void persistBridge().catch(()=>{});
        });
      }
      console.log('Bridge: '+message.phase+(message.version?' / WMPF '+message.version:''));
      void persistBridge().catch(()=>{});
      return;
    }
    if(message.type!=='cdp') return;
    const event=message.payload,task=pending.get(event.id);
    if(task){pending.delete(event.id);clearTimeout(task.timer);event.error?task.reject(new Error(event.error.message)):task.resolve(event.result);}
    if(event.method==='Runtime.executionContextCreated'){const c=event.params.context;contexts.set(c.id,c);}
    if(event.method==='Runtime.executionContextDestroyed')contexts.delete(event.params.executionContextId);
    if(event.method==='Runtime.executionContextsCleared')contexts.clear();
  });
  waitingSince=Date.now();
  const sessionReadiness=new SessionReadiness();
  while(Date.now()-waitingSince<180000 && !context){
    if(engineError)throw engineError;
    if(!miniappConnected){
      if(runtimeReady&&Date.now()-lastWaitNotice>=15000){
        console.log(`Still waiting for miniapp connection (${Math.floor((Date.now()-waitingSince)/1000)}s). ${autoLaunchRequested?'Automatic launch requested; no collection started.':'Open the miniapp to connect.'}`);
        lastWaitNotice=Date.now();
      }
      await delay(500);continue;
    }
    try {await command('Runtime.enable');}catch {if(engineError)throw engineError;}
    let readyCandidate;
    for(const c of contexts.values()){
      context=c.id;
      try {if(await evaluate('typeof wx!=="undefined" && typeof wx.cloud?.callFunction==="function" && typeof getApp==="function" && typeof require==="function" && require("config.js").appid==="wx64479c83c7630409" && !!getApp()?.globalData?.jwt')){readyCandidate=c.id;break;}}catch{}
      context=undefined;
    }
    context=undefined;
    context=sessionReadiness.observe(readyCandidate,connectionEpoch,miniappConnected,Date.now());
    if(!context&&miniappConnected&&Date.now()-lastWaitNotice>=15000){
      console.log('Connected; waiting for miniapp initialization and login session. No collection requests sent.');lastWaitNotice=Date.now();
    }
    if(!context)await delay(1000);
  }
  if(!context)throw new Error('No stable, logged-in miniapp context before deadline; no collection started.');
  console.log(observe?'Miniapp ready; installing category observer.':'Miniapp login session ready; starting collection.');
  await command('Debugger.enable');
  await command('Debugger.setBreakpointsActive',{active:false});active=true;
  if(observe){
    const observerCode=await readFile(resolve(root,observeOrders?'scripts/devtools/10-observe-orders.js':'scripts/devtools/09-observe-categories.js'),'utf8');
    const logPath=resolve(runs,`${observeOrders?"order-observer":"category-observer"}-${startedAt.getTime()}.json`),events=[];
    console.log(observeOrders?'Order observer active. Open My sold orders, then an order detail; Ctrl+C stops.':'Category observer active. Switch categories manually in Jihuanshe; Ctrl+C stops.');
    console.log('Category log: '+logPath);
    while(!engineError){
      if(miniappConnected){
        await command('Runtime.enable');
        for(const candidate of contexts.values()){
          context=candidate.id;
          try{
            const valid=await evaluate('typeof wx!=="undefined" && typeof getApp==="function" && typeof require==="function" && require("config.js").appid==="wx64479c83c7630409"');
            if(!valid)continue;
      if(observeOrders){
        try{
          const control=JSON.parse(await readFile(resolve(runs,'order-control.json'),'utf8'));
          if(control.id&&typeof control.expression==='string'&&control.id!==globalThis.__lastOrderControlId){
            globalThis.__lastOrderControlId=control.id;
            try{await writeJsonAtomic(resolve(runs,'order-control-result.json'),{id:control.id,value:await evaluate(control.expression)});}
            catch(error){await writeJsonAtomic(resolve(runs,'order-control-result.json'),{id:control.id,error:error.message});}
          }
        }catch(error){if(error.code!=='ENOENT')throw error;}
      }
            await evaluate(observerCode);
            const batch=await evaluate('globalThis.__jhCategoryObserver.drain()');
            for(const event of batch||[]){events.push(event);console.log(`Category log: ${event.kind} ${event.path||''}; mappings: ${event.mappings?.length||0}`);}
          }catch(error){if(engineError)throw engineError;}
        }
      }
      await writeJsonAtomic(logPath,{startedAt:startedAt.toISOString(),events});
      await delay(1000);
    }
    if(engineError)throw engineError;
  }
  const code=await readFile(resolve(root,'scripts/devtools/08-auto-collect.js'),'utf8');
  for(const [index,{pack,number:packNumber,game:jobGame,gameSubKey,category}] of plan.entries()){
    if(engineError)throw engineError;
    if(!miniappConnected||!contexts.has(context))throw new Error('Miniapp session lost; remaining packs were not collected.');
    console.log(`Pack ${index+1}/${plan.length}: ${jobGame}/${packNumber} / ${pack.packName} (${pack.packId})`);
    await prepareOutput(category,packNumber,pack.packName);
    const options={packId:Number(pack.packId),gameKey:jobGame,gameSubKey,...(pack.verifyPackName?{expectedPackName:pack.packName}:{expectedNumber:pack.packAlias})};
    await evaluate(`globalThis.__jhCollectOptions=${JSON.stringify(options)};\n${code}`);
    const finish=Date.now()+360000;
    let previous=-1;
    while(Date.now()<finish){
      const state=JSON.parse(await evaluate('JSON.stringify(globalThis.__jhAutoRun)'));
      await save(state);
      if(state.pages.length!==previous){
        const total=state.cards.length+state.boxes.length+state.others.length;
        console.log(`Pages: ${state.pages.length}; versions: ${total}/${state.expected_total??'?'}`);
        previous=state.pages.length;
      }
      if(!state.running){if(!state.complete)throw new Error(state.error||'Incomplete');console.log('Output: '+output);console.log('JSON encoding: UTF-8. In Windows PowerShell use Get-Content -Encoding UTF8.');break;}
      await delay(2000);
    }
    const final=JSON.parse(await readFile(output,'utf8'));
    if(!final.complete) {await evaluate('globalThis.__jhAutoRun.cancel=true');throw new Error('Collection deadline exceeded; partial output saved');}
    bridgeEvents.push({at:new Date().toISOString(),type:'bridge-status',phase:'pack-complete',game:jobGame,number:packNumber,output});
    await persistBridge();
    if(index+1<plan.length)await delay(1000);
  }
  if(active&&!engineError){await command('Debugger.setBreakpointsActive',{active:true});active=false;}
  if(keepAlive){
    bridgeEvents.push({at:new Date().toISOString(),type:'bridge-status',phase:'collection-complete-bridge-held'});
    await persistBridge();
    console.log('Collection complete. Keeping the bridge connected (--keep-alive). Ctrl+C stops it.');
    await holdBridge({connected:()=>!!engine?.connected,stopRequested:()=>!!engineError});
  }else{
    console.log('Collection complete. Stopping the bridge and releasing the collector lock.');
  }
} catch(error){failure=error.message;console.error(error.message);process.exitCode=1;}
finally {
  bridgeEvents.push({at:new Date().toISOString(),type:'bridge-status',phase:'collector-stopping',reason:failure||'completed'});
  await persistBridge().catch(()=>{});
  if(active&&!engineError)try{await command('Debugger.setBreakpointsActive',{active:true});}catch{}
  if(engine?.connected)engine.disconnect();
  if(engine){await delay(1000);if(engine.exitCode===null)engine.kill();}
  for(const p of pending.values()){clearTimeout(p.timer);p.reject(new Error('Collector stopped'));}pending.clear();
  await persistBridge().catch(()=>{});
  await lock.release();
}
