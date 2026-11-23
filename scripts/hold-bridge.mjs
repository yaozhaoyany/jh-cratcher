// Keep the existing connection alive after collection. No app APIs are called.
export async function holdBridge({connected,stopRequested,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))}){
 while(connected()&&!stopRequested())await wait(500);
}
