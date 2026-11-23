// Read-only diagnostics: process IDs, executable paths and file versions only.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {createRequire} = require('node:module');
const {execFile} = require('node:child_process');
const {promisify} = require('node:util');
async function main() {
  const report={checkedAt:new Date().toISOString(),frida:[],windows:[]};
  const roots=[path.resolve(__dirname,'../vendor/wmpfdebugger'),path.join(os.homedir(),'WMPFDebugger')];
  for(const root of roots) {
    try {
      const local=createRequire(path.join(root,'package.json'));
      const frida=local('frida');
      const device=await frida.getLocalDevice();
      const processes=await device.enumerateProcesses({scope:frida.Scope.Full});
      report.frida=processes.filter(p=>/^(WeChatAppEx|Weixin|WeChat)\.exe$/i.test(p.name)).map(p=>({
        pid:p.pid,name:p.name,metadataKeys:Object.keys(p.parameters),
        path:p.parameters.path??null,ppid:p.parameters.ppid??null
      }));
      report.fridaSource=root;
      break;
    } catch(error) {report.fridaError=error.message;}
  }
  const script=`[Console]::OutputEncoding=[System.Text.Encoding]::UTF8;
    $ErrorActionPreference='Stop';
    $rows=@(Get-CimInstance Win32_Process -Filter "Name='WeChatAppEx.exe' OR Name='Weixin.exe' OR Name='WeChat.exe'" | ForEach-Object {
      $p=$_; $v=$null; $ve=$null;
      if($p.ExecutablePath){try{$v=[System.Diagnostics.FileVersionInfo]::GetVersionInfo($p.ExecutablePath)}catch{$ve=$_.Exception.Message}}
      [pscustomobject]@{pid=$p.ProcessId;ppid=$p.ParentProcessId;name=$p.Name;path=$p.ExecutablePath;fileVersion=$v.FileVersion;productVersion=$v.ProductVersion;versionReadError=$ve}
    }); ConvertTo-Json -InputObject $rows -Compress`;
  try {
    const {stdout}=await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,timeout:20000,maxBuffer:2*1024*1024,encoding:'utf8'});
    report.windows=JSON.parse(stdout.replace(/^\uFEFF/,''));
  } catch(error){report.windowsError=error.message;}
  const output=path.resolve(__dirname,'../runs/wmpf-process-diagnostic.json');
  fs.mkdirSync(path.dirname(output),{recursive:true});
  fs.writeFileSync(output,JSON.stringify(report,null,2));
  console.log('Saved: '+output);
  console.log('Frida processes: '+report.frida.length+'; Windows processes: '+(report.windows?.length??0));
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
