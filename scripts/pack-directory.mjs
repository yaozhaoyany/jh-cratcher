export function packDirectoryName(number,name){
 if(typeof number!=='string'||!number||typeof name!=='string'||!name.trim())throw new Error('Pack number and name are required for output directory');
 const label=`${number} ${name.trim()}`.normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').replace(/\s+/g,' ').replace(/[. ]+$/g,'');
 if(label.length>150)throw new Error('Pack directory name is too long');
 return label;
}
