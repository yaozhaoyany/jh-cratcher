import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseArguments,acquireLock} from '../scripts/collector-lifecycle.mjs';

test('default collection exits; keeping the bridge requires an explicit flag',()=>{
 assert.deepEqual(parseArguments(['dgm','BT-24']),{game:'dgm',number:'BT-24',keepAlive:false});
 assert.equal(parseArguments(['dgm','BT-24','--keep-alive']).keepAlive,true);
 assert.throws(()=>parseArguments(['dgm','BT-24','--unknown']));
});

async function fixture(t){
 const dir=await mkdtemp(join(tmpdir(),'jh-lock-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));return join(dir,'collector.lock');
}
test('release removes the lock and permits the next collection',async t=>{
 const path=await fixture(t),first=await acquireLock(path);
 assert.equal(await readFile(path,'utf8'),String(process.pid));
 await first.release();
 const second=await acquireLock(path);await second.release();
 await assert.rejects(access(path),{code:'ENOENT'});
});
test('live owner is preserved; a second collector cannot attach',async t=>{
 const path=await fixture(t),owner=await acquireLock(path);
 await assert.rejects(acquireLock(path),/still owns the bridge/);
 assert.equal(await readFile(path,'utf8'),String(process.pid));await owner.release();
});
test('confirmed dead PID is reclaimed',async t=>{
 const path=await fixture(t);await writeFile(path,'123456');
 const lock=await acquireLock(path,{probe:()=>{throw Object.assign(new Error('absent'),{code:'ESRCH'});}});
 assert.equal(await readFile(path,'utf8'),String(process.pid));await lock.release();
});
test('permission errors do not reclaim another owner',async t=>{
 const path=await fixture(t);await writeFile(path,'123456');
 await assert.rejects(acquireLock(path,{probe:()=>{throw Object.assign(new Error('denied'),{code:'EPERM'});}}),/still owns/);
 assert.equal(await readFile(path,'utf8'),'123456');
});
