import { WebSocketServer } from 'ws';
export function createLoopbackServers(port:number, report:(host:string,error:Error)=>void) {
    const all=[new WebSocketServer({host:'127.0.0.1',port}),new WebSocketServer({host:'::1',port})];
    // IPv6 may be unavailable. Report its error instead of hiding it or crashing.
    all[1].on('error',(error:Error)=>report('::1',error));
    all[0].once('close',()=>all[1].close());
    return {primary:all[0],all,clients:()=>all.flatMap(server=>[...server.clients])};
}
