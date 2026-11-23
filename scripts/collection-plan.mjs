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

export function collectionPlan(config,tree,game,number){
 const batch=number.toLowerCase()==='all';
 const requested=batch?config?.[game]:[number];
 if(!Array.isArray(requested)||!requested.length)throw new Error(`No packs configured for ${game}; edit collection-packs.json`);
 const seenNames=new Set(),seenIds=new Set(),plan=[];
 for(const entry of requested){
  if(typeof entry!=='string'||!/^[a-zA-Z0-9_-]+$/.test(entry)||entry.toLowerCase()==='all')throw new Error(`Invalid configured pack for ${game}`);
  const key=normalizePack(entry);
  if(seenNames.has(key))continue;seenNames.add(key);
  // Resolve the entire plan before attaching; missing/ambiguous packs stop
  // immediately rather than silently skipping configured items.
  const pack=resolvePack(tree,game,entry);
  if(!seenIds.has(Number(pack.packId))){plan.push({number:entry.toUpperCase(),pack});seenIds.add(Number(pack.packId));}
 }
 return plan;
}
