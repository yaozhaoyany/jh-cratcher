import {open,readFile,unlink} from 'node:fs/promises';

export function parseArguments(args){
 const [game,...rest]=args;
 const number=rest[0]&&!rest[0].startsWith('--')?rest.shift():'all';
 const flags=rest;
 if(!game||!number||!/^[a-z0-9_]+$/.test(game)||!/^[a-zA-Z0-9_()-]+$/.test(number)||flags.length>1||flags.some(flag=>!['--keep-alive','--observe','--observe-orders'].includes(flag)))
  throw new Error('Usage: node scripts/collect-auto.mjs dgm [BT-27|all] [--keep-alive]');
 return {game,number,keepAlive:flags.includes('--keep-alive'),...((flags.includes('--observe')||flags.includes('--observe-orders'))?{observe:true,observeOrders:flags.includes('--observe-orders')}:{})};
}

// Only reclaim a lock when the recorded PID is confirmed absent. Permission
// failures and malformed locks must not allow a second injected bridge.
export async function acquireLock(path,{probe=pid=>process.kill(pid,0)}={}){
 for(let attempt=0;attempt<3;attempt++){
  let handle;
  try{handle=await open(path,'wx');}
  catch(error){
   if(error.code!=='EEXIST')throw error;
   let previous;
   try{previous=await readFile(path,'utf8');}catch(readError){if(readError.code==='ENOENT')continue;throw readError;}
   const pid=Number(previous.trim());
   if(!/^\d+$/.test(previous.trim())||!Number.isSafeInteger(pid)||pid<=0)
    throw new Error('Collector lock has no valid PID. Check runs/collect-auto.lock before retrying.');
   let absent=false;
   try{await probe(pid);}catch(probeError){if(probeError.code==='ESRCH')absent=true;else if(probeError.code!=='EPERM')throw probeError;}
   if(!absent)throw new Error(`Collector PID ${pid} still owns the bridge. Stop it with Ctrl+C in its original terminal, then retry. New runs exit automatically after collection.`);
   // A new owner may have replaced the file while we checked the process.
   try{if(await readFile(path,'utf8')===previous)await unlink(path);}catch(cleanError){if(cleanError.code!=='ENOENT')throw cleanError;}
   continue;
  }
  try{await handle.writeFile(String(process.pid));}catch(error){await handle.close();await unlink(path);throw error;}
  return {async release(){await handle.close();if(await readFile(path,'utf8')===String(process.pid))await unlink(path);}};
 }
 throw new Error('Collector lock changed repeatedly; retry after checking the other collector.');
}
