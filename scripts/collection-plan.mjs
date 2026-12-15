import {normalizePack,resolvePack} from './pack-resolver.mjs';

export async function buildCollectionPlan({game,number,config,gameOrder,loadCatalog,report=()=>{}}){
 if(game==='all'&&number.toLowerCase()!=='all')throw new Error('Use all without a single pack number');
 const games=game==='all'?gameOrder:[game];
 if(!Array.isArray(games)||!games.length)throw new Error('No games configured in collection-games.json');
 const seen=new Set(),plan=[];
 for(const key of games){
  if(typeof key!=='string'||!/^[a-z0-9_]+$/.test(key)||key==='all')throw new Error('Invalid game in collection-games.json');
  if(seen.has(key))continue;seen.add(key);
  if(game==='all'){
   if(!Array.isArray(config?.[key]))throw new Error(`Missing pack array for ${key} in collection-packs.json`);
   if(!config[key].length){report(`Skipping ${key}: its configured pack list is empty.`);continue;}
  }
  const tree=await loadCatalog(key);
  for(const item of collectionPlan(config,tree,key,number))plan.push({...item,game:key});
 }
 if(!plan.length)throw new Error('No configured packs to collect');
 return plan;
}

export function collectionPlan(config,tree,game,number,language='sc'){
 const batch=number.toLowerCase()==='all';
 let requested=batch?config?.[game]:[number];
 if(!batch){
  const pinned=(config?.[game]||[]).filter(entry=>entry&&typeof entry==='object'&&entry.packId!==undefined&&normalizePack(entry.number)===normalizePack(number));
  // A shared alias still selects the original ordinary pack when used alone.
  const ordinary=pinned.filter(entry=>entry.parentNumber===undefined);
  if(ordinary.length===1)requested=ordinary;
  else if(pinned.length>1)throw new Error(`Multiple configured pack IDs for ${game}/${number}; use the configured batch list`);
  else if(pinned.length===1)requested=pinned;
 }
 if(!Array.isArray(requested)||!requested.length)throw new Error(`No packs configured for ${game}; edit collection-packs.json`);
 const seenNames=new Set(),seenIds=new Set(),plan=[];
 for(const entry of requested){
  const number=typeof entry==='string'?entry:entry?.number;
  const packId=typeof entry==='object'&&entry!==null?entry.packId:undefined;
  if(typeof number!=='string'||!/^[a-zA-Z0-9_()-]+$/.test(number)||number.toLowerCase()==='all'||(packId!==undefined&&(!Number.isSafeInteger(packId)||packId<=0)))throw new Error(`Invalid configured pack for ${game}`);
  const key=normalizePack(number)+':'+(packId??'auto');
  if(seenNames.has(key))continue;seenNames.add(key);
  // Resolve the entire plan before attaching; missing/ambiguous packs stop
  // immediately rather than silently skipping configured items.
  const pack=resolvePack(tree,game,number,language,packId,entry.categoryId,entry);
  if(!seenIds.has(Number(pack.packId))){plan.push({number:number.toUpperCase(),pack});seenIds.add(Number(pack.packId));}
 }
 return plan;
}
