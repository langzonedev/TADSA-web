import {assessmentTemplateTypes, clinicFormName} from './assessment-pack-model.js';
import {assessmentExcelFile} from './assessment-excel.js';
import {freedomWheelsAssessmentFile} from './freedom-wheels-assessment.js';
import {node,request,action,notice,editor,field,downloadBlob} from './project-care.js';

export const usesSampleForms=()=>globalThis.document?.documentElement?.dataset?.sampleForms==='true';

export const assessmentForms = {
 general: {
  title: 'General assessment report', path: 'assessment-templates', extension: '.pdf,.docx,.xlsx',
  fileLabel: 'Blank assessment document (PDF, DOCX or XLSX)', defaultName: 'Assessment report.xlsx',
  providedHelp: 'New general assessments use the supplied Excel workbook and fill in the project details.',
  uploadedHelp: 'New general assessments attach this file exactly as uploaded. Project details are on the separate cover note.'
 },
 clinic: {
  title: 'Freedom Wheels clinic form', path: 'assessment-templates/clinic', extension: '.docx',
  fileLabel: 'Blank Freedom Wheels clinic form (DOCX)', defaultName: clinicFormName,
  providedHelp: 'New Freedom Wheels assessments attach the supplied blank Word form.',
  uploadedHelp: 'New Freedom Wheels assessments attach this blank Word form. The technician receives a separate cover note.'
 }
};

export async function readAssessmentForm(slot, file) {
 const config=assessmentForms[slot];
 if(file){
  const response=await fetch('/api/'+config.path+'/'+file.revision+'/download');
  if(!response.ok)throw Error('The form could not be downloaded. Try again.');
  return {blob:await response.blob(),name:file.name};
 }
 const blank=slot==='clinic'?await freedomWheelsAssessmentFile():await assessmentExcelFile(config.defaultName,{
  client:'',technicians:'',reference:'',title:'',visit:'',work:''
 });
 const bytes=Uint8Array.from(atob(blank.dataBase64),c=>c.charCodeAt(0));
 return {blob:new Blob([bytes],{type:blank.mime}),name:blank.name};
}

function downloadFormButton(slot,file,label,feedback){
 return action(label,async()=>{
  try{
   const current=await readAssessmentForm(slot,file);
   downloadBlob(current.blob,current.name);
   feedback.replaceChildren(notice('Form downloaded.'));
  }
  catch(error){feedback.replaceChildren(notice(error.message,true));}
 });
}

function addCurrentForm(parent,slot,state){
 const config=assessmentForms[slot],current=state.items[0];
 parent.append(node('p',current?current.name+' · revision '+current.revision+' · '+new Date(current.createdAt).toLocaleDateString('en-AU'):config.defaultName+(usesSampleForms()?' · demo sample':' · supplied form')));
 parent.append(node('p',current?config.uploadedHelp:usesSampleForms()?'The public demo uses a synthetic assessment form for practice.':config.providedHelp,'field-help'));
 const feedback=node('div');
 parent.append(downloadFormButton(slot,current,'Download current form',feedback),feedback);
}

export async function renderAssessmentTemplateDownloads(parent,{manage=false,slot='general'}={}){
 const config=assessmentForms[slot];
 const state=await request(config.path);
 if(!manage){
  const panel=node('section',null,'panel workflow-panel');
  panel.append(node('h2',config.title));
  addCurrentForm(panel,slot,state);
  parent.append(panel);
  return;
 }
 const key=slot==='general'?'assessment-template-upload':'assessment-clinic-template-upload';
 const {box}=editor(parent,key,{version:state.version},config.title,(form,d)=>{
  addCurrentForm(form,slot,state);
  const input=field(form,config.fileLabel,{},'file','file');
  input.accept=config.extension;
  input.required=!d.file&&!d.pending;
  input.onchange=()=>{d.file=input.files[0];};
  if(d.file)form.append(node('p','Selected: '+d.file.name));
  form.append(node('p','Upload a blank office form, up to 10 MB. Saved project files keep their original version.','field-help'));
 },config.path,'POST',async d=>{
  if(!d.file)throw Error('Choose a blank assessment document.');
  if(d.file.size>state.maxBytes)throw Error('Template exceeds the 10 MB limit.');
  const ext=d.file.name.split('.').pop().toLowerCase();
  if(!config.extension.split(',').includes('.'+ext))throw Error('Choose a file of the type shown above.');
  const dataBase64=await new Promise((resolve,reject)=>{
   const reader=new FileReader();
   reader.onload=()=>resolve(String(reader.result).split(',')[1]);
   reader.onerror=()=>reject(Error('Unable to read this document.'));
   reader.readAsDataURL(d.file);
  });
  return {requestId:d.requestId,version:d.version,name:d.file.name,mime:assessmentTemplateTypes[ext],dataBase64};
 },{
  saveLabel:state.version?'Save new template revision':'Save assessment template',
  reviewLabel:'Keep selected file and review latest template',
  async reviewConflict(){
   const latest=await request(config.path);
   return {version:latest.version,canKeep:true,message:'Another administrator updated this form. Review the current revision before saving yours.',
    comparison:[['Current revision',latest.items[0]?.name+' · '+latest.version],['Your starting revision',String(state.version)]]};
  }
 });
 if(state.items.length){
  const previous=node('section',null,'template-history'),feedback=node('div');
  previous.append(node('h3','Earlier revisions'));
  for(const file of state.items.slice(1)){
   const row=node('div',null,'file-row');
   row.append(node('span',file.name+' · '+new Date(file.createdAt).toLocaleDateString('en-AU')),
    downloadFormButton(slot,file,'Download revision '+file.revision,feedback));
   previous.append(row);
  }
  const supplied=node('div',null,'file-row');
  supplied.append(node('span',config.defaultName+(usesSampleForms()?' · demo sample':' · originally supplied')),downloadFormButton(slot,null,usesSampleForms()?'Download sample form':'Download supplied form',feedback));
  previous.append(supplied);
  box.append(previous,feedback);
 }
}
