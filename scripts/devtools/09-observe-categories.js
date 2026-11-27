// Observe requests already made by the app; never issue business requests.
(() => {
 if(globalThis.__jhCategoryObserver)return globalThis.__jhCategoryObserver.status;
 const events=[],originals=[],status={request:false,cloud:false};
 const fields=['game_key','gameKey','game_sub_key','gameSubKey','language','name','name_cn','name_origin','game_name','gameName','title','key','code','id','categoryId','category_id','categoryName','categoryAlias','packId','pack_id','packName','packAlias','type','page','current_page','last_page','total'];
 function text(value){return typeof value==='string'&&value.length<=150&&!/eyJ[A-Za-z0-9_-]+\./.test(value)?value:undefined;}
 function mappings(value){
  const rows=[],seen=new Set();let budget=3000;
  function walk(node,path,depth){
   if(!node||typeof node!=='object'||depth>8||--budget<0||seen.has(node)||rows.length>=300)return;
   seen.add(node);
   if(!Array.isArray(node)){
    const game=node.game_key??node.gameKey;
    if(game!==undefined||node.categoryId!==undefined||node.category_id!==undefined||node.packId!==undefined||node.pack_id!==undefined||(/game|categor|config/i.test(path)&&(node.key!==undefined||node.code!==undefined)&&(node.name||node.name_cn||node.title))){
     const row={};for(const key of fields){const v=node[key];if(typeof v==='number')row[key]=v;else if(text(v)!==undefined)row[key]=v;}
     rows.push(row);
    }
   }
   for(const key of Object.keys(node)){if(/token|cookie|jwt|auth|user|account|phone|address|header/i.test(key))continue;walk(node[key],path+'/'+key,depth+1);}
  }
  walk(value,'',0);return rows;
 }
 function push(event){events.push({at:new Date().toISOString(),...event});if(events.length>1000)events.shift();}
 function source(url){return String(url||'').split(/[?#]/)[0].replace(/\/\/[^/]*@/,'//[redacted]@').slice(0,300);}
 function capture(kind,path,data){try{
  const query={};
  for(const pair of String(path||'').split('?').slice(1).join('?').split('#')[0].split('&')){
   const index=pair.indexOf('=');if(index<0)continue;
   const key=decodeURIComponent(pair.slice(0,index));
   if(['game_key','game_sub_key','categoryId','category_id','packId','pack_id','page'].includes(key))query[key]=decodeURIComponent(pair.slice(index+1));
  }
  push({kind,path:source(path),mappings:mappings([data,query])});
 }catch{}}
 function wrap(target,key,make){
  try{const original=target?.[key];if(typeof original!=='function')return false;
   const wrapped=make(original);target[key]=wrapped;if(target[key]!==wrapped)return false;
   originals.push(()=>{if(target[key]===wrapped)target[key]=original;});return true;
  }catch{return false;}
 }
 status.request=wrap(wx,'request',original=>function(options){
  const path=options?.url;capture('request',path,options?.data);
  const success=options?.success;
  return original.call(this,{...options,success:function(response){capture('response',path,response?.data);return typeof success==='function'?success.apply(this,arguments):undefined;}});
 });
 status.cloud=wrap(wx.cloud,'callFunction',original=>function(options){
  const name=String(options?.name||'');capture('cloud-request',name,options?.data);
  const success=options?.success;
  const result=original.call(this,{...options,success:typeof success==='function'?function(value){capture('cloud-response',name,value?.result);return success.apply(this,arguments);}:undefined});
  if(result&&typeof result.then==='function')result.then(value=>capture('cloud-response',name,value?.result),()=>{});
  return result;
 });
 // A category list may already be cached by the time the bridge connects.
 try{for(const key of wx.getStorageInfoSync().keys.filter(k=>/game|categor/i.test(k))){let value=wx.getStorageSync(key);if(typeof value==='string'){try{value=JSON.parse(value);}catch{continue;}}capture('cached-categories',key,value);}}catch{}
 try{capture('current-game-state','getApp.globalData',getApp()?.globalData);}catch{}
 globalThis.__jhCategoryObserver={status,drain:()=>events.splice(0),stop:()=>{for(const restore of originals)restore();delete globalThis.__jhCategoryObserver;}};
 push({kind:'observer-installed',status});return status;
})()
