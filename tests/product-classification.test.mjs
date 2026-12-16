import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Script} from 'node:vm';

const collector = new Script(readFileSync(new URL('../scripts/devtools/08-auto-collect.js',import.meta.url),'utf8'));
async function collect(gameKey, rows) {
  const data = rows.map(([number,rarity,name_cn],i)=>({number,rarity,name_cn,card_id:i+1,card_version_id:i+1,min_price:'2.00'}));
  const sandbox = {
    __jhCollectOptions:{gameKey,packId:42}, setTimeout,clearTimeout,
    getApp:()=>({globalData:{jwt:'test'}}),require:()=>({_9s7fcd:()=>({}),getEnv:()=> 'test'}),
    wx:{cloud:{callFunction:async()=>({result:{headers:{pack:{id:42}},data:{current_page:1,last_page:1,total:data.length,data}}})}}
  };
  collector.runInNewContext(sandbox);
  await sandbox.__jhAutoPromise;
  const state=JSON.parse(JSON.stringify(sandbox.__jhAutoRun));
  assert.equal(state.complete,true,state.error);
  assert.equal(state.schema_version,2);
  assert.equal(state.pack.id,42);
  assert.equal('packId' in state,false);
  assert.deepEqual(state.summary,{
    cards:state.cards.length,boxes:state.boxes.length,others:state.others.length,
    needs_review:state.others.filter(c=>c.needs_review).length,
    missing_min_price:0,missing_avg_price:rows.length
  });
  for(const [key,category] of Object.entries({cards:'单卡',boxes:'箱盒包',others:'周边'})){
    assert.ok(state[key].every(c=>c.product_category===category));
  }
  assert.deepEqual(state.card_ids,[...new Set(state.cards.map(c=>c.card_id))]);
  const products=[...state.cards,...state.boxes,...state.others].sort((a,b)=>a.source_index-b.source_index);
  assert.equal(products.length,state.expected_total);
  assert.deepEqual(products.map(c=>c.card_version_id),data.map(c=>c.card_version_id));
  assert.ok(products.every(c=>c.min_price==='2.00' && c.avg_price===null));
  return products.map(c=>[c.product_category,c.product_type,c.needs_review]);
}

test('sealed rarity takes priority and shared numbers retain all versions',async()=>{
  const rows=['原箱','原盒','原包','SR'].map(r=>['BETB-SC001',r,'相同名称']);
  assert.deepEqual(await collect('ygo',rows),[
    ['箱盒包','原箱',false],['箱盒包','原盒',false],['箱盒包','原包',false],['单卡','单卡',false]
  ]);
});
test('simplified Chinese +1 packs use SCS followed by two digits',async()=>{
  assert.deepEqual(await collect('ygo',[['BETB-SCS04','SER','电气海月'],['BETB-SCS04','原包','未拆封']]),
    [['单卡','单卡',false],['箱盒包','原包',false]]);
});
test('accessories, coupons and ambiguous records stay distinguishable',async()=>{
  assert.deepEqual(await collect('gundam',[
    ['GD05-003','-','村雨'],['GD01-001','U','骰子高达'],['ST09-Z01','骰子','特制骰子'],
    ['ST01a-Z01','其他','高达拼装板件 TP-001 高达'],['GD01-003','其他','未知商品'],['GD01-002','-','商品(未開封)']
  ]),[['单卡','单卡',false],['单卡','单卡',false],['周边','骰子',false],
      ['周边','拼装板件',false],['周边','未知',true],['周边','未知',true]]);
  assert.deepEqual(await collect('dgm',[['ST22-Y02','卡套','附赠卡套(一包)'],['BT24-TOKEN','-','石化']]),
    [['周边','卡套',false],['单卡','单卡',false]]);
  assert.deepEqual(await collect('lol',[['RAD-SCZ01','其他','联名抽奖券']]),[['周边','抽奖券',false]]);
  assert.deepEqual(await collect('op',[['EXP(OPC09)','其他','经验兑换卷']]),[['周边','兑换券',false]]);
});
