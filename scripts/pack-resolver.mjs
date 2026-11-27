export function normalizePack(value) {
  return String(value).trim().toUpperCase().replace(/[\s_-]/g, '');
}
export function resolvePack(tree, game, number, language='sc', packId, categoryId) {
  if (!Array.isArray(tree)) throw new Error('Invalid catalog');
  if(packId!==undefined&&(!Number.isSafeInteger(packId)||packId<=0))throw new Error('Invalid configured packId');
  if(categoryId!==undefined){
    if(!Number.isSafeInteger(categoryId)||categoryId<=0||packId===undefined)throw new Error('A category selection requires valid categoryId and packId');
    const parents=tree.flatMap(group=>group.packList||[]).filter(p=>p.type===1&&p.game_key===game&&p.game_sub_key===language&&!p.mini_app_hidden&&Number(p.categoryId)===categoryId&&normalizePack(String(p.categoryAlias||'').replace(/\(\d+\)$/,''))===normalizePack(number));
    const names=new Set(parents.map(p=>p.categoryName||p.packName));
    if(!parents.length||names.size!==1||!parents[0].categoryName&&!parents[0].packName)throw new Error('Configured parent category does not match catalog');
    // Explicit child IDs come from observed navigation, not a guessed ID.
    // The cloud result must subsequently confirm both the chosen ID and name.
    return {packId,packAlias:number,packName:parents[0].categoryName||parents[0].packName,categoryId,verifyPackName:true};
  }
  const unique = new Map();
  for (const category of tree) for (const pack of category.packList || []) {
    if (pack.type !== 2 || pack.game_key !== game || pack.game_sub_key !== language || pack.mini_app_hidden) continue;
    if (normalizePack(pack.packAlias) === normalizePack(number)) unique.set(Number(pack.packId), pack);
  }
  const candidates=packId===undefined?[...unique.values()]:[...unique.values()].filter(p=>Number(p.packId)===packId);
  if(candidates.length!==1){
    const details=[...unique.values()].map(p=>`${p.packId}: ${p.packName}`).join('; ');
    throw new Error(`Expected one visible ${language} pack for ${game}/${number}${packId===undefined?'':` (packId=${packId})`}; found ${candidates.length}${details?`. Candidates: ${details}. Specify {number, packId} in collection-config.json`:''}`);
  }
  const pack=candidates[0];
  if (!Number.isSafeInteger(Number(pack.packId)) || Number(pack.packId)<=0) throw new Error('Invalid catalog packId');
  return pack;
}
