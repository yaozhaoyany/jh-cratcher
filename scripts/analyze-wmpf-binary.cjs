// Offline PE analysis. Frida attaches only to a disposable child we own.
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
const {createRequire}=require('node:module');
const frida=createRequire(path.resolve(__dirname,'../vendor/wmpfdebugger/package.json'))('frida');
const binary=process.argv[2]||path.join(require('node:os').homedir(),'AppData/Roaming/Tencent/xwechat/xplugin/Plugins/RadiumWMPF/26134/extracted/runtime/flue.dll');
const bytes=fs.readFileSync(binary),pe=bytes.readUInt32LE(0x3c),count=bytes.readUInt16LE(pe+6),optSize=bytes.readUInt16LE(pe+20),opt=pe+24;
if(bytes.toString('ascii',pe,pe+4)!=='PE\0\0'||bytes.readUInt16LE(opt)!==0x20b)throw new Error('Not PE32+');
const sections=[];
for(let n=0;n<count;n++){const at=opt+optSize+n*40;sections.push({name:bytes.toString('ascii',at,at+8).replace(/\0/g,''),rva:bytes.readUInt32LE(at+12),size:bytes.readUInt32LE(at+16),raw:bytes.readUInt32LE(at+20)});}
function raw(rva){const section=sections.find(s=>rva>=s.rva&&rva<s.rva+s.size);if(!section)throw new Error('Unmapped RVA '+rva.toString(16));return section.raw+rva-section.rva;}
const pdata=sections.find(s=>s.name==='.pdata'),functions=[];
for(let at=pdata.raw;at+12<=pdata.raw+pdata.size;at+=12){const begin=bytes.readUInt32LE(at),end=bytes.readUInt32LE(at+4);if(begin&&end>begin)functions.push({begin,end});}
function entry(rva){return functions.find(f=>rva>=f.begin&&rva<f.end);}
function stringAt(rva){try{const at=raw(rva);let end=at;while(end<Math.min(at+240,bytes.length)&&bytes[end]>=32&&bytes[end]<127)end++;return end-at>=4?bytes.toString('ascii',at,end):undefined;}catch{return undefined;}}
async function main(){
 const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{windowsHide:true,stdio:'ignore'});
 let session,script;
 try{
  await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});
  session=await (await frida.getLocalDevice()).attach(child.pid);
  script=await session.createScript(`rpc.exports={decode(data,rva){const base=Memory.alloc(data.length+16);base.writeByteArray(data);let offset=0;const result=[];while(offset<data.length){let i;try{i=Instruction.parse(base.add(offset));}catch(e){result.push({offset:rva+offset,error:String(e)});break;}if(offset+i.size>data.length)break;const row={offset:rva+offset,mnemonic:i.mnemonic,operands:i.opStr};if((i.mnemonic==='call'||i.mnemonic.startsWith('j'))&&/^0x[0-9a-f]+$/i.test(i.opStr)){row.target=rva+ptr(i.opStr).sub(base).toInt32();row.operands='RVA:'+row.target.toString(16);}const rip=i.opStr.match(/\\[rip\\s*([+-])\\s*(0x[0-9a-f]+)\\]/i);if(rip)row.ripTarget=rva+offset+i.size+(rip[1]==='-'?-1:1)*Number(rip[2]);result.push(row);offset+=i.size;}return result;}}`);
  await script.load();
  async function describe(rva,limit=0x8000){const f=entry(rva);if(!f)return {rva,error:'No boundary'};const end=Math.min(f.end,f.begin+limit);const rows=await script.exports.decode([...bytes.subarray(raw(f.begin),raw(f.begin)+end-f.begin)],f.begin);for(const row of rows)if(row.ripTarget!==undefined)row.string=stringAt(row.ripTarget);return {begin:f.begin,end:f.end,truncated:end<f.end,instructions:rows};}
  const report={binary,analyzerPid:child.pid,wechatAttached:false,functions:{}};
  for(const [name,rva]of Object.entries({loadStart:0x2dedc70,scene:0x39cfb40,filter:0x39dad50}))report.functions[name]=await describe(rva);
  for(const [index,value] of (process.env.JH_ANALYSIS_RVAS||'').split(',').filter(Boolean).entries()){
    const rva=Number(value);if(!Number.isSafeInteger(rva)||rva<0)throw new Error('Invalid extra RVA');
    report.functions['extra'+index]=await describe(rva);
  }
  const targets=[...new Set(report.functions.scene.instructions.filter(i=>i.mnemonic==='call'&&i.target!==undefined).map(i=>i.target))].slice(0,64);
  report.sceneCallees=[];
  for(const rva of targets)report.sceneCallees.push(await describe(rva,0x800));
  const out=path.resolve(__dirname,'../runs/wmpf-offline-analysis.json');fs.writeFileSync(out,JSON.stringify(report,null,2));console.log('Saved: '+out);
 }finally{if(script)await script.unload().catch(()=>{});if(session)await session.detach().catch(()=>{});child.kill();}
}
module.exports={sections,bytes,raw,entry,stringAt};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
