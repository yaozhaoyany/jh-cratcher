import {readFile,access} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {spawn} from 'node:child_process';
export async function ensureBridgeDependencies(root){
 const vendor=resolve(root,'vendor/wmpfdebugger');
 const manifest=JSON.parse(await readFile(resolve(vendor,'package.json'),'utf8'));
 const missing=[];
 for(const [name,version]of Object.entries(manifest.dependencies)){
  let found=false;
  for(const base of [resolve(vendor,'node_modules'),resolve(root,'node_modules')]){
   try{const metadata=JSON.parse(await readFile(resolve(base,name,'package.json'),'utf8'));if(metadata.version===version){found=true;break;}}catch{}
  }
  if(!found)missing.push(name);
 }
 if(!missing.length)return;
 const npm=resolve(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');
 try{await access(npm);}catch{throw new Error('Bridge dependencies missing. Install with: npm install --prefix vendor/wmpfdebugger');}
 console.log('Preparing pinned WMPF dependencies: '+missing.join(', '));
 await new Promise((resolvePromise,reject)=>{
  const child=spawn(process.execPath,[npm,'install','--prefix',vendor,'--omit=dev','--no-audit','--no-fund'],{windowsHide:true,stdio:'inherit',timeout:180000});
  child.once('error',reject);child.once('exit',code=>code===0?resolvePromise():reject(new Error('WMPF dependency installation failed')));
 });
}
