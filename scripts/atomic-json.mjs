import {writeFile,rename} from 'node:fs/promises';
const transient=new Set(['EPERM','EACCES','EBUSY']);
// On Windows an indexer/editor may briefly deny replacement of a valid file.
// Never unlink the old result: a failed replace must leave both snapshots intact.
export async function writeJsonAtomic(target,value,{write=writeFile,move=rename,wait=ms=>new Promise(r=>setTimeout(r,ms)),report=console.warn}={}){
 const temporary=target+'.tmp';
 async function retry(action,label){
  for(let attempt=0;;attempt++){
   try{return await action();}catch(error){
    if(!transient.has(error.code)||attempt>=7)throw error;
    if(attempt===0)report(`File temporarily busy; retrying ${label}: ${target}`);
    await wait(Math.min(100*(2**attempt),1000));
   }
  }
 }
 await retry(()=>write(temporary,JSON.stringify(value,null,2),'utf8'),'temporary write');
 try{await retry(()=>move(temporary,target),'atomic replacement');}
 catch(error){throw new Error(`Could not replace ${target}; latest snapshot retained at ${temporary}: ${error.code||error.message}`,{cause:error});}
}
