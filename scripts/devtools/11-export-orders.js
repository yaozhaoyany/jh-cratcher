(()=>{
 if(globalThis.__jhOrderRead)return "already installed";
 const original=wx.request, base="https://api.jihuanshe.com/api/market/sellers/orders";
 const state={phase:"waiting-list",complete:false,orders:[],pages:[],started_at:new Date().toISOString()};
 const orderFields=["order_id","order_uuid","order_type","order_name","status","status_text","created_at","total_price","product_price","shipping_price","handling_fee","actual_total_price","product_quantity","return_goods_status","refund_state"];
 const itemFields=["price","quantity","card_name_cn","product_language","card_version_number","card_version_rarity","card_version_image","product_game_key","product_game_sub_key","product_condition"];
 const pick=(o,keys)=>Object.fromEntries(keys.filter(k=>o[k]!==undefined&&["string","number","boolean"].includes(typeof o[k])).map(k=>[k,o[k]]));
 let template;
 const api={state,info:()=>({phase:state.phase,method:template?.method||"GET",params:template?{page:template.data?.page,status:template.data?.status}:null})};
 wx.request=function(o){
  if(o.url?.split("?")[0]===base){template={...o,data:{...o.data}};api.templateReady=true;}
  return original.call(this,o);
 };
 const wrapped=wx.request;
 const pause=()=>new Promise(r=>setTimeout(r,1000));
 function read(url,data,requestTemplate=template){return new Promise((resolve,reject)=>{
  if(!url.startsWith(base))return reject(Error("Unexpected order URL"));
  original.call(wx,{...requestTemplate,url,data,method:"GET",complete:undefined,success:r=>{
   if(r.statusCode!==200)return reject(Error("Order HTTP "+r.statusCode));
   let body=r.data; if(typeof body==="string"){try{body=JSON.parse(body);}catch{return reject(Error("Non-JSON order response; content type "+String(r.header?.["Content-Type"]||r.header?.["content-type"]||"unknown")));}} resolve(body);
  },fail:()=>reject(Error("Order request failed")),timeout:30000});
 });}
 api.run=async()=>{
  if(state.phase==="running"||state.complete)return;
  if(!template)throw Error("No list request template");
  if(String(template.method||"GET").toUpperCase()!=="GET")throw Error("List method is not GET");
  if(template.data.status!=="complete,cancel,waiting_to_confirm,waiting_to_pay,waiting_to_send,waiting_to_receive,waiting_to_refund,waiting_to_return_goods")throw Error("List is not confirmed as all statuses");
  delete state.error;state.phase="running";
  try{
   const seen=new Set();let expected;
   for(let page=1;page<=1000;page++){
    const list=await read(template.url,{...template.data,page});
    if(!Array.isArray(list.data)||list.current_page!==page||!Number.isInteger(list.last_page)||!Number.isInteger(list.total))throw Error("Invalid list response");
    if(expected===undefined)expected=list.total;
    if(expected!==list.total)throw Error("Order total changed during export");
    state.expected_total=expected;state.pages.push({page,count:list.data.length,last_page:list.last_page});
    for(const row of list.data){
     if(!Number.isSafeInteger(row.order_id)||seen.has(row.order_id))throw Error("Missing or duplicate order ID");
     seen.add(row.order_id);await pause();
     const detail=await read(base+"/"+row.order_id,{...globalThis.__jhDetailCapture.options.data},globalThis.__jhDetailCapture.options);
     if(detail.error)throw Error("Detail business error: "+String(detail.error).replace(/[^A-Z_]/g,"")); if(detail.order_id!==row.order_id||!Array.isArray(detail.order_products))throw Error("Detail order mismatch; idType="+typeof detail.order_id+"; itemsType="+typeof detail.order_products+"; fields="+Object.keys(detail).filter(k=>/^[a-z_]+$/.test(k)).slice(0,12).join(","));
     const order={...pick(row,orderFields),...pick(detail,orderFields),items:detail.order_products.map(item=>pick(item,itemFields))};
     state.orders.push(order);
    }
    if(page>=list.last_page){if(state.orders.length!==expected)throw Error("Order count mismatch");state.complete=true;state.phase="complete";break;}
    await pause();
   }
   if(!state.complete)throw Error("Page limit reached");
  }catch(error){state.phase="failed";state.error=error.message;}
  state.finished_at=new Date().toISOString();
 };
 api.stop=()=>{if(wx.request===wrapped)wx.request=original;};
 globalThis.__jhOrderRead=api;return "installed";
})()