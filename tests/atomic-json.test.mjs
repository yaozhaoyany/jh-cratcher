import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rename,rm,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {writeJsonAtomic} from '../scripts/atomic-json.mjs';
async function setup(t){const folder=await mkdtemp(join(tmpdir(),'jh-atomic-'));t.after(()=>rm(folder,{recursive:true,force:true}));const path=join(folder,'result.json');await writeFile(path,JSON.stringify({old:true}));return path;}
test('transient rename failure retries the same snapshot and eventually replaces it',async t=>{
 const path=await setup(t);let attempts=0,waits=0;
 await writeJsonAtomic(path,{complete:true},{report:()=>{},wait:async()=>{waits++;},move:async(a,b)=>{if(++attempts<3)throw Object.assign(new Error('locked'),{code:'EPERM'});await rename(a,b);}});
 assert.equal(attempts,3);assert.equal(waits,2);assert.equal(JSON.parse(await readFile(path,'utf8')).complete,true);await assert.rejects(access(path+'.tmp'),{code:'ENOENT'});
});
test('persistent lock preserves original and complete temporary snapshot, with bounded retries',async t=>{
 const path=await setup(t);let attempts=0;
 await assert.rejects(writeJsonAtomic(path,{complete:true},{report:()=>{},wait:async()=>{},move:async()=>{attempts++;throw Object.assign(new Error('locked'),{code:'EACCES'});}}),/snapshot retained/);
 assert.equal(attempts,8);assert.equal(JSON.parse(await readFile(path,'utf8')).old,true);assert.equal(JSON.parse(await readFile(path+'.tmp','utf8')).complete,true);
});
test('non-transient failures are not retried',async t=>{
 const path=await setup(t);let attempts=0;
 await assert.rejects(writeJsonAtomic(path,{}, {write:async()=>{attempts++;throw Object.assign(new Error('disk full'),{code:'ENOSPC'});},wait:async()=>assert.fail()}),/disk full/);
 assert.equal(attempts,1);assert.equal(JSON.parse(await readFile(path,'utf8')).old,true);
});
