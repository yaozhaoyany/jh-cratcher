import { IPlatform, WmpfProcessInfo } from './types';
import * as frida from 'frida';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
type Record = {pid:number;name:string;parameters:{ppid?:number;path?:string;fileVersion?:string}};
export function versionFromFile(value?:string):number {
    // WMPF moved from 2.5.x to 2.6.x (observed 2.6.0.26514).
    // Keep the WMPF major version constraint; Weixin's 4.x is not a build.
    const match=value?.trim().match(/^2\.\d+\.\d+\.(\d+)$/);
    const build=match?Number(match[1]):0;
    return Number.isSafeInteger(build)&&build>=10000?build:0;
}
export function versionFromPath(path?:string):number {
    const m=path?.match(/(?:^|[\\/])RadiumWMPF[\\/](\d+)(?:[\\/]|$)/i);
    return m?Number(m[1]):0;
}
export function selectWmpf(records:Record[]):WmpfProcessInfo {
    const all=records.filter(p=>p.name.toLowerCase()==='wechatappex.exe');
    if(!all.length)throw new Error('[frida] WeChatAppEx.exe not found; open a miniapp first');
    const version=(p:Record)=>{
        const pathVersion=versionFromPath(p.parameters.path),fileVersion=versionFromFile(p.parameters.fileVersion);
        if(pathVersion&&fileVersion&&pathVersion!==fileVersion)throw new Error('[frida] WMPF path/file version mismatch');
        return fileVersion||pathVersion;
    };
    const valid=all.filter(p=>version(p));
    if(!valid.length)throw new Error('[frida] WMPF build unavailable from both directory and executable version; no version was guessed');
    if(new Set(valid.map(p=>version(p))).size>1)throw new Error('[frida] Multiple WMPF versions; restart WeChat before retrying');
    const ids=new Set(all.map(p=>p.pid));
    const score=(p:Record)=>(ids.has(Number(p.parameters.ppid))?0:100000)+all.filter(c=>c.parameters.ppid===p.pid).length;
    valid.sort((a,b)=>score(b)-score(a)||a.pid-b.pid);
    return {pid:valid[0].pid,version:version(valid[0])};
}
export class WindowsPlatform implements IPlatform {
    async findWmpfProcess():Promise<WmpfProcessInfo> {
        const device=await frida.getLocalDevice();
        const raw=await device.enumerateProcesses({scope:frida.Scope.Full});
        const records:Record[]=raw.map(p=>({pid:p.pid,name:p.name,parameters:{ppid:Number(p.parameters.ppid)||undefined,path:typeof p.parameters.path==='string'?p.parameters.path:undefined}}));
        if(records.some(p=>p.name.toLowerCase()==='wechatappex.exe'&&!versionFromPath(p.parameters.path)) || !records.some(p=>p.name.toLowerCase()==='wechatappex.exe')) {
            try {
                const {stdout}=await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-Command',
                    '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $ErrorActionPreference="Stop"; $p=@(Get-CimInstance Win32_Process -Filter "Name=\'WeChatAppEx.exe\'" | ForEach-Object { $v=$null; if($_.ExecutablePath){$v=[System.Diagnostics.FileVersionInfo]::GetVersionInfo($_.ExecutablePath)}; [pscustomobject]@{ProcessId=$_.ProcessId;ParentProcessId=$_.ParentProcessId;ExecutablePath=$_.ExecutablePath;FileVersion=$v.FileVersion} }); ConvertTo-Json -InputObject $p -Compress'],
                    {windowsHide:true,timeout:10000,maxBuffer:1024*1024});
                const parsed=JSON.parse(stdout.replace(/^\uFEFF/,''));
                for(const item of (Array.isArray(parsed)?parsed:[parsed])) {
                    if(!item?.ProcessId)continue;
                    const existing=records.find(p=>p.pid===Number(item.ProcessId));
                    if(existing){existing.parameters.path=item.ExecutablePath||existing.parameters.path;existing.parameters.ppid=Number(item.ParentProcessId)||existing.parameters.ppid;existing.parameters.fileVersion=item.FileVersion;}
                    else records.push({pid:Number(item.ProcessId),name:'WeChatAppEx.exe',parameters:{path:item.ExecutablePath,ppid:Number(item.ParentProcessId),fileVersion:item.FileVersion}});
                }
            }catch(error){console.warn('[frida] Windows process-path fallback failed:',error instanceof Error?error.message:'unknown error');}
        }
        const result=selectWmpf(records);
        console.log(`[frida] detected WMPF ${result.version}, pid ${result.pid}`);
        return result;
    }
}
