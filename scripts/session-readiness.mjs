// Require one ready context on the same connection for a stability interval.
export class SessionReadiness {
 constructor(stableMs=2000){this.stableMs=stableMs;this.candidate=undefined;}
 observe(contextId,epoch,connected,now){
  if(contextId===undefined||!connected){this.candidate=undefined;return undefined;}
  if(this.candidate!==contextId||this.epoch!==epoch){this.candidate=contextId;this.epoch=epoch;this.since=now;return undefined;}
  return now-this.since>=this.stableMs?contextId:undefined;
 }
}
