import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {validateLaunchUri,launchMiniapp} from '../scripts/launch-miniapp.mjs';
const uri='weixin://launchapplet/?app_id=wx64479c83c7630409';
test('accept shortcut URI for the intended app',()=>assert.equal(validateLaunchUri(uri),uri));
test('reject other apps, protocols and extra commands',()=>{
 for(const u of ['https://example.com',uri+'&path=other',uri.replace('wx64479c83c7630409','other'),uri+'#fragment'])assert.throws(()=>validateLaunchUri(u));
});
test('use a constant command and pass the URI as data; do not actually launch during tests',async t=>{
 const root=await mkdtemp(join(tmpdir(),'jh-launch-'));t.after(()=>rm(root,{recursive:true,force:true}));
 await writeFile(join(root,'miniapp-launch.json'),JSON.stringify({enabled:true,uri,resetExistingWindow:false}));
 let called=false;
 assert.equal(await launchMiniapp(root,{execute:async(executable,args,options)=>{called=true;assert.equal(executable,'powershell.exe');assert.equal(options.env.JH_MINIAPP_LAUNCH_URI,uri);assert.ok(!args.join(' ').includes(uri));assert.equal(options.windowsHide,true);}}),true);
 assert.equal(called,true);
});
test('missing configuration does not invoke an application',async t=>{
 const root=await mkdtemp(join(tmpdir(),'jh-launch-'));t.after(()=>rm(root,{recursive:true,force:true}));
 assert.equal(await launchMiniapp(root,{execute:async()=>assert.fail('must not launch')}),false);
});

test('close an existing target window before activating the shortcut URI',async t=>{
 const root=await mkdtemp(join(tmpdir(),'jh-launch-'));t.after(()=>rm(root,{recursive:true,force:true}));
 await writeFile(join(root,'miniapp-launch.json'),JSON.stringify({enabled:true,uri}));
 const calls=[],reports=[];
 await launchMiniapp(root,{report:state=>reports.push(state),execute:async(executable,args,options)=>{
  calls.push(args);assert.equal(options.windowsHide,true);
  if(args.includes('-File'))return {stdout:JSON.stringify({existingWindowClosed:true,reason:'normal-window-close'})};
  assert.equal(calls.length,2);assert.equal(options.env.JH_MINIAPP_LAUNCH_URI,uri);return {stdout:''};
 }});
 assert.equal(calls.length,2);assert.equal(reports[0].existingWindowClosed,true);
});

test('failed window preparation prevents URI activation rather than force-killing processes',async t=>{
 const root=await mkdtemp(join(tmpdir(),'jh-launch-'));t.after(()=>rm(root,{recursive:true,force:true}));
 await writeFile(join(root,'miniapp-launch.json'),JSON.stringify({enabled:true,uri}));
 let calls=0;
 await assert.rejects(launchMiniapp(root,{execute:async()=>{calls++;throw new Error('close timeout');}}),/close timeout/);
 assert.equal(calls,1);
});
