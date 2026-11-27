import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {parseArguments} from '../scripts/collector-lifecycle.mjs';
const code=await readFile(new URL('../scripts/devtools/09-observe-categories.js',import.meta.url),'utf8');
test('observer preserves request behavior and filters credentials from responses and URL queries',async()=>{
 let callback=0,network=0;
 const request=function(options){network++;options.success({data:{data:[{name_cn:'高达',game_key:'gcg',game_sub_key:'sc',token:'SECRET',jwt:'SECRET',user:{name:'PRIVATE'}}]}});return 'request-task';};
 const cloud=async()=>({result:{data:[{game_key:'ygo',name_cn:'游戏王',authorization:'SECRET'}]}});
 const box={wx:{request,cloud:{callFunction:cloud},getStorageInfoSync:()=>({keys:[]})},getApp:()=>({globalData:{jwt:'SECRET'}})};
 vm.createContext(box);vm.runInContext(code,box);
 assert.equal(network,0);
 assert.equal(box.wx.request({url:'https://example.com/config?token=SECRET',header:{Authorization:'SECRET'},success:()=>callback++}),'request-task');
 await box.wx.cloud.callFunction({name:'getGames',data:{token:'SECRET'}});await Promise.resolve();
 const events=box.__jhCategoryObserver.drain(),serialized=JSON.stringify(events);
 assert.equal(callback,1);assert.match(serialized,/gcg/);assert.match(serialized,/ygo/);
 assert.equal(serialized.includes('SECRET'),false);assert.equal(serialized.includes('PRIVATE'),false);
 vm.runInContext(code,box);box.__jhCategoryObserver.stop();assert.equal(box.wx.request,request);assert.equal(box.wx.cloud.callFunction,cloud);
});
test('observer is an explicit mode',()=>assert.equal(parseArguments(['dgm','--observe']).observe,true));

test('subcategory observer records category query and returned pack IDs without credentials',()=>{
 const box={wx:{request:options=>{options.success({data:{data:[{packId:42,packAlias:'BLZD',packName:'炽热支配',type:2,token:'SECRET'}]}});},cloud:{},getStorageInfoSync:()=>({keys:[]})},getApp:()=>({globalData:{}})};
 vm.createContext(box);vm.runInContext(code,box);
 box.wx.request({url:'https://example.com/categories?category_id=5750&token=SECRET'});
 const events=box.__jhCategoryObserver.drain(),text=JSON.stringify(events);
 assert.match(text,/5750/);assert.match(text,/BLZD/);assert.match(text,/"packId":42/);assert.equal(text.includes('SECRET'),false);
});
