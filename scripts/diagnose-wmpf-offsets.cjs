// Read-only Frida inspection of detector candidates. No hooks or memory writes.
const fs=require('node:fs');
const path=require('node:path');
const {createRequire}=require('node:module');
async function main(){
  const root=path.resolve(__dirname,'..');
  const locations=[path.join(root,'vendor/wmpfdebugger'),path.join(require('node:os').homedir(),'WMPFDebugger')];
  let frida;
  for(const base of locations){try{frida=createRequire(path.join(base,'package.json'))('frida');break;}catch{}}
  if(!frida)throw new Error('Installed frida dependency not found');
  const device=await frida.getLocalDevice();
  const processes=await device.enumerateProcesses({scope:frida.Scope.Full});
  const candidates=processes.filter(p=>p.name.toLowerCase()==='wechatappex.exe');
  const ids=new Set(candidates.map(p=>p.pid));
  const roots=candidates.filter(p=>!ids.has(Number(p.parameters.ppid)));
  if(roots.length!==1)throw new Error(`Expected one WMPF root, found ${roots.length}; no process was selected`);
  const target=roots[0];
  if(!/RadiumWMPF/i.test(String(target.parameters.path)))throw new Error('Selected executable path is not a recognized WMPF path');
  let source=fs.readFileSync(path.join(root,'vendor/wmpfdebugger/frida/autodetect/win32.js'),'utf8');
  const marker='    const cdpFilterOffset = resolveCdpFilterTarget(module, functions, xrefs.cdp);';
  if(!source.includes(marker))throw new Error('Detector source changed; diagnostic insertion point not found');
  const inspection=`
    const renderInstructions = (entry, size) => disassemble(module, entry, size).map(i=>({offset:toHex(toOffset(module,i.address)),mnemonic:i.mnemonic,operands:i.opStr}));
    const analysis=Array.from(xrefs.cdp).map(offset=>{
        const entry=findFunction(functions,offset);
        if(!entry)return {offset:toHex(offset),error:'No function boundary'};
        let firstCall=null,callee=null,error;
        try{firstCall=findFirstCall(module,entry);callee=findFunction(functions,firstCall);}catch(e){error=String(e);}
        return {offset:toHex(offset),end:toHex(entry.end),firstCall:firstCall===null?null:toHex(firstCall),error,
            instructions:renderInstructions(entry,0x700),calleeInstructions:callee?renderInstructions(callee,0x500):[]};
    });
    send({type:'jh-candidate-analysis',module:module.name,size:module.size,loadStartOffset:toHex(loadStartOffset),analysis});
`;
  source=source.replace(marker,inspection+marker);
  const sceneMarker='    return [...candidates.values()][0].path;';
  if(!source.includes(sceneMarker))throw new Error('Scene diagnostic insertion point not found');
  const transportInspection=`
    const chosen=[...candidates.values()][0];
    const moduleFunctions=functionsForScene(module);
    const describeFunction=(offset,limit)=>{
        const boundary=findFunction(moduleFunctions,offset);
        if(!boundary)return {offset:toHex(offset),error:'No function boundary'};
        return {offset:toHex(offset),begin:toHex(boundary.begin),end:toHex(boundary.end),instructions:disassemble(module,boundary,limit).map(i=>{
            const item={offset:toHex(toOffset(module,i.address)),mnemonic:i.mnemonic,operands:i.opStr,callTarget:directCallTarget(module,i)};
            const rip=i.opStr.match(/\\[rip\\s*([+-])\\s*(0x[0-9a-f]+)\\]/i);
            if(rip){try{
                const pointer=i.address.add(i.size).add((rip[1]==='-'?-1:1)*Number(rip[2]));
                if(pointer.compare(module.base)>=0&&pointer.compare(module.base.add(module.size))<0){
                    const text=pointer.readUtf8String(160)?.split('\\0')[0];
                    if(text&&/^[\\x20-\\x7e]{4,}$/.test(text))item.staticString=text;
                }
            }catch(_){}}
            return item;
        })};
    };
    const selectedOffset=Number(chosen.callee);
    const scene=describeFunction(selectedOffset,0x8000);
    const targets=[...new Set((scene.instructions||[]).map(i=>i.callTarget).filter(n=>n!==null))].slice(0,32);
    send({type:'jh-transport-analysis',moduleBase:module.base.toString(),scene,loadStart:describeFunction(loadStart.begin,0x8000),callees:targets.map(t=>describeFunction(t,0x400))});
`;
  source=source.replace(sceneMarker,transportInspection+sceneMarker);
  const report={checkedAt:new Date().toISOString(),pid:target.pid,executable:target.parameters.path,messages:[],readOnly:true};
  let session,script,timer;
  try{
    session=await device.attach(target.pid);
    script=await session.createScript(source);
    const completion=new Promise((resolve,reject)=>{
      timer=setTimeout(()=>reject(new Error('Read-only scan timed out after 120s')),120000);
      script.message.connect(message=>{
        if(message.type==='send'){
          report.messages.push(message.payload);
          if(['wmpf-offsets','wmpf-offsets-error'].includes(message.payload?.type))resolve();
        }else if(message.type==='error'){report.messages.push(message);reject(new Error(message.description));}
      });
    });
    console.log('Reading candidate functions; no hooks or patches will be installed...');
    await script.load();
    await completion;
  }catch(error){report.error=error.message;process.exitCode=1;}
  finally{
    clearTimeout(timer);
    if(script)await script.unload().catch(()=>{});
    if(session)await session.detach().catch(()=>{});
    const output=path.join(root,'runs/wmpf-offset-diagnostic.json');
    fs.mkdirSync(path.dirname(output),{recursive:true});
    fs.writeFileSync(output,JSON.stringify(report,null,2));
    const analysis=report.messages.find(m=>m?.type==='jh-candidate-analysis');
    console.log('Saved: '+output);
    if(analysis)console.log(JSON.stringify(analysis.analysis.map(c=>({offset:c.offset,firstCall:c.firstCall})),null,2));
    for(const message of report.messages){
      if(message?.type==='jh-scene-analysis')console.log('Scene analysis: '+JSON.stringify(message));
      if(message?.type==='wmpf-offsets')console.log('Detected config: '+JSON.stringify(message.config));
      if(message?.type==='wmpf-offsets-error')console.log('Detector stopped: '+message.error);
      if(message?.type==='jh-transport-analysis')console.log('Transport function disassembly saved (no hooks or memory writes).');
    }
  }
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
