// Observe requests already made by the app; never issue business requests.
(() => {
 if(globalThis.__jhCategoryObserver)return globalThis.__jhCategoryObserver.status;
 const events=[],originals=[],status={request:false,cloud:false};
 // Capture schema only. No response primitive values are persisted.
 function mappings(value){
  const rows=[],seen=new Set();let budget=1200;
  function walk(node,path,depth){
   if(depth>8||--budget<0||rows.length>=500)return;
   if(node===null){rows.push({path,type:'null'});return;}
   if(typeof node!=='object'){rows.push({path,type:typeof node});return;}
   if(seen.has(node))return;seen.add(node);
   if(Array.isArray(node)){
    rows.push({path,type:'array',length:node.length});
    if(node.length)walk(node[0],path+'[]',depth+1);
    return;
   }
   rows.push({path,type:'object'});
   for(const key of Object.keys(node)){
    if(/token|cookie|jwt|auth|phone|address|mobile|receiver|buyer|nickname|remark|message|header|openid|unionid|password|secret/i.test(key))continue;
    if(!/^[a-zA-Z_][a-zA-Z_0-9]{0,60}$/.test(key))continue;
    walk(node[key],path+'.'+key,depth+1);
   }
  }
  walk(value,'$',0);return rows;
 }
 function push(event){events.push({at:new Date().toISOString(),...event});if(events.length>1000)events.shift();}
 function source(url){return String(url||'').split(/[?#]/)[0].replace(/\/\/[^/]*@/,'//[redacted]@').replace(/\b\d{5,}\b/g,'[id]').slice(0,300);}
 function capture(kind,path,data){try{
  push({kind,path:source(path),mappings:mappings(data)});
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
 globalThis.__jhCategoryObserver={status,drain:()=>events.splice(0),stop:()=>{for(const restore of originals)restore();delete globalThis.__jhCategoryObserver;}};
 push({kind:'observer-installed',status});return status;
})()
