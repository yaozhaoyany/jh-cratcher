import test from 'node:test';
import assert from 'node:assert/strict';
import {SessionReadiness} from '../scripts/session-readiness.mjs';
test('no session token means no ready context, regardless of elapsed time',()=>{
 const s=new SessionReadiness();assert.equal(s.observe(undefined,1,true,0),undefined);assert.equal(s.observe(undefined,1,true,10000),undefined);
});
test('wait for session stabilization before collecting',()=>{
 const s=new SessionReadiness();assert.equal(s.observe(3,1,true,0),undefined);assert.equal(s.observe(3,1,true,1999),undefined);assert.equal(s.observe(3,1,true,2000),3);
});
test('reconnection with recycled context ID restarts stabilization',()=>{
 const s=new SessionReadiness();s.observe(3,1,true,0);assert.equal(s.observe(3,1,true,2000),3);assert.equal(s.observe(3,2,true,3000),undefined);assert.equal(s.observe(3,2,true,5000),3);
});
test('lost session cancels readiness',()=>{
 const s=new SessionReadiness();s.observe(3,1,true,0);s.observe(undefined,1,false,2000);assert.equal(s.observe(3,1,true,3000),undefined);
});
