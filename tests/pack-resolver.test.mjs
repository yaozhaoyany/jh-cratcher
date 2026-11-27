import test from 'node:test';
import assert from 'node:assert/strict';
import {resolvePack} from '../scripts/pack-resolver.mjs';
const pack={type:2,game_key:'dgm',game_sub_key:'sc',packId:100028,packAlias:'EX-13',mini_app_hidden:0};
test('same pack in two categories resolves once; aliases accept punctuation differences',()=>{
  assert.equal(resolvePack([{packList:[pack]},{packList:[{...pack}]}],'dgm','ex13').packId,100028);
});
test('different IDs with same alias are ambiguous, never choose the first',()=>{
  assert.throws(()=>resolvePack([{packList:[pack,{...pack,packId:100029}]}],'dgm','EX-13'),/found 2/);
});
test('exclude hidden packs, other games, languages and category references',()=>{
  const bad=[{...pack,mini_app_hidden:1},{...pack,game_key:'ygo'},{...pack,game_sub_key:'jp'},{...pack,type:1}];
  assert.throws(()=>resolvePack([{packList:bad}],'dgm','EX-13'),/found 0/);
});
test('missing alias is not guessed as a sequential pack ID',()=>{
  assert.throws(()=>resolvePack([{packList:[pack]}],'dgm','BT-27'),/found 0/);
});

test('explicit ID resolves ambiguous aliases and still validates game, language and alias',()=>{
 const tree=[{packList:[pack,{...pack,packId:100029}]}];
 assert.equal(resolvePack(tree,'dgm','EX-13','sc',100029).packId,100029);
 for(const args of [['dgm','EX-13','sc',999],['dgm','WRONG','sc',100029],['dgm','EX-13','jp',100029],['ygo','EX-13','sc',100029]])assert.throws(()=>resolvePack(tree,...args),/found 0/);
});

test('observed child pack selection requires its matching parent and runtime name verification',()=>{
 const tree=[{packList:[{type:1,game_key:'ygo',game_sub_key:'sc',categoryId:5750,categoryAlias:'BLZD(1304)',categoryName:'炽热支配'}]}];
 const chosen=resolvePack(tree,'ygo','BLZD','sc',100005,5750);
 assert.equal(chosen.packId,100005);assert.equal(chosen.packName,'炽热支配');assert.equal(chosen.verifyPackName,true);
 for(const args of [['ygo','CORI','sc',100005,5750],['ygo','BLZD','jp',100005,5750],['ygo','BLZD','sc',100005,5761]])assert.throws(()=>resolvePack(tree,...args),/parent category/);
});
