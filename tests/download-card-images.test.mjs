import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {imageName,downloadCardImages} from '../scripts/download-card-images.mjs';
const card=(id=1)=>({name:'小熊兽',number:'BT25-103(★★)',rarity:'U(特典)',card_version_id:id,image_url:'https://example.com/'+id});
async function folder(t){const dir=await mkdtemp(join(tmpdir(),'jh-images-'));t.after(()=>rm(dir,{recursive:true,force:true}));return dir;}
const request=async()=>new Response(new Uint8Array([255,216,255]),{headers:{'content-type':'image/jpeg'}});
test('Chinese name and rarity survive; Windows path characters are sanitized',()=>{
 assert.equal(imageName(card()),'BT25-103(★★) U(特典)');assert.equal(/[\\/:*?"<>|]/.test(imageName({...card(),number:'a/b:c'})),false);
});
test('download stores named file and repeat run uses URL-matching cache',async t=>{
 const dir=await folder(t),cards=[card()];
 assert.equal((await downloadCardImages(cards,dir,{request})).downloaded,1);
 assert.equal(cards[0].image_file,'images/BT25-103(★★) U(特典).jpg');
 assert.equal((await readFile(join(dir,cards[0].image_file))).length,3);
 assert.equal((await downloadCardImages([card()],dir,{request:async()=>assert.fail('cached')})).cached,1);
});
test('same name versions do not overwrite each other and failures do not discard successes',async t=>{
 const dir=await folder(t),cards=[card(1),card(2),card(3)];
 const summary=await downloadCardImages(cards,dir,{report:()=>{},request:async url=>url.endsWith('3')?new Response('no',{status:404}):request()});
 assert.equal(summary.downloaded,2);assert.equal(summary.failed,1);
 assert.notEqual(cards[0].image_file,cards[1].image_file);assert.equal(cards[2].image_file,null);
 assert.match(JSON.parse(await readFile(join(dir,'images/index.json'),'utf8'))['3'].error,/404/);
});

test('cached images migrate to the current number and rarity without downloading again',async t=>{
 const dir=await folder(t),first={...card(),number:'OLD'};
 await downloadCardImages([first],dir,{request});
 const updated={...card(),rarity:'SEC(异画)'};
 assert.equal((await downloadCardImages([updated],dir,{request:async()=>assert.fail('should reuse bytes')})).cached,1);
 assert.equal(updated.image_file,'images/BT25-103(★★) SEC(异画).jpg');
 assert.equal((await readFile(join(dir,updated.image_file))).length,3);
});
