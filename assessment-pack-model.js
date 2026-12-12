import {spreadsheetMime} from './spreadsheet-file.js';

export const assessmentDocx='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const assessmentXlsx=spreadsheetMime;
export const assessmentTemplateTypes=Object.freeze({pdf:'application/pdf',docx:assessmentDocx,xlsx:assessmentXlsx});
export const clinicFormName='FW Assessment Form.docx';

export function savedAssessmentReport(pack,file){
 if(pack.reportTemplateSlot==='clinic')return {kind:'clinic',label:'Freedom Wheels clinic form (blank)'};
 if(pack.reportTemplateRevision>0)return {kind:'uploaded',label:'office report form'};
 const name=file.name.toLowerCase();
 if(name===clinicFormName.toLowerCase())return {kind:'clinic',label:'Freedom Wheels clinic form (blank)'};
 if(name.endsWith('-fw-clinic-assessment.docx'))return {kind:'earlier-clinic',label:'prefilled Freedom Wheels clinic form'};
 if(name.endsWith('-freedom-wheels-assessment.docx'))return {kind:'earlier-clinic',label:'earlier Freedom Wheels worksheet'};
 if(name.endsWith('.xlsx'))return {kind:'excel',label:'Excel assessment report'};
 return {kind:'general',label:'assessment report form'};
}
const hasFields=(value,fields)=>value&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).length===fields.length&&fields.every(key=>Object.hasOwn(value,key));
const generatedFile=(value,...types)=>hasFields(value,['name','mime','dataBase64'])&&types.includes(value.mime);

export function validateAssessmentPack(input){
 const fail=message=>{throw Object.assign(Error(message),{status:422});};
 const slot=input?.reportTemplateSlot;
 const templateVersion=input?.reportTemplateVersion;
 if(!hasFields(input,['requestId','version','instructions','reportTemplateRevision','requestFile','reportFile',...(slot===undefined?[]:['reportTemplateSlot']),...(templateVersion===undefined?[]:['reportTemplateVersion'])])||
    (slot!==undefined&&!['general','clinic'].includes(slot))||
    (templateVersion!==undefined&&(!slot||input.reportTemplateRevision!==0||!Number.isSafeInteger(templateVersion)||templateVersion<1))||
    !Number.isSafeInteger(input.version)||input.version<1||!Number.isSafeInteger(input.reportTemplateRevision)||input.reportTemplateRevision<0)
  fail('Supply the current project and assessment report template versions.');
 if(typeof input.instructions!=='string'||!input.instructions.trim()||input.instructions.length>2000)
  fail('Enter assessment instructions of up to 2,000 characters.');
 if(!generatedFile(input.requestFile,assessmentDocx))fail('Save the assessment request as a Word document.');
 if(input.reportTemplateRevision===0){
  const types=slot==='clinic'?[assessmentDocx]:slot==='general'?[assessmentXlsx]:[assessmentXlsx,assessmentDocx];
  if(!generatedFile(input.reportFile,...types))fail('Include the editable assessment report form for the selected programme.');
 }
 if(input.reportTemplateRevision>0&&input.reportFile!==null)fail('Use the saved office report template for the selected revision.');
}
