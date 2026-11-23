import test from 'node:test';
import assert from 'node:assert/strict';
import {holdBridge} from '../scripts/hold-bridge.mjs';
test('successful collection does not automatically disconnect the bridge',async()=>{
 let connected=true,stopped=false,ticks=0;
 await holdBridge({connected:()=>connected,stopRequested:()=>stopped,wait:async()=>{assert.equal(connected,true);if(++ticks===3)stopped=true;}});
 assert.equal(ticks,3);assert.equal(connected,true);
});
test('already closed connection returns without waiting',async()=>{
 await holdBridge({connected:()=>false,stopRequested:()=>false,wait:async()=>assert.fail('must not wait')});
});
