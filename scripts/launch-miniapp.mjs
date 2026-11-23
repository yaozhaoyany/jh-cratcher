import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
export function validateLaunchUri(value){
 const url=new URL(value);
 if(url.protocol!=='weixin:'||url.hostname!=='launchapplet'||url.pathname!=='/'||url.username||url.password||url.port||url.hash||url.searchParams.get('app_id')!=='wx64479c83c7630409'||[...url.searchParams].length!==1)throw new Error('Unrecognized miniapp launch URI');
 return url.toString();
}
export async function launchMiniapp(root,{execute=promisify(execFile),report=()=>{}}={}){
 let config;try{config=JSON.parse(await readFile(resolve(root,'miniapp-launch.json'),'utf8'));}catch(error){if(error.code==='ENOENT')return false;throw error;}
 if(!config.enabled)return false;
 const uri=validateLaunchUri(config.uri);
 // Must finish before URI activation; never repeatedly close an initializing
 // app, and stop rather than force-kill if normal window closure fails.
 if(config.resetExistingWindow!==false){
  const prepared=await execute('powershell.exe',['-NoProfile','-NonInteractive','-File',resolve(root,'scripts/prepare-miniapp-window.ps1')],{windowsHide:true,timeout:10000});
  const state=JSON.parse(prepared.stdout.trim());
  if(typeof state.existingWindowClosed!=='boolean')throw new Error('Invalid miniapp window preparation result');
  report(state);
 }
 await execute('powershell.exe',['-NoProfile','-NonInteractive','-Command',"$ErrorActionPreference='Stop'; Start-Process -FilePath $env:JH_MINIAPP_LAUNCH_URI"],{
  windowsHide:true,timeout:10000,env:{...process.env,JH_MINIAPP_LAUNCH_URI:uri}
 });
 return true;
}
