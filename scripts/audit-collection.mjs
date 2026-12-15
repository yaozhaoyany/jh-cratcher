// Audit configuration aliases without connecting to WeChat or collecting cards.
import {readFile,writeFile,mkdir,stat,rename} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {normalizePack,resolvePack} from './pack-resolver.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export function inspectEntry(tree,category,entry){
 const number=typeof entry==='string'?entry:entry.number,pinnedId=typeof entry==='object'?entry.packId:undefined;
 const packs=new Map(),references=new Map(),key=normalizePack(number);
 for(const group of tree)for(const row of group.packList||[]){
  if(row.game_key!==category.game_key||row.game_sub_key!==category.game_sub_key||row.mini_app_hidden)continue;
  if(row.type===2&&normalizePack(row.packAlias)===key)packs.set(Number(row.packId),{packId:Number(row.packId),name:row.packName,alias:row.packAlias});
  if(row.type===1&&[row.categoryAlias,row.packName,row.categoryName].some(alias=>alias&&(normalizePack(alias)===key||normalizePack(String(alias).replace(/\(\d+\)$/,''))===key)))references.set(Number(row.categoryId),{categoryId:Number(row.categoryId),name:row.categoryName||row.packName,alias:row.categoryAlias});
 }
 const candidates=[...packs.values()],categories=[...references.values()];
 let status=pinnedId!==undefined?(packs.has(pinnedId)?'pinned':'pin_mismatch'):candidates.length>1?'ambiguous':candidates.length===1?'unique':categories.length?'category_only':'missing';
 if(entry?.categoryId!==undefined){try{resolvePack(tree,category.game_key,number,category.game_sub_key,pinnedId,entry.categoryId,entry);status='pinned_child';}catch{status='pin_mismatch';}}
 return {number,...(pinnedId===undefined?{}:{pinnedId}),status,candidates,categories};
}
async function main(){
 const config=JSON.parse(await readFile(resolve(root,'collection-config.json'),'utf8'));
 await mkdir(resolve(root,'runs'),{recursive:true});
 const reports=await Promise.all(config.games.filter(g=>g.packs.length).map(async category=>{
  const report={id:category.id,enabled:category.enabled,catalog_file:category.catalog_file};
  const cache=resolve(root,'runs',`catalog-${category.catalog_file}`);
  let tree;
  try{
   if(!/^category_tree_[a-z0-9_]+_v2\.json$/.test(category.catalog_file||''))throw new Error('Unconfirmed catalog filename');
   const response=await fetch(`https://m-static-src.jihuanshe.com/configs/category_tree/${category.catalog_file}?time=${Date.now()}`,{signal:AbortSignal.timeout(15000)});
   if(!response.ok)throw new Error('HTTP '+response.status);
   tree=await response.json();if(!Array.isArray(tree))throw new Error('Catalog is not an array');
   await writeFile(cache+'.audit.tmp',JSON.stringify(tree,null,2));await rename(cache+'.audit.tmp',cache);
   report.source='live';report.catalog_at=new Date().toISOString();
  }catch(error){
   report.fetch_error=error.cause?.code||error.message;
   try{tree=JSON.parse(await readFile(cache,'utf8'));report.source='cached';report.catalog_at=(await stat(cache)).mtime.toISOString();}catch{}
  }
  if(!tree){report.source='unavailable';report.entries=category.packs.map(entry=>({number:typeof entry==='string'?entry:entry.number,status:'unverified'}));}
  else report.entries=category.packs.map(entry=>inspectEntry(tree,category,entry));
  return report;
 }));
 const summary={};for(const report of reports)for(const entry of report.entries)summary[entry.status]=(summary[entry.status]||0)+1;
 const target=resolve(root,'runs/collection-audit-latest.json');
 await writeFile(target,JSON.stringify({checked_at:new Date().toISOString(),summary,categories:reports},null,2));
 for(const report of reports){console.log(`${report.id}: ${report.source}${report.fetch_error?' (fetch: '+report.fetch_error+')':''}`);for(const entry of report.entries){console.log(`  ${entry.number}: ${entry.status}`);if(entry.status!=='unique')for(const c of [...(entry.candidates||[]),...(entry.categories||[])])console.log('    '+JSON.stringify(c));}}
 console.log('Summary: '+JSON.stringify(summary));console.log('Output: '+target);
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();
