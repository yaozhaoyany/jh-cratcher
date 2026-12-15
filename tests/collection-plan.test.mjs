import test from 'node:test';
import assert from 'node:assert/strict';
import {collectionPlan,buildCollectionPlan} from '../scripts/collection-plan.mjs';
import {parseArguments} from '../scripts/collector-lifecycle.mjs';
const pack=(alias,id)=>({packAlias:alias,packId:id,type:2,game_key:'dgm',game_sub_key:'sc'});
const tree=[{packList:[pack('BT-24',1),pack('EX-13',2)]}];

test('child packs retain their own names and IDs when aliases overlap',()=>{
 const catalog=[{packList:[{game_key:'ygo',game_sub_key:'sc',type:1,categoryId:5778,categoryAlias:'BETB(1306)',categoryName:'勇无止尽'}]}];
 const config={ygo:[
  {number:'BETB',categoryId:5778,packId:100136},
  {number:'BETB',categoryId:5778,parentNumber:'BETB',packId:100165,name:'BETB 勇无止尽 +1扩张包'},
  {number:'26BZ',categoryId:5778,parentNumber:'BETB',packId:100166,name:'26BZ 勇无止尽 补缀包'}
 ]};
 const batch=collectionPlan(config,catalog,'ygo','all');
 assert.deepEqual(batch.map(({pack})=>[pack.packId,pack.packName,pack.verifyPackName]),[
  [100136,'勇无止尽',true],[100165,'勇无止尽 +1扩张包',true],[100166,'勇无止尽 补缀包',true]
 ]);
 assert.deepEqual(collectionPlan(config,catalog,'ygo','BETB'),[batch[0]]);
 config.ygo[2].name='26BZ 混沌原初 补缀包';
 assert.throws(()=>collectionPlan(config,catalog,'ygo','all'),/parent category/);
});

test('mixed pack list honors pinned ID for batch and single-pack collection',()=>{
 const config={dgm:['BT-24',{number:'EX-13',packId:3}]};
 const catalog=[{packList:[...tree[0].packList,pack('EX-13',3)]}];
 assert.deepEqual(collectionPlan(config,catalog,'dgm','all').map(p=>p.pack.packId),[1,3]);
 assert.equal(collectionPlan(config,catalog,'dgm','EX-13')[0].pack.packId,3);
 assert.throws(()=>collectionPlan({dgm:[{number:'EX-13',packId:'3'}]},catalog,'dgm','all'),/Invalid configured/);
});

test('full set aliases with parentheses work in configured lists and CLI arguments',()=>{
 const names=['BLZD(1304)','CORI(1305)','BETB(1306)','IMPH(1307)'];
 const catalog=[{packList:names.map((name,index)=>({...pack(name,index+1),game_key:'ygo'}))}];
 const plan=collectionPlan({ygo:names},catalog,'ygo','all');
 assert.deepEqual(plan.map(p=>p.number),names);
 assert.equal(parseArguments(['ygo_sc','BLZD(1304)']).number,'BLZD(1304)');
 assert.throws(()=>collectionPlan({ygo:['../bad']},catalog,'ygo','all'));
});

test('global batch preserves game and pack order and scopes duplicate IDs to their game',async()=>{
 const calls=[],messages=[];
 const plan=await buildCollectionPlan({game:'all',number:'all',gameOrder:['ygo','dgm','opcg','dgm'],config:{ygo:['P-1'],dgm:['EX-13','BT-24'],opcg:[]},report:m=>messages.push(m),loadCatalog:async key=>{
  calls.push(key);return key==='dgm'?tree:[{packList:[{...pack('P-1',1),game_key:'ygo'}]}];
 }});
 assert.deepEqual(calls,['ygo','dgm']);
 assert.deepEqual(plan.map(p=>[p.game,p.number,p.pack.packId]),[['ygo','P-1',1],['dgm','EX-13',2],['dgm','BT-24',1]]);
 assert.equal(messages.length,1);
});
test('global batch rejects missing lists, empty plans and single pack arguments',async()=>{
 await assert.rejects(buildCollectionPlan({game:'all',number:'all',gameOrder:['dgm'],config:{},loadCatalog:async()=>tree}),/Missing pack array/);
 await assert.rejects(buildCollectionPlan({game:'all',number:'all',gameOrder:['dgm'],config:{dgm:[]},loadCatalog:async()=>assert.fail()}),/No configured packs/);
 await assert.rejects(buildCollectionPlan({game:'all',number:'BT-24'}),/without a single pack/);
});
test('single-game collection does not require global game order',async()=>{
 const plan=await buildCollectionPlan({game:'dgm',number:'BT-24',loadCatalog:async()=>tree});
 assert.equal(plan[0].game,'dgm');assert.equal(plan[0].number,'BT-24');
 assert.equal(parseArguments(['all']).number,'all');
});

test('omitted pack and all both select batch; keep-alive also works without a pack',()=>{
 assert.equal(parseArguments(['dgm']).number,'all');
 assert.equal(parseArguments(['dgm','all']).number,'all');
 assert.deepEqual(parseArguments(['dgm','--keep-alive']),{game:'dgm',number:'all',keepAlive:true});
 assert.throws(()=>parseArguments([]));
});
test('batch preserves configured order and deduplicates aliases',()=>{
 const plan=collectionPlan({dgm:['EX-13','BT-24','bt_24']},tree,'dgm','all');
 assert.deepEqual(plan.map(item=>item.number),['EX-13','BT-24']);
 assert.deepEqual(plan.map(item=>item.pack.packId),[2,1]);
});
test('single-pack collection does not require a configured game list',()=>{
 assert.equal(collectionPlan({},tree,'dgm','BT-24')[0].pack.packId,1);
});
test('missing or empty game lists and invalid entries fail explicitly',()=>{
 for(const config of [{},{dgm:[]},{dgm:'BT-24'},{dgm:['../BT-24']},{dgm:['all']}])
  assert.throws(()=>collectionPlan(config,tree,'dgm','all'));
});
test('resolve the whole batch before any collection, rejecting missing or ambiguous packs',()=>{
 assert.throws(()=>collectionPlan({dgm:['BT-24','BT-25']},tree,'dgm','all'),/found 0/);
 assert.throws(()=>collectionPlan({dgm:['BT-24']},[{packList:[pack('BT-24',1),pack('BT-24',3)]}],'dgm','all'),/found 2/);
});
