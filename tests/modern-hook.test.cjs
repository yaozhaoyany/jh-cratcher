const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.resolve(__dirname,'../vendor/wmpfdebugger/frida/modern-hook.js'),'utf8');
const verified=JSON.parse(fs.readFileSync(path.resolve(__dirname,'fixtures/wmpf26134-modern-config.json'),'utf8'));
// The detector fixture contains offsets; the runtime adds the detected build.
verified.Version=26134;
function setup(scene=1027,tag=0,capacity=0){
 const memory=new Map(),writes=[],replacements=[],calls=[],messages=[];
 class U64{constructor(n){this.n=n;}and(){return this;}compare(other){return Math.sign(this.n-other.n);}toString(){return String(this.n);}}
 class Pointer{constructor(n){this.n=n;}add(n){return new Pointer(this.n+Number(n));}readPointer(){return new Pointer(memory.get(this.n));}isNull(){return !this.n;}readInt(){return memory.get(this.n)||0;}readS8(){return memory.get(this.n)||0;}readU64(){return new U64(memory.get(this.n)||0);}readUtf8String(n){return String(memory.get(this.n)||'').slice(0,n);}writeInt(n){memory.set(this.n,n);writes.push([this.n,n]);}writeU8(n){this.writeInt(n);}writeU64(n){this.writeInt(n);}writeUtf8String(s){memory.set(this.n,s);writes.push([this.n,s]);}}
 for(const [a,b]of [[10000+64,20000],[20000+1616,30000],[30000+8,40000],[40000+1544,50000],[50000+16,60000],[60000+480,scene],[40000+648+23,tag],[40000+648+16,capacity],[40000+648,70000]])memory.set(a,b);
 const box={Process:{platform:'windows'},send:message=>messages.push(message),uint64:n=>new U64(n),
  NativeFunction:function(address,result,args){calls.push({address,result,args});return (...values)=>calls.push(values);},NativeCallback:function(callback){return callback;},
  Interceptor:{replace:(address,callback)=>replacements.push({address,callback})}};
 vm.runInNewContext(source.slice(0,source.lastIndexOf('main();'))+';globalThis.load=handleOnLoadStart;globalThis.filter=patchCDPFilter;',box);
 return {memory,writes,replacements,calls,messages,box,root:new Pointer(10000),base:new Pointer(0)};
}
test('modern layout writes actual launch URL and remote mode at verified distinct roots',()=>{
 const t=setup();t.box.load(t.root,verified);
 assert.equal(t.memory.get(40000+648),'ws://localhost:9421');assert.equal(t.memory.get(60000+748),1);assert.equal(t.memory.get(60000+480),1101);
});
test('already patched scene still initializes missing modern configuration',()=>{const t=setup(1101);t.box.load(t.root,verified);assert.equal(t.memory.get(60000+748),1);});

test('observed Windows 26134 desktop scene initializes the debug connection',()=>{
 const t=setup(1023);assert.equal(t.box.load(t.root,verified),true);
 assert.equal(t.memory.get(60000+480),1101);
 assert.equal(t.memory.get(40000+648),'ws://localhost:9421');
 assert.equal(t.memory.get(60000+748),1);
 const count=t.writes.length;assert.equal(t.box.load(t.root,verified),false);
 assert.equal(t.writes.length,count);
});

test('desktop scene adaptation does not enable other builds or platforms',()=>{
 const otherBuild=setup(1023);otherBuild.box.load(otherBuild.root,{...verified,Version:26135});assert.equal(otherBuild.writes.length,0);
 const otherPlatform=setup(1023);otherPlatform.box.Process.platform='darwin';otherPlatform.box.load(otherPlatform.root,verified);assert.equal(otherPlatform.writes.length,0);
 const excluded=setup(1000);excluded.box.load(excluded.root,verified);assert.equal(excluded.writes.length,0);
});

test('Windows 26514 desktop launch uses the detector-supplied modern layout',()=>{
 const t=setup(1023);assert.equal(t.box.load(t.root,{...verified,Version:26514}),true);
 assert.equal(t.memory.get(60000+480),1101);assert.equal(t.memory.get(60000+748),1);
 assert.equal(t.memory.get(40000+648),'ws://localhost:9421');
});
test('repeated initialization of an already-ready configuration performs no writes',()=>{
 const t=setup();assert.equal(t.box.load(t.root,verified),true);const count=t.writes.length;
 assert.equal(t.box.load(t.root,verified),false);assert.equal(t.writes.length,count);
});
test('unknown scenes are not enabled',()=>{const t=setup(9999);t.box.load(t.root,verified);assert.equal(t.writes.length,0);});

test('unsupported launch reports actual scene and decision without writes or log flooding',()=>{
 const t=setup(1181);t.box.load(t.root,verified);t.box.load(t.root,verified);
 assert.equal(t.writes.length,0);
 assert.deepEqual(t.messages,['[hook] launch decision: scene=1181, mode=0, action=skip-unsupported-scene']);
});

test('existing configuration is distinguishable from an unsupported scene',()=>{
 const t=setup();t.box.load(t.root,verified);t.box.load(t.root,verified);
 assert.ok(t.messages.includes('[hook] launch decision: scene=1101, mode=1, action=skip-existing-config'));
});
test('insufficient long-string capacity fails without writing URL or enabling mode',()=>{
 const t=setup(1027,-1,4);assert.throws(()=>t.box.load(t.root,verified),/capacity/);assert.equal(t.memory.get(60000+748),undefined);assert.equal(t.memory.get(70000),undefined);
});
test('modern filter uses CastToJson with verified ABI instead of legacy first-call mutation',()=>{
 const t=setup();t.box.filter(t.base,verified);
 assert.equal(t.replacements.length,1);assert.equal(t.replacements[0].address.n,Number(verified.CDPFilterHookOffset));
 const output={};assert.equal(t.replacements[0].callback({},output,'input'),output);assert.equal(t.calls[1][0],output);assert.equal(t.calls[1][1],'input');
});
