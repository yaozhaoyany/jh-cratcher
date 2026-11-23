const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {createRequire}=require('node:module');
const roots=[path.resolve(__dirname,'../vendor/wmpfdebugger'),path.join(require('node:os').homedir(),'WMPFDebugger')];
let ts;
for(const root of roots){try{ts=createRequire(path.join(root,'package.json'))('typescript');break;}catch{}}
if(!ts)throw new Error('Install vendor/wmpfdebugger dependencies to run these tests');
const source=fs.readFileSync(path.resolve(__dirname,'../vendor/wmpfdebugger/src/platform/win32.ts'),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},reportDiagnostics:true});
assert.equal((compiled.diagnostics||[]).filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);
const e={};vm.runInNewContext(compiled.outputText,{exports:e,require:n=>n==='frida'?{}:require(n),console});
const old='C:\\runtime\\RadiumWMPF\\25560\\extracted\\runtime\\WeChatAppEx.exe';
const modern='C:\\runtime\\RadiumWMPF\\WeChatAppEx.exe';
const process=(pid,ppid,path,fileVersion,name='WeChatAppEx.exe')=>({pid,name,parameters:{ppid,path,fileVersion}});
test('legacy versioned directory',()=>assert.equal(e.versionFromPath(old),25560));
test('new layout has no version in path',()=>assert.equal(e.versionFromPath(modern),0));
test('new executable supplies build',()=>assert.equal(e.versionFromFile('2.5.8.26134'),26134));
test('WMPF 2.6 executable supplies build without a versioned executable path',()=>{
 assert.equal(e.versionFromFile('2.6.0.26514'),26514);
 const result=e.selectWmpf([process(2,1,modern,'2.6.0.26514')]);
 assert.equal(result.version,26514);assert.equal(result.pid,2);
});
test('do not mistake Weixin product version for WMPF build',()=>assert.equal(e.versionFromFile('4.2.0.53'),0));
test('reject unknown or malformed versions',()=>{for(const v of [undefined,'','2.5.8','2.5.8.2','garbage'])assert.equal(e.versionFromFile(v),0);});
test('select actual WMPF root with new layout',()=>{
 const result=e.selectWmpf([process(1,0,'C:\\Weixin.exe','4.2.0.53','Weixin.exe'),process(2,1,modern,'2.5.8.26134'),process(3,2,modern,'2.5.8.26134')]);
 assert.equal(result.pid,2);assert.equal(result.version,26134);
});
test('legacy process stays supported',()=>assert.equal(e.selectWmpf([process(2,1,old)]).version,25560));
test('missing path version and file version fail clearly',()=>assert.throws(()=>e.selectWmpf([process(2,1,modern)]),/build unavailable/));
test('conflicting directory and file versions fail',()=>assert.throws(()=>e.selectWmpf([process(2,1,old,'2.5.8.26134')]),/mismatch/));
test('multiple running builds fail',()=>assert.throws(()=>e.selectWmpf([process(2,1,old),process(3,1,modern,'2.5.8.26134')]),/Multiple/));
