// Execute the upstream detector against a PE-backed read-only virtual module.
// Only our disposable decoder child is attached; WeChat is never attached.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{spawn}=require('node:child_process');
const {createRequire}=require('node:module');
const frida=createRequire(path.resolve(__dirname,'../vendor/wmpfdebugger/package.json'))('frida');
const {sections,bytes,raw,entry}=require('./analyze-wmpf-binary.cjs');
const baseValue=0x180000000;
class Pointer{
 constructor(rva){this.rva=rva;}
 add(n){return new Pointer(this.rva+Number(n));}sub(other){return new Pointer(this.rva-(other instanceof Pointer?other.rva:Number(other)));}
 compare(other){return Math.sign(this.rva-other.rva);}toUInt32(){return this.rva>>>0;}toString(){return '0x'+(baseValue+this.rva).toString(16);}
 readU8(){return bytes.readUInt8(raw(this.rva));}readU32(){return bytes.readUInt32LE(raw(this.rva));}readS32(){return bytes.readInt32LE(raw(this.rva));}
 readByteArray(size){const data=bytes.subarray(raw(this.rva),raw(this.rva)+size);return data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength);}
}
const moduleView={name:'flue.dll',base:new Pointer(0),size:0x20000000,
 enumerateSections:()=>sections.map(s=>({name:s.name,address:new Pointer(s.rva),size:s.size})),
 enumerateRanges:()=>sections.filter(s=>s.name==='.text').map(s=>({base:new Pointer(s.rva),size:s.size}))};
function scan(address,size,pattern,callback){
 const needle=Buffer.from(pattern.split(' ').map(x=>parseInt(x,16))),start=raw(address.rva),end=start+size;
 let at=start;
 while((at=bytes.indexOf(needle,at))>=0&&at+needle.length<=end){callback(new Pointer(address.rva+at-start));at++;}
}
async function main(){
 let child,session,script;
 const report={checkedAt:new Date().toISOString(),offline:true,wechatAttached:false};
 try{
  const cache=new Map();
  const source=fs.readFileSync(path.resolve(__dirname,'../vendor/wmpfdebugger/frida/autodetect/modern-win32.js'),'utf8');
  const sandbox={console,Process:{pointerSize:8,platform:'windows',arch:'x64',findModuleByName:()=>moduleView},
   ptr:value=>new Pointer(Number(value)-baseValue),
   Instruction:{parse:address=>{if(!cache.has(address.rva))throw new Error('No offline instruction '+address.toString());return cache.get(address.rva);}},
   Memory:{scanSync:(address,size,pattern)=>{const out=[];scan(address,size,pattern,address=>out.push({address,size:pattern.split(' ').length}));return out;},
    scan:(address,size,pattern,events)=>{try{scan(address,size,pattern,events.onMatch);events.onComplete();}catch(error){events.onError(error.message);}}},send:()=>{}};
  vm.runInNewContext(source.slice(0,source.lastIndexOf('detect().then('))+`;globalThis.api={loadFunctions,buildStringTargets,findXrefFunctions,detectModern,intersectSets,requireUnique};`,sandbox);
  const api=sandbox.api,functions=api.loadFunctions(moduleView),targets=api.buildStringTargets(moduleView);
  const xrefs=await api.findXrefFunctions(moduleView,functions,targets);
  report.xrefs=Object.fromEntries(Object.entries(xrefs).map(([k,v])=>[k,[...v].map(n=>'0x'+n.toString(16))]));
  const ids=[api.requireUnique('load',api.intersectSets(xrefs.loadFile,xrefs.loadName)),api.requireUnique('start',api.intersectSets(xrefs.startUrl,xrefs.startFailure)),api.requireUnique('filter',api.intersectSets(xrefs.filterName,xrefs.filterFile)),api.requireUnique('cast',api.intersectSets(xrefs.castName,xrefs.castFile))];
  child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{windowsHide:true,stdio:'ignore'});
  await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});
  session=await (await frida.getLocalDevice()).attach(child.pid);
  script=await session.createScript(`rpc.exports={decode(data,rva){const base=Memory.alloc(data.length+16);base.writeByteArray(data);let offset=0;const rows=[];while(offset<data.length){const i=Instruction.parse(base.add(offset));if(offset+i.size>data.length)break;const operands=i.operands.map(o=>{const copy={...o};if(o.type==='imm'&&(i.mnemonic==='call'||i.mnemonic.startsWith('j'))){copy.value='0x'+(0x180000000+rva+ptr(o.value).sub(base).toInt32()).toString(16);}return copy;});rows.push({offset:rva+offset,size:i.size,mnemonic:i.mnemonic,opStr:i.opStr,operands});offset+=i.size;}return rows;}}`);
  await script.load();
  for(const offset of ids){const f=entry(offset);if(!f||f.end-f.begin>0x10000)throw new Error('Unexpected function size');const rows=await script.exports.decode([...bytes.subarray(raw(f.begin),raw(f.begin)+f.end-f.begin)],f.begin);for(const row of rows)cache.set(row.offset,{...row,address:new Pointer(row.offset)});}
  report.config=api.detectModern(moduleView,functions,xrefs,entry(ids[0]));
  console.log(JSON.stringify(report.config,null,2));
 }catch(error){report.error=error.message;process.exitCode=1;console.error(error.message);}
 finally{if(script)await script.unload().catch(()=>{});if(session)await session.detach().catch(()=>{});if(child)child.kill();fs.writeFileSync(path.resolve(__dirname,'../runs/modern-offline-validation.json'),JSON.stringify(report,null,2));}
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
