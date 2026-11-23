import {mkdir,readFile,writeFile,rename,stat} from 'node:fs/promises';
import {join,extname} from 'node:path';

export function imageName(card){
 let name=`${card.number||card.card_version_id||'未知编号'} ${card.rarity||'未知稀有度'}`.normalize('NFC')
  .replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').replace(/[. ]+$/g,'').slice(0,140);
 if(/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(name))name='_'+name;
 return name||String(card.card_version_id);
}
export async function downloadCardImages(cards,directory,{request=fetch,report=console.log,stopped=()=>false}={}){
 const folder=join(directory,'images');await mkdir(folder,{recursive:true});
 const manifestPath=join(folder,'index.json');
 let previous={};
 try{previous=JSON.parse(await readFile(manifestPath,'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
 const items={...previous},used=new Map(Object.entries(previous).filter(([,v])=>v.file).map(([id,v])=>[v.file.toLowerCase(),id]));
 const counts=new Map();for(const card of cards){const key=imageName(card).toLowerCase();counts.set(key,(counts.get(key)||0)+1);}
 function filename(card,id,extension){
  const base=imageName(card);let file=base+extension;
  if(counts.get(base.toLowerCase())>1||(used.has(file.toLowerCase())&&used.get(file.toLowerCase())!==id))file=base+'_'+id+extension;
  file=file.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_');used.set(file.toLowerCase(),id);return file;
 }
 const summary={downloaded:0,cached:0,failed:0,missing:0};let cursor=0;
 async function worker(){
  while(cursor<cards.length){
   if(stopped())throw new Error('Image download interrupted');
   const card=cards[cursor++],id=String(card.card_version_id),url=card.image_url;
   if(!url){summary.missing++;card.image_file=null;continue;}
   try{
    const parsed=new URL(url);if(!['https:','http:'].includes(parsed.protocol))throw new Error('Unsupported image URL');
    const old=previous[id];
    if(old?.url===url&&old.file&&!/[\\/]/.test(old.file)&&!old.file.startsWith('.')&&(await stat(join(folder,old.file)).catch(()=>null))?.size>0){
     const file=filename(card,id,extname(old.file));
     if(file!==old.file)await rename(join(folder,old.file),join(folder,file));
     items[id]={url,file};card.image_file='images/'+file;summary.cached++;continue;
    }
    const response=await request(url,{signal:AbortSignal.timeout(20000)});
    if(!response.ok)throw new Error('HTTP '+response.status);
    const type=(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
    const ext={'image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp','image/gif':'.gif','image/avif':'.avif'}[type];
    if(!ext)throw new Error('Unsupported image content type: '+type);
    if(Number(response.headers.get('content-length'))>20*1024*1024)throw new Error('Image exceeds 20 MB');
    const bytes=Buffer.from(await response.arrayBuffer());if(!bytes.length||bytes.length>20*1024*1024)throw new Error('Invalid image size');
    const file=filename(card,id,ext);
    await writeFile(join(folder,file+'.tmp'),bytes);await rename(join(folder,file+'.tmp'),join(folder,file));
    items[id]={url,file};card.image_file='images/'+file;summary.downloaded++;
   }catch(error){summary.failed++;card.image_file=null;items[id]={url,error:error.message};report(`Image ${id} failed: ${error.message}`);}
  }
 }
 await Promise.all([worker(),worker(),worker()]);
 await writeFile(manifestPath+'.tmp',JSON.stringify(items,null,2));await rename(manifestPath+'.tmp',manifestPath);
 return summary;
}
