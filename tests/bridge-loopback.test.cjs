const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{EventEmitter}=require('node:events');
const ts=require('../vendor/wmpfdebugger/node_modules/typescript');
const source=fs.readFileSync(path.resolve(__dirname,'../vendor/wmpfdebugger/src/loopback.ts'),'utf8');
function setup(){
 const instances=[];
 class Server extends EventEmitter{constructor(options){super();this.options=options;this.clients=new Set();this.closed=false;instances.push(this);}close(){this.closed=true;this.emit('close');}}
 const exports={};vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports,require:()=>({WebSocketServer:Server})});
 const errors=[];const pair=exports.createLoopbackServers(9421,(host,error)=>errors.push({host,message:error.message}));
 return {instances,pair,errors};
}
test('bind both localhost families without exposing non-loopback interfaces',()=>{
 const {instances}=setup();assert.deepEqual(instances.map(s=>s.options.host),['127.0.0.1','::1']);assert.ok(instances.every(s=>s.options.port===9421));
});
test('include clients connected through either loopback listener',()=>{
 const {instances,pair}=setup();const a={},b={};instances[0].clients.add(a);instances[1].clients.add(b);assert.equal(pair.clients().length,2);assert.ok(pair.clients().includes(b));
});
test('report IPv6 listener failure and close it with the primary listener',()=>{
 const {instances,pair,errors}=setup();instances[1].emit('error',new Error('Unavailable'));assert.equal(errors[0].host,'::1');pair.primary.close();assert.equal(instances[1].closed,true);
});

