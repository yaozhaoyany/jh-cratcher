const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.resolve(__dirname,'../vendor/wmpfdebugger/frida/autodetect/win32.js'),'utf8');
const unique=source.slice(source.indexOf('const requireUnique ='),source.indexOf('const disassemble ='));
const resolver=source.slice(source.indexOf('const resolveCdpFilterTarget ='),source.indexOf('const traceSceneFlow ='));
function resolve(entries,parents){
 const sandbox={toHex:n=>'0x'+n.toString(16),findFunction:(_,offset)=>entries.get(offset)??null,
   findFirstCall:(_,entry)=>{if(entry.target===undefined)throw new Error('No call');return entry.target;}};
 vm.runInNewContext(unique+resolver+';globalThis.resolve=resolveCdpFilterTarget;',sandbox);
 return sandbox.resolve({},[],new Set(parents));
}
test('26134 diagnostic wrappers converge on same target',()=>{
 const target=0x39dad50;
 assert.equal(resolve(new Map([[0x39d1900,{begin:0x39d1900,target}],[0x39d4e80,{begin:0x39d4e80,target}],[target,{begin:target}]]),[0x39d1900,0x39d4e80]),target);
});
test('different final targets remain ambiguous',()=>assert.throws(()=>resolve(new Map([[1,{begin:1,target:3}],[2,{begin:2,target:4}],[3,{begin:3}],[4,{begin:4}]]),[1,2]),/found 2/));
test('single legacy wrapper still resolves',()=>assert.equal(resolve(new Map([[1,{begin:1,target:3}],[3,{begin:3}]]),[1]),3));
test('no wrappers fail',()=>assert.throws(()=>resolve(new Map(),[]),/found 0/));
test('mid-function target fails',()=>assert.throws(()=>resolve(new Map([[1,{begin:1,target:3}],[3,{begin:2}]]),[1]),/not a function entry/));
test('one unresolvable wrapper is not silently ignored',()=>assert.throws(()=>resolve(new Map([[1,{begin:1,target:3}],[2,{begin:2}],[3,{begin:3}]]),[1,2]),/No call/));
