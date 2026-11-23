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
