import {fork} from 'node:child_process';
import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {resolve} from 'node:path';
import {writeJsonAtomic} from './atomic-json.mjs';
const root=resolve(import.meta.dirname,'..'),runs=resolve(root,'runs');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const now=new Date(),date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
const end=new Date(date+'T14:05:00+08:00'),start=new Date(end.getTime()-86400000);
let child;
await mkdir(runs,{recursive:true});
async function control(expression,timeout=30000){
 const id='order-job-'+Date.now()+'-'+Math.random().toString(16).slice(2);
 await writeJsonAtomic(resolve(runs,'order-control.json'),{id,expression});
 const deadline=Date.now()+timeout;
 while(Date.now()<deadline){
  try{const r=JSON.parse(await readFile(resolve(runs,'order-control-result.json'),'utf8'));if(r.id===id){if(r.error)throw Error(r.error);return r.value;}}catch(e){if(!['ENOENT','SyntaxError'].includes(e.code||e.name))throw e;}
  await wait(500);
 }
 throw Error('Order control timeout');
}
try{
 const bootstrap=await readFile(resolve(root,'scripts/devtools/11-export-orders.js'),'utf8');
 const setup='globalThis.__jhOrderRead?.stop();delete globalThis.__jhOrderRead;'+bootstrap+';globalThis.__jhDetailCapture={options:{method:"GET",data:{token:getApp().globalData.jwt}}};wx.request({url:"https://api.jihuanshe.com/api/market/sellers/orders",method:"GET",data:{token:getApp().globalData.jwt,page:1,status:"complete,cancel,waiting_to_confirm,waiting_to_pay,waiting_to_send,waiting_to_receive,waiting_to_refund,waiting_to_return_goods"},success:()=>{},fail:()=>{}});"ready"';
 const boot=control(setup,240000);
 child=fork(resolve(root,'scripts/collect-auto.mjs'),['dgm','--observe-orders'],{cwd:root,windowsHide:true,stdio:'inherit'});
 await boot;
 await wait(1500);
 await control('globalThis.__jhOrderRead.run().catch(e=>{globalThis.__jhOrderRead.state.phase="failed";globalThis.__jhOrderRead.state.error=e.message});"started"');
 let state;
 for(let i=0;i<3600;i++){
  state=JSON.parse(await control('JSON.stringify(globalThis.__jhOrderRead.state)'));
  if(state.complete||state.phase==='failed')break;
  await wait(1000);
 }
 if(!state.complete)throw Error(state.error||'Incomplete export');
 const allCount=state.orders.length;
 state.orders=state.orders.filter(o=>{
  const t=Date.parse(/[Zz]|[+-]\d\d:\d\d$/.test(o.created_at)?o.created_at:o.created_at.replace(' ','T')+'+08:00');
  if(!Number.isFinite(t))throw Error('Invalid order created_at');
  return t>=start.getTime()&&t<end.getTime();
 });
 state.scope='daily by created_at';state.source_total=allCount;
 state.window={start:start.toISOString(),end:end.toISOString(),timezone:'Asia/Shanghai',start_inclusive:true,end_inclusive:false};
 state.expected_total=state.orders.length;
 state.exported_at=new Date().toISOString();
 const dir=resolve(root,'outputs/orders/daily');await mkdir(dir,{recursive:true});
 const output=resolve(dir,date+'_'+Date.now()+'.json');
 await writeJsonAtomic(output,state);
 console.log('Order output: '+output+'; orders: '+state.orders.length);
 await control('globalThis.__jhOrderRead.stop();"finished"');
}catch(e){console.error(e.message);process.exitCode=1;}
finally{if(child&&!child.killed)child.kill('SIGINT');}
