import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectEntry} from '../scripts/audit-collection.mjs';
const category={game_key:'gundam',game_sub_key:'sc'};
const pack=(id)=>({...category,type:2,packAlias:'GD03',packId:id,packName:'name '+id});
test('repeated category appearances are deduplicated, distinct packs are ambiguous',()=>{
 assert.equal(inspectEntry([{packList:[pack(140),pack(140)]}],category,'GD03').status,'unique');
 const tree=[{packList:[pack(140),pack(100030)]}];
 assert.equal(inspectEntry(tree,category,'GD03').status,'ambiguous');
 assert.equal(inspectEntry(tree,category,{number:'GD03',packId:140}).status,'pinned');
 assert.equal(inspectEntry(tree,category,{number:'GD03',packId:999}).status,'pin_mismatch');
});
test('category references with numbered suffix are distinguished from actual pack IDs',()=>{
 const ygo={game_key:'ygo',game_sub_key:'sc'};
 const result=inspectEntry([{packList:[{...ygo,type:1,categoryAlias:'BLZD(1304)',categoryId:5750}]}],ygo,'BLZD');
 assert.equal(result.status,'category_only');assert.equal(result.categories[0].categoryId,5750);assert.equal(result.candidates.length,0);
});
test('other languages and hidden entries do not count as matches',()=>{
 assert.equal(inspectEntry([{packList:[{...pack(1),game_sub_key:'jp'},{...pack(2),mini_app_hidden:1}]}],category,'GD03').status,'missing');
});
