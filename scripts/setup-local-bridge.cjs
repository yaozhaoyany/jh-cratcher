// Copy already installed dependency packages. No network or install scripts.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createRequire,builtinModules}=require('node:module');
const source=path.resolve(process.argv[2]||path.join(os.homedir(),'WMPFDebugger/node_modules'));
const target=path.resolve(__dirname,'../vendor/wmpfdebugger/node_modules');
if(source===target)throw new Error('Source and destination must differ');
const packages=new Map();
function visit(name,from,optional=false){
  const req=createRequire(from);
  const candidates=req.resolve.paths(name)||[];
  const dir=candidates.map(base=>path.join(base,name)).find(p=>fs.existsSync(path.join(p,'package.json')));
  if(!dir){if(optional||builtinModules.includes(name))return;throw new Error('Installed package missing: '+name);}
  if(packages.has(dir))return;
  const relative=path.relative(source,dir);
  if(relative.startsWith('..')||path.isAbsolute(relative))throw new Error('Dependency resolves outside source installation: '+name);
  packages.set(dir,relative);
  const metadata=JSON.parse(fs.readFileSync(path.join(dir,'package.json'),'utf8'));
  for(const dependency of Object.keys(metadata.dependencies||{}))visit(dependency,path.join(dir,'package.json'));
  for(const dependency of Object.keys(metadata.optionalDependencies||{}))visit(dependency,path.join(dir,'package.json'),true);
}
for(const name of ['frida','protobufjs','ws','ts-node','typescript'])visit(name,path.join(source,'../package.json'));
fs.mkdirSync(target,{recursive:true});
for(const [dir,relative] of packages)fs.cpSync(dir,path.join(target,relative),{recursive:true,dereference:true});
fs.writeFileSync(path.join(target,'jh-local-dependencies.json'),JSON.stringify({copiedAt:new Date().toISOString(),source,packages:[...packages.values()]},null,2));
console.log(`Copied ${packages.size} installed packages. No downloads or install scripts.`);
console.log('Bridge dependencies: '+target);
