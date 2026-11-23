export function normalizePack(value) {
  return String(value).trim().toUpperCase().replace(/[\s_-]/g, '');
}
export function resolvePack(tree, game, number) {
  if (!Array.isArray(tree)) throw new Error('Invalid catalog');
  const unique = new Map();
  for (const category of tree) for (const pack of category.packList || []) {
    if (pack.type !== 2 || pack.game_key !== game || pack.game_sub_key !== 'sc' || pack.mini_app_hidden) continue;
    if (normalizePack(pack.packAlias) === normalizePack(number)) unique.set(Number(pack.packId), pack);
  }
  if (unique.size !== 1) throw new Error(`Expected one visible sc pack for ${game}/${number}; found ${unique.size}`);
  const pack=[...unique.values()][0];
  if (!Number.isSafeInteger(Number(pack.packId)) || Number(pack.packId)<=0) throw new Error('Invalid catalog packId');
  return pack;
}
