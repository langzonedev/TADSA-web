import {storedZip} from './finance-pack.js';
import {assessmentXlsx} from './assessment-pack-model.js';

const decoder=new TextDecoder();
const templateError='The built-in Excel assessment form could not be read. Reload the project and try again.';

// Only the application's own uncompressed workbook is read here. Uploaded
// office templates are kept as supplied and never used for substitution.
function templateParts(bytes){
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),parts=[];
 let offset=0;
 while(offset+30<=bytes.length&&view.getUint32(offset,true)===0x04034b50){
  const flags=view.getUint16(offset+6,true),method=view.getUint16(offset+8,true);
  const size=view.getUint32(offset+18,true),nameLength=view.getUint16(offset+26,true);
  const nameStart=offset+30,dataStart=nameStart+nameLength+view.getUint16(offset+28,true);
  if(method!==0||(flags&9)||dataStart+size>bytes.length)throw Error(templateError);
  parts.push({name:decoder.decode(bytes.subarray(nameStart,nameStart+nameLength)),data:bytes.subarray(dataStart,dataStart+size)});
  offset=dataStart+size;
 }
 if(offset+4>bytes.length||view.getUint32(offset,true)!==0x02014b50)throw Error(templateError);
 return parts;
}

function cellText(value){
 return String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'')
  .replace(/_x([\da-f]{4})_/gi,'_x005F_x$1_').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

// Excel does not automatically size merged cells when a workbook is opened.
function linesAtWidth(text,width){
 return String(text).split(/\r?\n/).reduce((lines,part)=>lines+Math.max(1,Math.ceil(part.length/width)),0);
}

export async function assessmentExcelFile(name,details){
 const response=await fetch(new URL('./assets/assessment-report.xlsx',import.meta.url));
 if(!response.ok)throw Error(templateError);
 const parts=templateParts(new Uint8Array(await response.arrayBuffer()));
 const sheet=parts.find(part=>part.name==='xl/worksheets/sheet1.xml');
 if(!sheet)throw Error(templateError);
 const values={CLIENT:details.client,TECHNICIAN:details.technicians,REFERENCE:details.reference,
  TITLE:details.title,ADDRESS:details.visit,WORK:details.work};
 const lines={3:Math.max(linesAtWidth(values.TECHNICIAN,28),linesAtWidth(values.REFERENCE,9)),
  5:linesAtWidth(values.CLIENT,53),8:linesAtWidth('Project: '+values.TITLE,67),
  9:linesAtWidth('Visit: '+values.ADDRESS,67),10:linesAtWidth('Work requested: '+values.WORK,67)};
 const used=new Set();
 sheet.data=decoder.decode(sheet.data)
  .replace(/<row\b[^>]*>/g,tag=>{
   const row=tag.match(/\br="(\d+)"/)?.[1];
   if(!Object.hasOwn(lines,row))return tag;
   return tag.replace(/\bht="[\d.]+"/,'ht="'+Math.min(409,18*lines[row])+'"');
  })
  .replace(/\{\{([A-Z]+)\}\}/g,(_,key)=>{
   if(!Object.hasOwn(values,key))throw Error(templateError);
   used.add(key);
   return cellText(values[key]);
  });
 if(used.size!==Object.keys(values).length)throw Error(templateError);
 const output=new Uint8Array(await storedZip(parts).arrayBuffer());
 let binary='';for(const byte of output)binary+=String.fromCharCode(byte);
 return {name,mime:assessmentXlsx,dataBase64:btoa(binary)};
}
