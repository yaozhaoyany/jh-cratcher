import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const code=await readFile(new URL('../scripts/devtools/11-export-orders.js',import.meta.url),'utf8');
const base='https://api.jihuanshe.com/api/market/sellers/orders';
const status='complete,cancel,waiting_to_confirm,waiting_to_pay,waiting_to_send,waiting_to_receive,waiting_to_refund,waiting_to_return_goods';
function setup(changed=false){
 const requests=[];
 const ctx={setTimeout:fn=>{fn();},wx:{request(o){
  requests.push(o);
  if(o.url===base){
   const page=o.data.page||1;
   o.success({statusCode:200,data:{current_page:page,last_page:2,total:changed&&page===2?3:2,data:[{order_id:page,order_uuid:'display'+page,status:'cancel'}]}});
  }else{
   const id=Number(o.url.split('/').pop());
   if(o.data.token!=='detail-session')return o.success({statusCode:200,data:{error:'AUTH'}});
   o.success({statusCode:200,data:JSON.stringify({order_id:id,order_uuid:'display'+id,product_quantity:1,product_price:'5.00',shipping_price:'1.00',total_price:6,buyer_username:'PRIVATE_BUYER',address:'PRIVATE_ADDRESS',order_products:[{price:'5.00',quantity:1,card_name_cn:'Test card',card_version_number:'X-1',card_version_rarity:'C',phone:'PRIVATE_PHONE'}]})});
  }
 }},__jhDetailCapture:{options:{method:'GET',data:{token:'detail-session'}}}};
 vm.runInNewContext(code,ctx);
 ctx.wx.request({url:base,method:'GET',data:{page:1,status},success:()=>{}});
 return {ctx,requests};
}
test('exports all pages and details, parses JSON text, excludes private fields',async()=>{
 const {ctx,requests}=setup();
 await ctx.__jhOrderRead.run();
 const s=ctx.__jhOrderRead.state;
 assert.equal(s.complete,true);assert.equal(s.orders.length,2);
 assert.equal(s.pages.length,2);assert.equal(s.orders[1].order_id,2);
 const output=JSON.stringify(s);
 for(const secret of ['PRIVATE_BUYER','PRIVATE_ADDRESS','PRIVATE_PHONE','detail-session'])assert(!output.includes(secret));
 assert(requests.every(r=>r.method==='GET'));
});
test('stops incomplete export when total changes',async()=>{
 const {ctx}=setup(true);await ctx.__jhOrderRead.run();
 assert.equal(ctx.__jhOrderRead.state.complete,false);
 assert.match(ctx.__jhOrderRead.state.error,/total changed/);
});
