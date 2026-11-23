const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.resolve(__dirname,'../vendor/wmpfdebugger/frida/autodetect/win32.js'),'utf8');
const box={};vm.runInNewContext(source.slice(source.indexOf('const traceSceneFlow ='),source.indexOf('const sceneInstructions ='))+';globalThis.trace=traceSceneFlow;',box);
const root={rcx:{path:[],add:0,kind:'ptr'}};
function run(rows){return box.trace(rows.map((r,offset)=>({offset,mnemonic:r[0],operands:r[1]||'',...(r[2]||{})})),0,root);}
const clean=v=>JSON.parse(JSON.stringify(v));
test('follow different registers and large offsets to exact scene comparison',()=>{
 const r=run([['mov','rdi, rcx'],['mov','r10, qword ptr [rdi + 0x380]'],['mov','rbx, qword ptr [r10 + 0x28]'],['cmp','dword ptr [rbx + 0x230], 0x44d']]);
 assert.deepEqual(clean(r.comparisons),[[0x380,0x28,0x230]]);
});
test('read scalar before scene comparison',()=>assert.deepEqual(clean(run([['mov','eax, dword ptr [rcx + 0x218]'],['cmp','eax, 1101']]).comparisons),[[0x218]]));
test('77 does not match 1101',()=>assert.equal(run([['cmp','dword ptr [rcx + 0x1c8], 0x4d']]).comparisons.length,0));
test('volatile register provenance is invalidated by calls',()=>assert.equal(run([['call','', {target:99}],['cmp','dword ptr [rcx + 8], 1101']]).comparisons.length,0));
test('nonvolatile root survives calls',()=>assert.deepEqual(clean(run([['mov','rsi, rcx'],['call','',{target:99}],['cmp','dword ptr [rsi + 8], 1101']]).comparisons),[[8]]));
test('branch merge drops conflicting pointer provenance',()=>{
 const r=run([['je','',{branch:3}],['mov','rax, qword ptr [rcx + 8]'],['jmp','',{branch:4}],['mov','rax, qword ptr [rcx + 16]'],['cmp','dword ptr [rax + 32], 1101']]);
 assert.equal(r.comparisons.length,0);
});
test('32-bit register overwrite destroys pointer provenance',()=>assert.equal(run([['mov','eax, 0'],['cmp','dword ptr [rax + 8], 1101']]).comparisons.length,0));
test('unknown destructive instruction invalidates destination',()=>assert.equal(run([['add','rcx, 8'],['cmp','dword ptr [rcx + 8], 1101']]).comparisons.length,0));
test('call argument chain recorded without fixed instruction window',()=>{
 const rows=[['mov','rsi, rcx'],...Array.from({length:60},()=>['nop','']),['mov','rax, qword ptr [rsi + 0x380]'],['mov','rcx, qword ptr [rax + 24]'],['call','',{target:100}]];
 assert.deepEqual(clean(run(rows).calls),[{target:100,argument:{path:[0x380,24],add:0,kind:'ptr'}}]);
});
