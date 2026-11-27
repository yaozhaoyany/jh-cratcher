import {collectionPlan} from './collection-plan.mjs';
export async function configuredPlan(config,game,number,loadCatalog,report=()=>{}){
 if(config?.schema_version!==2||!Array.isArray(config.games))throw new Error('Invalid collection-config.json');
 if(game==='all'&&number.toLowerCase()!=='all')throw new Error('Use all without a single pack number');
 const ids=new Set();
 for(const entry of config.games){
  if(!/^[a-z0-9_]+$/.test(entry.id)||entry.id==='all'||!(/^[a-z0-9_]+$/.test(entry.game_key))||!(/^[a-z0-9_]+$/.test(entry.game_sub_key))||ids.has(entry.id)||typeof entry.enabled!=='boolean'||!Array.isArray(entry.packs))throw new Error('Invalid or duplicate category in collection-config.json');
  ids.add(entry.id);
 }
 // Preserve old short commands only when an explicit sc entry exists (or
 // there is exactly one category); never silently choose a language.
 let selected=game==='all'?config.games.filter(g=>g.enabled):config.games.filter(g=>g.id===game);
 if(game!=='all'&&!selected.length){
  const matches=config.games.filter(g=>g.game_key===game);
  selected=matches.length===1?matches:matches.filter(g=>g.game_sub_key==='sc');
 }
 if(!selected.length)throw new Error(`No configured game: ${game}`);
 const plan=[];
 for(const entry of selected){
  if(game==='all'&&!entry.packs.length){report(`Skipping ${entry.game_key}: no configured packs.`);continue;}
  if(!/^category_tree_[a-z0-9_]+_v2\.json$/.test(entry.catalog_file||''))throw new Error(`No confirmed catalog file for ${entry.id}; configure catalog_file in collection-config.json`);
  const tree=await loadCatalog(entry.game_key,entry.catalog_file);
  for(const item of collectionPlan({[entry.game_key]:entry.packs},tree,entry.game_key,number,entry.game_sub_key))plan.push({...item,game:entry.game_key,gameSubKey:entry.game_sub_key,category:entry.id});
 }
 if(!plan.length)throw new Error('No configured packs to collect');
 return plan;
}
