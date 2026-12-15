import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {configuredPlan} from '../scripts/configured-plan.mjs';
const config={schema_version:2,games:[{id:'ygo_ocg',game_key:'ygo',enabled:true,game_sub_key:'ocg',packs:['TEST'],catalog_file:'category_tree_ocg_v2.json'}]};
const tree=[{packList:[{game_key:'ygo',game_sub_key:'ocg',type:2,packAlias:'TEST',packId:1}]}];
test('configured catalog filename and language reach resolution and execution plan',async()=>{
 const plan=await configuredPlan(config,'all','all',async(key,file)=>{assert.equal(key,'ygo');assert.equal(file,'category_tree_ocg_v2.json');return tree;});
 assert.equal(plan[0].gameSubKey,'ocg');assert.equal(plan[0].pack.packId,1);
});
test('wrong language is rejected; no silent sc fallback',async()=>{
 await assert.rejects(configuredPlan(config,'ygo','all',async()=>[{packList:[{...tree[0].packList[0],game_sub_key:'sc'}]}]),/found 0/);
});
test('unconfirmed filenames and unknown games fail before network',async()=>{
 const bad=structuredClone(config);bad.games[0].catalog_file=null;
 await assert.rejects(configuredPlan(bad,'all','all',()=>assert.fail()),/No confirmed/);
 await assert.rejects(configuredPlan(config,'gcg','all',()=>assert.fail()),/No configured game/);
});
test('enabled games preserve order; disabled and empty games are excluded from all',async()=>{
 const c=structuredClone(config);
 c.games.unshift({...c.games[0],id:'disabled',game_key:'disabled',enabled:false});
 c.games.push({...c.games[0],id:'empty',game_key:'empty',packs:[]});
 const plan=await configuredPlan(c,'all','all',async()=>tree);
 assert.deepEqual(plan.map(item=>item.game),['ygo']);
});
test('migrated configuration preserves packs and confirmed codes',async()=>{
 const c=JSON.parse(await readFile(new URL('../collection-config.json',import.meta.url),'utf8'));
 assert.equal(c.games.length,79);
 // Check the original migrated entries while allowing new packs to be appended.
 assert.deepEqual(c.games.find(g=>g.id==='dgm_sc').packs.slice(0,9).map(p=>typeof p==='string'?p:p.number),['BT-24','LM-07','EX-11','AD-01','BT-25','EX-12','BT-26','EX-13','LM-08']);
 assert.deepEqual(c.games.find(g=>g.id==='gundam_sc').packs.slice(0,8).map(p=>p.packId?{number:p.number,packId:p.packId}:p.number),['GD01','GD02',{number:'GD03',packId:140},'GD04','EB01','GD05','SLB01','GD06']);
 assert.equal(c.games.find(g=>g.game_key==='dgm').game_sub_key,'sc');
 assert.equal(c.games.some(g=>['gdg','gcg','opcg'].includes(g.game_key)),false);
});

test('languages of the same game are independent categories and output keys',async()=>{
 const c=structuredClone(config);
 c.games.push({...c.games[0],id:'ygo_sc',game_sub_key:'sc',catalog_file:'category_tree_ygo_sc_v2.json'});
 const plan=await configuredPlan(c,'all','all',async(key,file)=>[{packList:[{...tree[0].packList[0],game_sub_key:file.includes('ygo_sc')?'sc':'ocg'}]}]);
 assert.deepEqual(plan.map(p=>p.category),['ygo_ocg','ygo_sc']);
 assert.deepEqual(plan.map(p=>p.gameSubKey),['ocg','sc']);
 const single=await configuredPlan(c,'ygo','all',async()=>[{packList:[{...tree[0].packList[0],game_sub_key:'sc'}]}]);
 assert.equal(single[0].category,'ygo_sc');
});
