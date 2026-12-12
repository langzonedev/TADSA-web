import {availabilityBatchError} from './availability-batch.js';
import {validParticipantNumber} from './profile-details-model.js';
import './device-project-contacts.mjs';
import './device-assessment-templates.mjs';
import {deviceTechnicianLocation} from './device-model.mjs';
import {clientMatchLocation,validServiceAreas,canSaveServiceAreas,sameServiceAreas,areaConflictMessage} from './technician-location-model.js';
import {preserveGeocode} from './location-geocode.js';
import {lifecycleGate} from './device-lifecycle.mjs';
import './device-credentials.mjs';
import './device-profile-details.mjs';
import './device-project-details.mjs';
import './device-invoice-references.mjs';
import './device-iteration.mjs';
import './device-reports.mjs';
import {addDeviceProjectFile,installModelExtensions,fail} from './device-model.mjs';
export const serviceAreas=[{id:'western',label:'Western suburbs'},{id:'southern',label:'Southern suburbs'},{id:'northern',label:'Northern suburbs'},{id:'eastern',label:'Eastern suburbs'},{id:'adelaide-hills',label:'Adelaide Hills'},{id:'metro',label:'Metropolitan Adelaide'},{id:'regional',label:'Regional South Australia'}];
const planDefaults={location:'',serviceArea:'',ndisApplicable:false,ndisApproved:false,ndisApprovedBy:'',ndisApprovedOn:''};
const validDate=x=>{if(typeof x!=='string'||x.startsWith('0000-')||!/^\d{4}-\d{2}-\d{2}$/.test(x)||!Number.isFinite(Date.parse(x))||new Date(x).toISOString().slice(0,10)!==x)fail('Enter a valid date.');return x;};
export function workPlan(d,p,ops){const clientId=p.clientId,n=d.clientNdis[clientId]??{version:0,number:''},stored=d.workPlans[p.id]??{},value={...planDefaults,...stored},payments=stored.payments??[],reasons=[];const o=ops(p.id);if(d.lifecycles?.[p.id])reasons.push(...lifecycleGate(d.lifecycles[p.id],{programme:d.projectAdminDetails?.[p.id]?.programme??''}).reasons);else if(p.kind!=='Assessment'){if(!o.invoices.length||o.invoices.some(i=>payments.filter(x=>x.invoiceId===i.id).reduce((s,x)=>s+x.amountCents,0)<i.snapshot.totalCents))reasons.push('Record payment for all invoices before technical work.');}if(o.onHold||o.clientStopped)reasons.push('Project is on hold.');return {projectId:p.id,version:p.version,clientNdisVersion:n.version,location:value.location||clientMatchLocation(d.clients.find(c=>c.id===clientId)?.details).address,serviceArea:value.serviceArea,ndisApplicable:value.ndisApplicable,ndisNumber:n.number,ndisApproved:value.ndisApproved&&value.approvedNumber===n.number,ndisApprovedBy:value.ndisApprovedBy,ndisApprovedByName:d.people.find(p=>p.id===value.ndisApprovedBy)?.name??value.ndisApprovedBy,ndisApprovalLegacy:!!value.ndisApprovedBy&&!d.people.some(p=>p.id===value.ndisApprovedBy),ndisApprovedOn:value.ndisApprovedOn,labourRateCents:p.labourRateCents??5000,actualLabourCents:!d.lifecycles?.[p.id]&&p.kind==='Assessment'?0:Math.round(o.actualMinutes*(p.labourRateCents??5000)/60),workEstimateRecorded:o.workEstimateRecorded,remainingLabourCents:!d.lifecycles?.[p.id]&&p.kind==='Assessment'?0:Math.round(o.remainingMinutes*(p.labourRateCents??5000)/60),estimatedTotalLabourCents:!d.lifecycles?.[p.id]&&p.kind==='Assessment'?0:Math.round((o.actualMinutes+o.remainingMinutes)*(p.labourRateCents??5000)/60),assessmentFree:!d.lifecycles?.[p.id]&&p.kind==='Assessment',lifecycleManaged:!!d.lifecycles?.[p.id],workGate:{allowed:!reasons.length,reasons},payments};}
function replaceEntry(calendar,input,version,str){
 const startDate=validDate(input.startDate),endDate=validDate(input.endDate);if(endDate<startDate)fail('End date must be on or after start date.');if(!['available','limited','unavailable','unknown'].includes(input.status))fail('Choose an availability status.');
 const entry=input.id?calendar.entries.find(x=>x.id===input.id)??fail('Calendar entry not found.',404):null;if(entry)version(entry,input.version);else if(input.version!==0)fail('New entries use version zero.');
 const value={id:entry?.id??crypto.randomUUID(),version:(entry?.version??0)+1,startDate,endDate,status:input.status,note:str(input.note,500)};
 const shift=(date,n)=>{const d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
 calendar.entries=calendar.entries.flatMap(old=>{
  if(old.id===entry?.id)return [];
  if(old.startDate>endDate||old.endDate<startDate)return [old];
  const fragments=[];
  if(old.startDate<startDate)fragments.push({...old,version:old.version+1,endDate:shift(startDate,-1)});
  if(old.endDate>endDate)fragments.push({...old,id:fragments.length?crypto.randomUUID():old.id,version:fragments.length?1:old.version+1,startDate:shift(endDate,1)});
  return fragments;
 });
 if(input.status!=='unknown')calendar.entries.push(value);
 calendar.entries.sort((a,b)=>a.startDate.localeCompare(b.startDate));
}
installModelExtensions(ctx=>{const {d,parts,method,input,find,version,bump,project,ops,event,str,integer}=ctx,[kind,id,sub,subid,action]=parts;
 if(ctx.phase==='guard'){
  if(kind==='projects'&&sub==='operations'&&method==='PUT'){
   const p=find('projects',id),before=ops(id),plan=workPlan(d,p,ops);
   if((input.workApproved&&(!d.lifecycles?.[id]||!before.workApproved)&&!(input.clientStopped&&!before.clientStopped))||input.actualMinutes>before.actualMinutes){
    if(!d.lifecycles?.[id]&&p.kind!=='Assessment'&&input.actualMinutes>before.actualMinutes&&(!input.assessmentComplete||!input.workApproved))fail('Complete assessment and record work approval before adding paid-work time.');
    const reasons=plan.workGate.reasons.filter(x=>x!=='Project is on hold.');if(input.onHold||input.clientStopped)reasons.push('Project is on hold.');if(reasons.length)fail(reasons.join(' '));
   }
  }
  if(kind==='projects'&&sub==='invoices'&&!subid&&method==='POST'&&!d.lifecycles?.[id]&&find('projects',id).kind==='Assessment')fail('Assessment is free and cannot be invoiced.');
  return;
 }
 if(kind==='settings'&&!id){
  if(method==='GET')return structuredClone(d.applicationSettings);
  if(method==='PUT'){
   if(!input||Object.keys(input).length!==3||Object.keys(input).some(k=>!['requestId','version','labourRateCents'].includes(k))||typeof input.requestId!=='string')fail('Supply exactly the required settings fields.');
   const value=d.applicationSettings;version(value,input.version);const rate=integer(input.labourRateCents,10000000,1);
   if(rate!==value.labourRateCents){const prior=value.labourRateCents;value.labourRateCents=rate;value.version++;const audit=event('settings','application','Hourly labour rate changed',{fromRateCents:prior,toRateCents:rate});value.audit.unshift({id:audit.id,at:audit.at,actor:audit.actor,fromRateCents:prior,toRateCents:rate});value.audit=value.audit.slice(0,100);}
   return structuredClone(value);
  }
 }
 if(kind==='device-records'&&method==='DELETE'){
  if(!['projects','people'].includes(id)||!sub)fail('Choose a device record.');
  const record=find(id,sub);
  if(id==='projects'){d.projects=d.projects.filter(x=>x.id!==sub);d.relationships=d.relationships.filter(x=>x.projectId!==sub);d.audit=d.audit.filter(x=>x.projectId!==sub);d.statusEvents=d.statusEvents.filter(e=>e.id!==sub);delete d.operations[sub];delete d.workPlans[sub];delete d.attachments[sub];delete d.lifecycles[sub];if(d.financeStatuses)delete d.financeStatuses[sub];if(d.projectAdminDetails)delete d.projectAdminDetails[sub];if(d.projectFeedback)delete d.projectFeedback[sub];if(d.invoiceReferences)for(const [key,value]of Object.entries(d.invoiceReferences))if(value.projectId===sub)delete d.invoiceReferences[key];}
  else{const client=d.clients.find(c=>c.personId===sub);if(Object.values(d.lifecycles??{}).some(state=>state.history?.some(e=>['memberNoCosts','costReturn'].includes(e.action)&&e.data.technicianId===sub)))fail('This person is retained in signed project cost records.');if(Object.values(d.lifecycles??{}).some(state=>state?.history?.some(e=>e.action==='assessmentRequestSent'&&e.data.technicianId===sub)))fail('This person is retained as a recipient of a project assessment request.');if(d.relationships.some(x=>x.id===sub)||d.contacts.some(x=>x.personId===sub&&x.active!==false)||(client&&d.projects.some(p=>p.clientId===client.id))||Object.values(d.operations).some(o=>(o.fundingContributors??[]).some(x=>x.type==='person'&&x.id===sub)||(o.invoices??[]).some(i=>i.snapshot.payerId===sub)))fail('This person is linked. Remove or reassign the linked records first.');d.people=d.people.filter(x=>x.id!==sub);if(client){d.clients=d.clients.filter(c=>c.id!==client.id);d.primaryRecords=d.primaryRecords.filter(r=>r.clientId!==client.id);d.contacts=d.contacts.filter(c=>c.clientId!==client.id);}d.contacts=d.contacts.filter(x=>x.personId!==sub);delete d.calendars[sub];delete d.credentials[sub];if(d.profileDetails)delete d.profileDetails[sub];}
  return {deleted:true,id:sub};
 }
 if(kind==='availability-options')return {serviceAreas};
 if(kind==='availability'){
  const getCalendar=personId=>{
   const person=find('people',personId);
   if(!person.roles.includes('Technician'))fail('Select a technician.');
   const value={baseAddress:'',suburb:'',postcode:'',geocode:null,...(d.calendars[personId]??{personId,version:0,serviceAreas:[],entries:[]})};
   value.geocode=preserveGeocode(undefined,value.geocode,[value.baseAddress,value.suburb,value.postcode]);
   return value;
  };
  if(id==='batch'){
   if(method!=='POST'||parts.length!==2)fail('Availability action not found.',404);
   const error=availabilityBatchError(input);
   if(error)fail(error);
   const calendars=new Map();
   for(const change of input.changes){
    if(!calendars.has(change.personId)){
     const calendar=getCalendar(change.personId);
     if(calendar.version!==change.calendarVersion)fail('This calendar changed. Compare the latest availability before saving.',409,{code:'VERSION_CONFLICT'});
     calendars.set(change.personId,calendar);
    }
    replaceEntry(calendars.get(change.personId),{...change,id:null,version:0},version,str);
   }
   const result=[];
   for(const [personId,calendar] of calendars){
    calendar.version++;
    d.calendars[personId]=calendar;
    result.push({...calendar,...deviceTechnicianLocation(d,personId,calendar)});
   }
   for(const {personId,startDate,endDate,status,note} of input.changes){
    event('people',personId,'Availability dates updated',{startDate,endDate,status,note:note.trim()});
   }
   return {calendars:result};
  }
  const calendar=getCalendar(id);
  if(method==='GET')return {...calendar,...deviceTechnicianLocation(d,id,calendar)};
  if(sub==='areas'&&method==='PUT'){
   if(!Number.isSafeInteger(input.version)||input.version<0)fail('Supply the current version.');
   if(!validServiceAreas(input.serviceAreas)||(Object.hasOwn(input,'previousServiceAreas')&&!validServiceAreas(input.previousServiceAreas)))fail('Choose distinct service areas.');
   if(!canSaveServiceAreas(calendar,input))fail(areaConflictMessage,409,{code:'VERSION_CONFLICT'});
   if(input.serviceAreas.some(id=>!serviceAreas.some(a=>a.id===id)))fail('Choose areas from the catalogue.');
   if(sameServiceAreas(calendar.serviceAreas,input.serviceAreas))return {...calendar,...deviceTechnicianLocation(d,id,calendar)};
   calendar.serviceAreas=[...input.serviceAreas].sort();calendar.version++;
  }
  else if(sub==='entries'&&method==='POST'){
   if('calendarVersion' in input){if(!Number.isSafeInteger(input.calendarVersion)||input.calendarVersion<0)fail('Supply the current calendar version.');if(input.calendarVersion!==calendar.version)fail('This calendar changed. Reload and compare before saving.',409,{code:'VERSION_CONFLICT'});}
   if(action==='remove'){const entry=calendar.entries.find(x=>x.id===subid)??fail('Calendar entry not found.',404);version(entry,input.version);calendar.entries=calendar.entries.filter(x=>x.id!==subid);}
   else{
    replaceEntry(calendar,input,version,str);
   }
   calendar.version++;

  }else return;
  d.calendars[id]=calendar;event('people',id,'Availability calendar updated',{action:sub});return {...calendar,...deviceTechnicianLocation(d,id,calendar)};
 }
 if(kind!=='projects')return;
 if(sub==='work-plan'){
  const p=find('projects',id);if(method==='GET')return workPlan(d,p,ops);
  if(method==='PUT'){version(p,input.version);const clientId=project(p).clientId,n=d.clientNdis[clientId]??{version:0,number:''};if(!Number.isInteger(input.clientNdisVersion)||n.version!==input.clientNdisVersion)fail('The client NDIS number changed.',409,{code:'VERSION_CONFLICT'});const number=str(input.ndisNumber,30);if(number!==n.number&&number&&!validParticipantNumber(number))fail('Enter a nine-digit NDIS participant number or leave it blank.');if(typeof input.ndisApplicable!=='boolean'||typeof input.ndisApproved!=='boolean')fail('Complete NDIS choices.');const value={location:str(input.location,500),serviceArea:str(input.serviceArea,80),ndisApplicable:input.ndisApplicable,ndisApproved:input.ndisApproved,ndisApprovedBy:str(input.ndisApprovedBy,120),ndisApprovedOn:input.ndisApprovedOn,approvedNumber:input.ndisApproved?number:''};if(value.serviceArea&&!serviceAreas.some(x=>x.id===value.serviceArea))fail('Select a known service area.');if(value.ndisApproved&&(!value.ndisApplicable||!number||!value.ndisApprovedBy||!value.ndisApprovedOn))fail('NDIS approval needs number, approver and date.');if(!value.ndisApproved&&(value.ndisApprovedBy||value.ndisApprovedOn))fail('Clear approval details when NDIS is not approved.');if(value.ndisApprovedOn)validDate(value.ndisApprovedOn);const old=workPlan(d,p,ops);if(number===old.ndisNumber&&Object.keys(value).filter(k=>k!=='approvedNumber').every(k=>value[k]===old[k]))return old;if(n.number!==number){n.number=number;n.version++;}d.clientNdis[clientId]=n;d.workPlans[id]={...d.workPlans[id],...value,geocode:preserveGeocode(undefined,d.workPlans[id]?.geocode,[value.location,d.workPlans[id]?.suburb,d.workPlans[id]?.postcode])};if(d.operations[id]){d.operations[id].workApproved=false;if(!d.lifecycles?.[id])d.operations[id].reviewRequired=true;}bump(p,'Work plan updated',value);return workPlan(d,p,ops);}
 }
 if(sub==='invoices'&&subid&&action==='payments'&&method==='POST'){
  const p=find('projects',id);if(!d.lifecycles?.[id]&&p.kind==='Assessment')fail('Assessment is free; payment cannot be recorded for this project.');version(p,input.version);const invoice=ops(id).invoices.find(x=>x.id===subid)??fail('Invoice not found.',404),amount=integer(input.amountCents,1000000000,1),receivedOn=validDate(input.receivedOn),reference=str(input.reference,200,true),plan=d.workPlans[id]??{...planDefaults},payments=plan.payments??[];if(payments.filter(x=>x.invoiceId===subid).reduce((n,x)=>n+x.amountCents,0)+amount>invoice.snapshot.totalCents)fail('Payment exceeds the invoice balance.');payments.push({id:crypto.randomUUID(),invoiceId:subid,amountCents:amount,receivedOn,reference,at:new Date().toISOString()});plan.payments=payments;d.workPlans[id]=plan;bump(p,'Payment recorded',{invoiceId:subid,amountCents:amount,receivedOn,reference});return workPlan(d,p,ops);
 }
 if(sub==='attachments'){
  const p=find('projects',id),files=d.attachments[id]??[],projection=()=>({items:files.filter(x=>!x.removed).map(({dataBase64,removed,...x})=>x),maxFiles:20,maxBytes:10485760});
  if(method==='GET'&&!subid)return projection();
  if(subid){const file=files.find(x=>x.id===subid&&!x.removed)??fail('Attachment not found.',404);if(method==='GET'&&action==='download')return {deviceDownload:true,name:file.name,mimeType:file.mime,bytes:Uint8Array.from(atob(file.dataBase64),c=>c.charCodeAt(0))};if(method==='POST'&&action==='remove'){version(file,input.version);if(d.lifecycles?.[id]?.costReturns?.some(cost=>cost.sourceFileId===file.id))fail('This original is retained with a saved cost return and cannot be removed.');if(d.lifecycles?.[id]?.history.some(e=>e.action==='assessmentPackPrepared'&&[e.data.requestFileId,e.data.reportFileId].includes(file.id)))fail('This file is retained with a saved assessment pack.');file.removed=true;file.version++;d.attachments[id]=files;event('projects',p.id,'Attachment removed',{attachmentId:file.id,name:file.name});return projection();}return;}
  if(method==='POST'){const name=str(input.name,200,true);if(/[\\/]/.test(name))fail('Use a filename without folders.');const mime=input.mime==='image/jpg'?'image/jpeg':input.mime,ext=name.split('.').pop().toLowerCase(),types={xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',pdf:'application/pdf',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'};if(!types[ext]||types[ext]!==mime)fail('Use PNG, JPEG, PDF, DOCX or XLSX only.');if(typeof input.dataBase64!=='string'||input.dataBase64.length>13981016||!/^[A-Za-z0-9+/]*={0,2}$/.test(input.dataBase64))fail('Invalid or oversized file.');let binary;try{binary=atob(input.dataBase64);}catch{fail('Invalid file encoding.');}if(!binary.length||binary.length>10485760)fail('File must be between one byte and ten MB.');const signature=ext==='png'?binary.startsWith('\x89PNG\r\n\x1a\n'):['jpg','jpeg'].includes(ext)?binary.startsWith('\xff\xd8\xff'):ext==='pdf'?binary.startsWith('%PDF-'):binary.startsWith('PK\x03\x04')&&binary.includes('[Content_Types].xml')&&binary.includes(ext==='xlsx'?'xl/workbook.xml':'word/');if(!signature)fail('File contents do not match the selected document format.');return addDeviceProjectFile(d,p.id,{name,mime,dataBase64:input.dataBase64},binary.length,event);}
 }
});
