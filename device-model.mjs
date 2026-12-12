import {mailingDetails,initialLanguageDetails,matchingPersonRoles,referralClientProfile,matchesDirectoryPhone} from './profile-details-model.js';
import {technicianLocation} from './technician-location-model.js';
import {organisationRoles,organisationContactDetails,ORGANISATION_CONTACT_FIELDS} from './organisation-model.js';
import {RESIDENTIAL_FIELDS,CLIENT_GEOCODE_FIELDS,residentialFields,clientGeocodes,initialPersonAddress,initialContactAddress,initialClientResidence} from './client-address.js';
import {createLifecycle} from './lifecycle-model.js';
import {normaliseProfileDetails,validParticipantNumber} from './profile-details-model.js';
import {intakeMetadata,referralAssessmentInstructions,reviewedContactAdditions,validateWebsiteReferral,websiteResidence} from './website-referral.js';
import {checkSelfReferral,localReferrerMatches,referrerIdentity,referralPhoneVariants,reviewedReferrerChoice} from './website-referral-matches.js';
import {createProjectDetails,validateReviewDate,projectNeedsReview} from './project-details-model.js';
import {invoiceDetails} from './device-business.mjs';
import {deviceDirectoryQuery} from './device-directory-queries.mjs';
// Fictional, device-local workflow model. No server, identity or payment integration.
export const roles=['Client','Technician','Occupational therapist','Administrator','Carer','Referrer','Allied-health contact','Funder','General contact'];
export const skills=['Assessment','Bikes','Electronics','Metalwork','Sewing','Woodworking'];
export const availability=['unknown','available','limited','unavailable'];
export const operationDefaults={actualMinutes:0,remainingMinutes:0,fundingContributors:[],assessmentComplete:false,workApproved:false,approvedBy:'',approvedOn:'',fundingExceptionReason:'',onHold:false,clientStopped:false,resumeClientConsent:false,reviewRequired:false};
export function fail(message,status=422,extra={}){throw Object.assign(Error(message),{status,...extra});}
const str=(x,max=1000,required=false)=>{if(typeof x!=='string'||x.trim().length>max||(required&&!x.trim())||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(x))fail('Complete the required text fields within their limits.');return x.trim();};
const integer=(x,max=1000000000,min=0)=>{if(!Number.isSafeInteger(x)||x<min||x>max)fail('Enter a valid whole number.');return x;};
const canonical=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);
const adelaideDay=value=>new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Adelaide'}).format(new Date(value));
const today=()=>adelaideDay(new Date());
export function normalise(data){
 if(!data||typeof data!=='object'||Array.isArray(data)||data.schemaVersion!==undefined&&(!Number.isInteger(data.schemaVersion)||data.schemaVersion<1||data.schemaVersion>5))fail('This saved data version is unsupported. Keep a backup and update the application.',503);
 data.primaryRecords??=[];
 for(const key of ['people','clients','primaryRecords','projects','relationships','audit','organisations'])if(!Array.isArray(data[key]))fail('Saved device data is not valid. Export or recover it before continuing.',503);
 const links=data.projects.map(project=>{if(data.schemaVersion===5&&!project.clientId)fail('Project has no direct client.',503);if(project.primaryRecordId&&project.legacyPrimaryRecordId&&project.primaryRecordId!==project.legacyPrimaryRecordId)fail('Conflicting archived project links.',503);const legacy=project.primaryRecordId??project.legacyPrimaryRecordId;const archived=legacy?data.primaryRecords.find(r=>r.id===legacy):null;if(legacy&&!archived)fail('Project has a missing archived request. Recover a valid backup.',503);if(project.clientId&&archived&&project.clientId!==archived.clientId)fail('Project client conflicts with the archived request. Recover a valid backup.',503);const clientId=project.clientId??archived?.clientId;if(!data.clients.some(c=>c.id===clientId))fail('Project has no valid client. Recover a valid backup.',503);return {project,clientId,legacy};});
 for(const {project,clientId,legacy}of links){project.clientId=clientId;if(legacy)project.legacyPrimaryRecordId=legacy;delete project.primaryRecordId;delete project.primaryReference;}
 data.schemaVersion=5;data.statusEvents??=[];data.applicationSettings??={version:1,labourRateCents:5000,currency:'AUD',appliesTo:'new-projects',audit:[]};data.sequence??=1000;data.projectSequence=Math.max(data.projectSequence??5999,5999,...data.projects.map(p=>Number(/^(?:P-\d{4}-)?(\d+)$/.exec(p.reference)?.[1]??0)));for(const o of data.organisations){o.roles=organisationRoles(o.roles?.length?o.roles:undefined,o.role);o.category??='';o.email??='';for(const key of ORGANISATION_CONTACT_FIELDS)o[key]??='';o.version??=1;}data.recordEvents??=[];data.contacts??=[];data.operations??={};data.replays??={};data.calendars??={};data.workPlans??={};data.attachments??={};data.clientNdis??={};data.credentials??={};data.lifecycles??={};
 for(const p of data.people){p.roles??=[p.role||'Client'];p.version??=1;if(p.roles.includes('Technician'))p.technician??={skills:[],availability:'unknown'};}
 for(const p of data.projects){p.labourRateCents??=5000;p.version??=1;p.kind??='Assessment';p.openedAt??=today();p.dueDate??=null;p.coordination??={requiredSkills:[],technicianId:data.relationships.find(r=>r.projectId===p.id&&r.role==='Technician')?.id??null,fundingStatus:'unknown',payerId:null,fundingNotes:''};p.coordination.technicianIds??=[...new Set([p.coordination.technicianId,...data.relationships.filter(r=>r.projectId===p.id&&r.role==='Technician').map(r=>r.id)].filter(Boolean))];}
 // v1 IDs containing UUIDs are retained: old bookmarks and relational references survive.
 return data;
}
export function deviceTechnicianLocation(d,id,calendar=d.calendars[id]) {
 return technicianLocation(calendar?{location_recorded:calendar.locationRecorded,base_address:calendar.baseAddress,suburb:calendar.suburb,postcode:calendar.postcode,geocode:calendar.geocode}:undefined,d.profileDetails?.[id]?.contact??{});
}
export function addDeviceProjectFile(data,projectId,file,size,event){
 const files=data.attachments[projectId]??[];
 if(files.filter(item=>!item.removed).length>=20)fail('A project can hold up to twenty files.');
 const stored={id:crypto.randomUUID(),version:1,name:file.name.trim(),mime:file.mime,size,createdAt:new Date().toISOString()};
 files.push({...stored,dataBase64:file.dataBase64});
 data.attachments[projectId]=files;
 event('projects',projectId,'Attachment added',{attachmentId:stored.id,name:stored.name,size});
 return stored;
}
export function dispatch(d,path,method='GET',input={},query=new URLSearchParams(),actorContext=null){
 const directoryResult=deviceDirectoryQuery(d,path,method,query,actorContext,input);if(directoryResult!==undefined)return directoryResult;
 const parts=path.replace(/^\/+|\/+$/g,'').split('/'),[kind,id,sub,subid,action]=parts;
 if(kind==='people'&&sub==='credentials'&&actorContext&&actorContext.role!=='administrator'&&!actorContext.manageSensitiveDetails)fail('Sensitive technician details permission is required.',403);
 const find=(table,key)=>d[table].find(x=>x.id===key)??fail('Record not found.',404);
 const next=prefix=>prefix+'-'+(++d.sequence);
 const event=(table,key,verb,changes)=>{const e={id:crypto.randomUUID(),at:new Date().toISOString(),actor:actorContext?.displayName??'Device demonstration operator',actorAccountId:actorContext?.id??null,actorPersonId:actorContext?.personId??null,actorMode:'device-demo',action:verb,changes};if(table==='projects'){e.projectId=key;d.audit.unshift(e);}else{e.recordId=key;d.recordEvents.unshift(e);}return e;};
 const bump=(p,verb,changes)=>{p.version++;event('projects',p.id,verb,changes);};
 const version=(p,v)=>{if(!Number.isInteger(v)||v<1)fail('Supply the current version.');if(p.version!==v)fail('This record changed. Compare the latest version before saving.',409,{code:'VERSION_CONFLICT'});};
 const directoryStatus=x=>d.profileDetails?.[x.id]?.contact?.directoryStatus??'current';
 const person=x=>({membershipStatus:'Not recorded',cohorts:[],...x,directoryStatus:directoryStatus(x),active:x.active!==false&&directoryStatus(x)!=='inactive',...Object.fromEntries(['residentialAddress',...RESIDENTIAL_FIELDS].map(k=>[k,d.clients.find(c=>c.personId===x.id)?.details?.[k]??''])),roleConflict:!x.roles.length||x.roles.some(r=>!roles.includes(r)),role:x.roles.join(', '),clientId:d.clients.find(c=>c.personId===x.id)?.id??null,projects:d.projects.filter(p=>d.relationships.some(r=>r.projectId===p.id&&r.id===x.id)||d.clients.some(c=>c.id===p.clientId&&c.personId===x.id)).map(project),audit:d.recordEvents.filter(e=>e.recordId===x.id&&(actorContext?.role==='administrator'||actorContext?.manageSensitiveDetails||e.action!=='Technician credentials updated'))});
 function project(p){const {legacyPrimaryRecordId,primaryRecordId,primaryReference,...visible}=p;const c=find('clients',p.clientId),pe=find('people',c.personId),tech=d.people.find(x=>x.id===p.coordination.technicianId);const created=d.audit.find(e=>e.projectId===p.id&&e.action==='Project created');return {...visible,followUpOn:d.projectAdminDetails?.[p.id]?.followUpOn??'',coordinatorAccountId:d.projectAdminDetails?.[p.id]?.coordinatorAccountId??'',cancelled:!!d.lifecycles[p.id]?.cancellation,financeHandoff:!!d.lifecycles[p.id]?.financeHandoff,openedAt:created?adelaideDay(created.at):p.openedAt,clientId:c.id,clientName:pe.name,relationships:d.relationships.filter(r=>r.projectId===p.id).map(r=>({...r,name:find(r.type==='person'?'people':'organisations',r.id).name})),skillMatch:p.coordination.technicianIds.length?p.coordination.requiredSkills.every(s=>p.coordination.technicianIds.some(id=>d.people.find(x=>x.id===id)?.technician?.skills.includes(s))):null,audit:d.audit.filter(e=>e.projectId===p.id)};}
 function client(c){const pe=find('people',c.personId),contacts=d.contacts.filter(x=>x.clientId===c.id&&x.active!==false).map(x=>({...x,...Object.fromEntries(['name','email','phone'].map(k=>[k,find('people',x.personId)[k]]))}));const details={reference:'CL-'+c.id.slice(7),name:pe.name,email:pe.email,phone:pe.phone,residentialAddress:'',residentialAddressLine2:'',residentialSuburb:'',residentialState:'',residentialPostcode:'',residentialGeocode:null,workGeocode:null,workAddress:'',sameAsResidential:true,preferredContact:'client',representativePersonId:null,contactNeeds:'',...c.details,name:pe.name,email:pe.email,phone:pe.phone,version:pe.version};const contact=details.preferredContact==='representative'?d.people.find(x=>x.id===details.representativePersonId):pe;details.complete=Boolean(details.residentialAddress&&details.workAddress&&contact&&(details.preferredContact!=='representative'||contacts.some(x=>x.personId===contact.id))&&(contact.email||String(contact.phone).replace(/\D/g,'').length>=5));const projects=d.projects.filter(p=>p.clientId===c.id).map(project);return {...c,ndis:{number:d.clientNdis[c.id]?.number??'',version:d.clientNdis[c.id]?.version??0},person:{...pe,directoryStatus:directoryStatus(pe),role:pe.roles.join(', ')},details,projects,relationships:[...new Map(projects.flatMap(p=>p.relationships).map(r=>[r.type+':'+r.id+':'+r.role,r])).values()],contacts,audit:d.recordEvents.filter(e=>e.recordId===c.id)};}
 const entity=(table,key)=>table==='people'?person(find(table,key)):{...find(table,key),directoryStatus:find(table,key).directoryStatus??'current',active:find(table,key).directoryStatus!=='inactive',projects:d.projects.filter(p=>d.relationships.some(r=>r.projectId===p.id&&r.id===key)).map(project)};
 const estimateRecorded=key=>d.operations[key]?.remainingMinutes!=null&&d.operations[key].workEstimateRecorded!==false;
 const ops=key=>({projectId:key,version:find('projects',key).version,...structuredClone(operationDefaults),...d.operations[key],workEstimateRecorded:estimateRecorded(key),approvedByName:d.people.find(p=>p.id===d.operations[key]?.approvedBy)?.name??d.operations[key]?.approvedBy??'',approvalLegacy:!!d.operations[key]?.approvedBy&&!d.people.some(p=>p.id===d.operations[key]?.approvedBy),notes:d.operations[key]?.notes??[],invoices:(d.operations[key]?.invoices??[]).map(i=>({...i,paidCents:(d.workPlans[key]?.payments??[]).filter(x=>x.invoiceId===i.id).reduce((n,x)=>n+x.amountCents,0)})),projectId:key,version:find('projects',key).version});
 const payer=(type,key)=>type==='client'?find('people',find('clients',key).personId).name:type==='person'?find('people',key).name:type==='organisation'?find('organisations',key).name:fail('Choose a recorded payer.');
 const duplicate=(exclude=null,identity=input,reviewedPhones=[])=>{if(identity.allowDuplicate)return;const normalize=(value,key)=>key==='phone'?String(value??'').replace(/\D/g,''):String(value??'').trim().toLowerCase();const matches=d.people.filter(p=>p.id!==exclude&&(['name','email','phone'].some(k=>normalize(identity[k],k)&&normalize(p[k],k)===normalize(identity[k],k))||
   reviewedPhones.some(digits=>matchesDirectoryPhone(digits,p.phone,d.profileDetails?.[p.id]?.contact)))).map(p=>({id:d.clients.find(c=>c.personId===p.id)?.id??p.id,personId:p.id,type:d.clients.some(c=>c.personId===p.id)?'client':'person',directoryStatus:p.active===false?'inactive':directoryStatus(p),name:p.name,email:p.email,phone:p.phone}));if(matches.length)fail('Possible matching records exist. Review before creating a separate person.',409,{code:'DUPLICATE_CANDIDATE',candidates:matches});};
 function orgDuplicate(value,allow=false,exclude=null){const norm=v=>String(v??'').trim().toLowerCase().replace(/\s+/g,' ');const candidates=d.organisations.filter(o=>o.id!==exclude&&(norm(o.name)===norm(value.name)||value.email&&norm(o.email)===norm(value.email))).map(({id,name,email})=>({id,name,email,type:'organisation'}));if(candidates.length&&!allow)fail('Possible duplicate organisations found. Reuse an existing record or confirm a distinct organisation.',409,{code:'DUPLICATE_CANDIDATE',candidates});}
 function coordination(x,before={}){const technicianIds=x.technicianIds??(x.technicianId?[x.technicianId]:[]);if(!Array.isArray(technicianIds)||technicianIds.length>20||new Set(technicianIds).size!==technicianIds.length||technicianIds.length&&(!x.technicianId||!technicianIds.includes(x.technicianId))||!technicianIds.length&&x.technicianId)fail('Select distinct team members including the lead technician.');for(const id of technicianIds){const p=find('people',id);if(p.active===false||directoryStatus(p)==='inactive'&&!(before.technicianIds??[]).includes(id)||!p.roles.includes('Technician')||!p.roles.every(r=>roles.includes(r)))fail('Select active technicians.');}if(!Array.isArray(x.requiredSkills)||x.requiredSkills.some(s=>!skills.includes(s))||new Set(x.requiredSkills).size!==x.requiredSkills.length)fail('Select known distinct skills.');if(x.technicianId!==null&&(!find('people',x.technicianId).roles.includes('Technician')||!find('people',x.technicianId).roles.every(r=>roles.includes(r))))fail('Select a technician.');if(!['unknown','self','organisation','person'].includes(x.fundingStatus))fail('Select a funding status.');if(['unknown','self'].includes(x.fundingStatus)){if(x.payerId!==null)fail('This funding status does not select another payer.');}else{payer(x.fundingStatus,x.payerId);if(x.fundingStatus==='person'&&directoryStatus(find('people',x.payerId))==='inactive'&&!(before.fundingStatus==='person'&&before.payerId===x.payerId))fail('Choose a current payer or update their directory status before assigning.');if(x.fundingStatus==='organisation'&&find('organisations',x.payerId).directoryStatus==='inactive'&&!(before.fundingStatus==='organisation'&&before.payerId===x.payerId))fail('Choose a current organisation or update its directory status before assigning.');}return {requiredSkills:[...x.requiredSkills],technicianId:x.technicianId,technicianIds:[...technicianIds],fundingStatus:x.fundingStatus,payerId:x.payerId,fundingNotes:str(x.fundingNotes)};}
 function setCoord(p,value){p.coordination=value;d.relationships=d.relationships.filter(r=>r.projectId!==p.id||!['Technician','Funder'].includes(r.role));for(const id of value.technicianIds)d.relationships.push({projectId:p.id,type:'person',id,role:'Technician'});if(value.payerId)d.relationships.push({projectId:p.id,type:value.fundingStatus,id:value.payerId,role:'Funder'});}
 function profile(x){const name=str(x.name,120,true),email=str(x.email,254),phone=str(x.phone,40),rs=x.roles??[x.role];if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail('Enter a valid email.');if(!Array.isArray(rs)||!rs.length||rs.some(r=>!roles.includes(r))||new Set(rs).size!==rs.length)fail('Select valid roles.');let technician=null;if(rs.includes('Technician')){if(!x.technician||!availability.includes(x.technician.availability)||!Array.isArray(x.technician.skills)||x.technician.skills.some(s=>!skills.includes(s)))fail('Complete technician skills and availability.');technician=structuredClone(x.technician);}let mailing;try{mailing=mailingDetails(x);}catch(error){fail(error.message);}return {...mailing,name,email,phone,roles:[...rs],role:rs.join(', '),technician};}
 const replayProjection=value=>{if(Array.isArray(value))return value.filter(item=>actorContext?.role==='administrator'||actorContext?.manageSensitiveDetails||!['Technician credentials updated','Technician qualifications updated'].includes(item?.action)).map(replayProjection);if(!value||typeof value!=='object')return value;const result={};for(const [key,item]of Object.entries(value)){if(['primaryRecords','primaryRecordId','primaryReference','legacyPrimaryRecordId'].includes(key))continue;result[key]=replayProjection(item);}if(value.primaryRecordId&&!result.clientId)result.clientId=d.primaryRecords.find(r=>r.id===value.primaryRecordId)?.clientId;return result;};
 const mutating=method!=='GET';let replayKey;
 if(mutating&&kind==='projects'&&sub==='finance-status'&&actorContext&&actorContext.role!=='administrator')fail('An administrator must record Finance confirmations.',403);
 if(mutating&&Object.hasOwn(input,'requestId')){if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.requestId))fail('Supply a valid request identifier.');let receipt=input;
  if(kind==='projects'&&!id&&Object.hasOwn(input,'websiteReferralPdf')){
   if(!actorContext?.referralPdf)fail('Validate the website enquiry PDF before saving.');
   const original=input.websiteReferralPdf;
   receipt={...input,websiteReferralPdf:{name:original.name.trim(),mime:original.mime,sha256:actorContext.referralPdf.sha256}};
  }
  if(kind==='projects'&&sub==='assessment-pack'){
   const hashes=actorContext?.assessmentHashes;if(!hashes)fail('Validate the assessment documents before saving.');
   const identity=(file,sha256)=>file&&({name:file.name,mime:file.mime,sha256});
   receipt={...input,requestFile:identity(input.requestFile,hashes.request),reportFile:identity(input.reportFile,hashes.report)};
  }
  replayKey=canonical({path,method,input:receipt});const saved=d.replays[input.requestId];if(saved){if(saved.key!==replayKey)fail('This request identifier was already used for different changes.',409,{code:'IDEMPOTENCY_MISMATCH'});return replayProjection(saved.result);}}
 function createDirectoryRecord(input,clientRecord,reviewed=null){
  const phones=clientRecord?referralPhoneVariants(input.phone,reviewed?.contact.mobilePhone,reviewed?.contact.homePhone):[];
  duplicate(null,input,phones);const value=profile(clientRecord?{...input,roles:['Client'],technician:null}:input);
  const isClient=value.roles.includes('Client');let address,details=reviewed;
  try{
   address=initialPersonAddress(input.initialAddress);
   if(Object.hasOwn(input,'language')&&input.language!==''||address&&!isClient){
    details=initialLanguageDetails(Object.hasOwn(input,'language')?input.language:'');
    if(address&&!isClient)Object.assign(details.contact,initialContactAddress(address));
   }
  }catch(error){fail(error.message);}
  const p={id:next('person'),version:1,...value};
  if(details){
   d.profileDetails??={};d.profileDetails[p.id]={personId:p.id,version:1,...details};
  }
  d.people.push(p);event('people',p.id,'Person created',{...value,...(address?{address}:{})});let c;
  if(isClient){c={id:next('client'),personId:p.id};if(address)c.details=initialClientResidence(address);d.clients.push(c);event('clients',c.id,'Client created',{personId:p.id,...(address?{address}:{})});}
  return clientRecord?client(c):person(p);}
 function prepareWebsiteReferrer(referral,decision){
  const identity=referrerIdentity(referral?.answers);
  const choice=reviewedReferrerChoice(decision,localReferrerMatches(d,identity),identity);
  return {identity,choice};
 }
 function linkWebsiteReferrer(p,{identity,choice}){
  let personId=choice.personId;
  if(choice.client){
   const party=find('people',find('clients',p.clientId).personId);
   if(party.active===false||directoryStatus(party)==='inactive')fail('Choose a current client for a self-referral.');
   checkSelfReferral(identity,party.name);
   personId=party.id;
  }
  if(choice.create)personId=createDirectoryRecord({...identity,roles:['Referrer'],technician:null,allowDuplicate:true},false).id;
  if(choice.additions){
   const person=find('people',personId);
   for(const [key,value] of Object.entries(choice.additions))if(person[key]&&person[key]!==value)fail('The referrer contact details changed. Review the person before saving.',409,{code:'REFERRER_REVIEW_CHANGED'});
   Object.assign(person,choice.additions);person.version++;
   event('people',personId,'Missing details added from website referrer',{fields:Object.keys(choice.additions)});
  }
  d.relationships.push({projectId:p.id,type:'person',id:personId,role:'Referrer'});
  event('projects',p.id,'Project contact linked',{type:'person',id:personId,role:'Referrer',before:false,after:true});
 }
 function saveClientFields(c,input,allowIncomplete){
  const p=find('people',c.personId);version(p,input.version);
  const before=client(c).details;
  const value={...residentialFields(input,before),name:str(input.name,120,true),email:str(input.email,254),phone:str(input.phone,40),
   residentialAddress:str(input.residentialAddress,500,!allowIncomplete||Boolean(before.residentialAddress)),sameAsResidential:input.sameAsResidential,
   preferredContact:input.preferredContact,representativePersonId:input.representativePersonId,contactNeeds:str(input.contactNeeds)};
  if(typeof input.sameAsResidential!=='boolean')fail('Choose whether to use the residential address for TADSA work.');
  value.workAddress=input.sameAsResidential?value.residentialAddress:str(input.workAddress,500,true);
  Object.assign(value,clientGeocodes(input,before,value));
  if(!['client','representative'].includes(value.preferredContact))fail('Choose a preferred contact.');
  if(value.preferredContact==='client'&&value.representativePersonId!==null)fail('Clear the representative when contacting the client.');
  const cp=value.preferredContact==='client'?value:find('people',value.representativePersonId);
  if(value.preferredContact==='representative'&&!d.contacts.some(x=>x.clientId===c.id&&x.personId===cp.id&&x.active!==false))fail('Choose an active linked representative.');
  if((!allowIncomplete||before.complete||value.preferredContact==='representative')&&!cp.email&&String(cp.phone).replace(/\D/g,'').length<5)fail('The preferred contact needs an email or phone.');
  if(value.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email))fail('Enter a valid email.');
  if(!allowIncomplete||Object.keys(value).some(k=>canonical(before[k])!==canonical(value[k]))){
   c.details=value;Object.assign(p,{name:value.name,email:value.email,phone:value.phone,version:p.version+1});
   event('clients',c.id,'Client details updated',value);event('people',p.id,'Client details updated',value);
  }
  return client(c);
 }
 function saveContactIdentity(personId,identity,clientFields){
  if(!identity||Object.keys(identity).length!==5||!['version','name','phone','email','allowDuplicate'].every(k=>Object.hasOwn(identity,k))||typeof identity.allowDuplicate!=='boolean')fail('Supply the current person and contact details.');
  const p=find('people',personId);version(p,identity.version);
  const values={name:str(identity.name,120,true),email:str(identity.email,254),phone:str(identity.phone,40)};
  if(values.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email))fail('Enter a valid email.');
  const changed=Object.keys(values).some(k=>values[k]!==p[k]);
  if(changed)duplicate(personId,{...values,allowDuplicate:identity.allowDuplicate});
  if(clientFields!==null){
   const c=d.clients.find(c=>c.personId===personId);if(!c)fail('Client addresses and preferences require a linked client.');
   const required=['residentialAddress','workAddress','sameAsResidential','preferredContact','representativePersonId','contactNeeds'];
   if(!clientFields||required.some(k=>!Object.hasOwn(clientFields,k))||Object.keys(clientFields).some(k=>![...required,...RESIDENTIAL_FIELDS,...CLIENT_GEOCODE_FIELDS].includes(k)))fail('Invalid client address fields.');
   saveClientFields(c,{...clientFields,...values,version:identity.version},true);
  }else if(changed){
   const before={name:p.name,email:p.email,phone:p.phone};Object.assign(p,values,{version:p.version+1});event('people',p.id,'Person contact details updated',{from:before,to:values});
  }
 }
 const run=()=>{
 if(mutating){
  let keys;
  if(kind==='clients'&&!id)keys=['requestId','name','email','phone','allowDuplicate'];
  if(kind==='people'&&!id)keys=['requestId','name','email','phone','allowDuplicate',...(input.roles?['roles','technician']:['role'])];
  if(kind==='people'&&sub==='profile')keys=['requestId','allowDuplicate','version','name','email','phone','roles','technician'];
  if(kind==='clients'&&sub==='ndis')keys=['requestId','version','number'];
  if(kind==='clients'&&sub==='details')keys=['version','name','email','phone','residentialAddress','workAddress','sameAsResidential','preferredContact','representativePersonId','contactNeeds',...[...RESIDENTIAL_FIELDS,...CLIENT_GEOCODE_FIELDS].filter(k=>Object.hasOwn(input??{},k))];
  if(kind==='clients'&&sub==='contacts')keys=['requestId','personId','role',...(Object.hasOwn(input,'relationshipLabel')?['relationshipLabel']:[])];
  if(kind==='projects'&&!id)keys=['requestId',Object.hasOwn(input,'newClient')?'newClient':'clientId','title','summary','kind','requiredSkills','technicianId','fundingStatus','payerId','fundingNotes'];
  if(kind==='projects'&&method==='PATCH')keys=['version','title','status','feedbackRequired','invoiceRequired',...(Object.hasOwn(input,'summary')?['summary']:[])];
  if(sub==='coordination')keys=['version','requiredSkills','technicianId','fundingStatus','payerId','fundingNotes'];
  if(sub==='operations')keys=['requestId','version',...Object.keys(operationDefaults),...(Object.hasOwn(input,'workEstimateRecorded')?['workEstimateRecorded']:[])];
  if(sub==='location')keys=['requestId','version','address','suburb','postcode','serviceArea',...(Object.hasOwn(input,'geocode')?['geocode']:[])];
  if(sub==='notes')keys=['requestId','text'];
  if(sub==='invoices'&&!subid)keys=['requestId','version','milestone','billingMode','payerType','payerId','lines','milestoneReached',...(Object.hasOwn(input,'invoiceDate')?['invoiceDate']:[]),...(Object.hasOwn(input,'billingAddress')?['billingAddress']:[])];
  if(sub==='work-plan')keys=['requestId','version','clientNdisVersion','location','serviceArea','ndisApplicable','ndisNumber','ndisApproved','ndisApprovedBy','ndisApprovedOn'];
  if(action==='payments')keys=['requestId','version','amountCents','receivedOn','reference'];
  if(sub==='attachments')keys=subid?['requestId','version']:['requestId','name','mime','dataBase64'];
  if(kind==='availability')keys=id==='batch'?['requestId','changes']:sub==='location'?['requestId','version','baseAddress','suburb','postcode',...(Object.hasOwn(input,'geocode')?['geocode']:[])]:sub==='areas'?['requestId','version','serviceAreas',...(Object.hasOwn(input,'previousServiceAreas')?['previousServiceAreas']:[])]:action==='remove'?['requestId','version']:['requestId','id','version','startDate','endDate','status','note'];
  if(kind==='availability'&&sub==='entries'&&Object.hasOwn(input,'calendarVersion'))keys.push('calendarVersion');
  if(keys&&!id&&['clients','people'].includes(kind))keys.push(...['language','initialAddress'].filter(k=>Object.hasOwn(input,k)));
  if(keys&&kind==='people'&&keys.includes('roles'))keys.push(...['membershipStatus','cohorts'].filter(k=>Object.hasOwn(input,k)));
  if(keys&&kind==='projects'&&!id)keys.push(...['followUpOn','programme','websiteReferral','intakeChannel','clientAdditions','websiteReferrer','websiteReferralPdf'].filter(key=>Object.hasOwn(input,key)));
  if(keys&&Object.hasOwn(input,'technicianIds')&&kind==='projects'&&(!id||sub==='coordination'))keys.push('technicianIds');
  if(keys&&(Object.keys(input).length!==keys.length||keys.some(k=>!Object.hasOwn(input,k))))fail('Supply exactly the required fields.');
  if(keys?.includes('requestId')&&!input.requestId)fail('Supply a valid request identifier.');
 }

 if(extensionHandler)extensionHandler({d,parts,method,input,query,find,version,bump,project,ops,event,next,payer,str,integer,actorContext,phase:'guard'});
 if(kind==='clients'&&sub==='ndis'&&!subid){
  find('clients',id);const saved=d.clientNdis[id]??{number:'',version:0};
  if(method==='GET')return {...saved};
  if(method!=='PUT')fail('This action is not available.',405);
  integer(input.version,2147483647);const number=str(input.number,30);if(number!==saved.number&&number&&!validParticipantNumber(number))fail('Enter a nine-digit NDIS participant number or leave it blank.');
  if(saved.version!==input.version)fail('The client NDIS number changed. Reload and compare.',409,{code:'VERSION_CONFLICT'});
  if(saved.number!==number){d.clientNdis[id]={number,version:saved.version+1};event('clients',id,'NDIS number updated',{numberChanged:true});}
  return {...(d.clientNdis[id]??saved)};
 }
 if(kind==='auth')return {configured:false,authenticated:false,storage:'device-local'};
 if(kind==='health')return {application:'tadsa-device-preview',version:'1.0.0',storage:'indexeddb'};
 if(kind==='organisations'&&((!id&&method==='POST')||(id&&sub==='profile'&&method==='PUT'))){
  const keys=['requestId',...(id?['version']:[]),'name','role','description','category','email',...ORGANISATION_CONTACT_FIELDS.filter(k=>Object.hasOwn(input,k)),...['directoryStatus','roles','allowDuplicate'].filter(k=>Object.hasOwn(input,k))];if(keys.some(k=>!Object.hasOwn(input,k))||Object.keys(input).some(k=>!keys.includes(k)))fail('Supply only the organisation profile fields.');
  if(Object.hasOwn(input,'directoryStatus')&&!['current','inactive','review'].includes(input.directoryStatus))fail('Choose a valid directory status.');
  const value={directoryStatus:input.directoryStatus??(id?find('organisations',id).directoryStatus:'current')??'current',name:str(input.name,200,true),role:str(input.role,120,true),description:str(input.description,2000),category:str(input.category,80),email:str(input.email,254)};
  for(const key of ['name','role','category','email'])if(/[\u0000-\u001f\u007f]/.test(value[key]))fail('Organisation details contain invalid characters.');
  if(value.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email))fail('Enter a valid organisation email address.');
  if(Object.hasOwn(input,'allowDuplicate')&&typeof input.allowDuplicate!=='boolean')fail('Confirm whether this is a distinct organisation.');
  const previous=id?find('organisations',id):null;Object.assign(value,organisationContactDetails(input,previous??{}));value.roles=organisationRoles(Object.hasOwn(input,'roles')?input.roles:previous&&input.role===previous.role?previous.roles:undefined,value.role);value.role=value.roles[0];
  if(!previous||value.name!==previous.name||value.email!==previous.email)orgDuplicate(value,input.allowDuplicate,id);
  let o;if(id){o=previous;version(o,input.version);if(Object.entries(value).some(([key,v])=>key==='roles'?JSON.stringify(o[key])!==JSON.stringify(v):o[key]!==v)){Object.assign(o,value);o.version++;event('organisations',id,'Organisation details updated',value);}}
  else{o={id:next('org'),version:1,...value};d.organisations.push(o);event('organisations',o.id,'Organisation created',value);}
  return entity('organisations',o.id);
 }
 if(kind==='organisations'&&id&&sub==='category'&&method==='PUT'){const keys=['requestId','version','category'];if(keys.some(k=>!Object.hasOwn(input,k))||Object.keys(input).some(k=>![...keys,'email','directoryStatus'].includes(k)))fail('Supply the organisation category and optional email fields.');const o=find('organisations',id);version(o,input.version);const directoryStatus=input.directoryStatus??o.directoryStatus??'current';if(!['current','inactive','review'].includes(directoryStatus))fail('Choose a valid directory status.');const category=str(input.category,80),email=Object.hasOwn(input,'email')?str(input.email,254):o.email;if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail('Enter a valid organisation email.');if(email!==o.email)orgDuplicate({...o,email},false,id);if(category!==o.category||email!==o.email||directoryStatus!==(o.directoryStatus??'current')){o.directoryStatus=directoryStatus;o.category=category;o.email=email;o.version++;event('organisations',id,'Organisation contact details updated',{category,email,directoryStatus});}return entity('organisations',id);}
 if(kind==='approvers')return {items:d.people.filter(p=>p.roles.includes('Administrator')&&p.roles.every(r=>roles.includes(r))).map(({id,name})=>({id,name}))};
 if(kind==='person-options')return {roles,skills,availability};
 if(kind==='project-reviews'&&method==='GET'){const raw=query.get('offset')??'0',coordinator=query.get('coordinator')??'';if(!/^\d{1,7}$/.test(raw)||Number(raw)>1000000||coordinator.length>100)fail('Choose a valid review page and coordinator.');const offset=Number(raw),limit=200,all=d.projects.map(project).filter(p=>projectNeedsReview(p,today())&&(!coordinator||p.coordinatorAccountId===coordinator)).sort((a,b)=>a.followUpOn.localeCompare(b.followUpOn)||a.id.localeCompare(b.id));return {items:all.slice(offset,offset+limit),total:all.length,offset,limit,today:today()};}
 if(kind==='dashboard'){const projects=d.projects.map(project);return {projects,counts:{overdueReviews:projects.filter(p=>projectNeedsReview(p,today())&&p.followUpOn<today()).length,reviewsToday:projects.filter(p=>projectNeedsReview(p,today())&&p.followUpOn===today()).length,openProjects:projects.filter(p=>p.status==='open').length,reviewProjects:projects.filter(p=>p.status==='review').length,feedbackRequired:projects.filter(p=>p.feedbackRequired).length,invoiceRequired:projects.filter(p=>p.invoiceRequired).length}};}
 if(kind==='search'){const q=(query.get('q')??'').trim().toLowerCase();if(!q)return {results:[]};const results=[...d.clients.map(c=>({id:c.id,type:'client',label:find('people',c.personId).name,description:client(c).details.reference,match:canonical(client(c).details)})),...d.projects.map(p=>({id:p.id,type:'project',label:p.reference+' · '+p.title,description:project(p).clientName,match:canonical({title:p.title,summary:p.summary,reference:p.reference,clientId:p.clientId})})),...d.people.filter(p=>!d.clients.some(c=>c.personId===p.id)).map(p=>({id:p.id,type:'person',label:p.name,description:p.roles.join(', '),match:canonical(p)})),...d.organisations.map(o=>({id:o.id,type:'organisation',label:o.name,description:o.role,match:canonical(o)}))].filter(x=>(x.label+x.description+x.match).toLowerCase().includes(q)).slice(0,50).map(({match,...x})=>x);return {results};}
 if(kind==='technicians'&&!id)return {skills,items:d.people.filter(p=>p.active!==false&&directoryStatus(p)!=='inactive'&&p.roles.includes('Technician')&&p.roles.every(r=>roles.includes(r))).map(p=>{const projects=d.projects.filter(x=>x.coordination.technicianIds.includes(p.id)&&x.status!=='closed');const location=deviceTechnicianLocation(d,p.id);return {id:p.id,name:p.name,...(p.technician??{skills:[],availability:'unknown'}),serviceAreas:d.calendars[p.id]?.serviceAreas??[],...location,baseLocation:location,openCount:projects.length,remainingWorkUnrecordedCount:projects.filter(x=>!estimateRecorded(x.id)).length,remainingMinutes:projects.some(x=>estimateRecorded(x.id))?projects.reduce((n,x)=>n+(estimateRecorded(x.id)?d.operations[x.id].remainingMinutes:0),0):null};})};
 if(kind==='review-queue')return {items:d.projects.filter(p=>ops(p.id).reviewRequired||ops(p.id).onHold).map(p=>({...project(p),...ops(p.id)}))};
 if(method==='GET'&&!sub&&['clients','projects','people','organisations'].includes(kind)){const render=x=>kind==='clients'?client(x):kind==='projects'?project(x):entity(kind,x.id);return id?render(find(kind,id)):{items:d[kind].map(render),limit:200};}
 if(method==='POST'&&!id&&['clients','people'].includes(kind))return createDirectoryRecord(input,kind==='clients');
 if(kind==='people'&&sub==='profile'&&method==='PUT'){const p=find('people',id);version(p,input.version);if(['name','email','phone'].some(k=>String(p[k]??'').trim()!==String(input[k]??'').trim()))duplicate(id);const value=profile(input);if(Object.entries(value).every(([k,v])=>canonical(p[k])===canonical(v)))return person(p);if(p.roles.includes('Client')&&!value.roles.includes('Client'))fail('Retain the Client role while linked to a client record.');if(p.roles.includes('Technician')&&!value.roles.includes('Technician')&&d.projects.some(x=>x.coordination.technicianIds.includes(id)&&x.status!=='closed'))fail('Reassign open projects before removing the Technician role.');Object.assign(p,value,{version:p.version+1});if(value.roles.includes('Client')&&!d.clients.some(c=>c.personId===id))d.clients.push({id:next('client'),personId:id});event('people',id,'Person profile updated',value);return person(p);}
 if(kind==='clients'&&sub==='details'&&method==='PUT')return saveClientFields(find('clients',id),input,false);
 if(kind==='clients'&&sub==='contacts'&&method==='POST'){
  const c=find('clients',id),p=find('people',input.personId),remove=subid==='remove';
  if(!['Occupational therapist','Carer','Referrer'].includes(input.role))fail('Choose a supported contact role.');
  const label=Object.hasOwn(input,'relationshipLabel')?str(input.relationshipLabel,120):undefined;if(label!==undefined&&/[\u0000-\u001f\u007f]/.test(label))fail('Relationship description contains invalid characters.');
  if(!remove){if(c.personId===p.id)fail('Choose another person as the client contact.');if(p.active===false||directoryStatus(p)==='inactive')fail('Choose a current person or update their directory status before linking.');if(!matchingPersonRoles(p.roles,d.profileDetails?.[p.id]?.contact?.alliedHealthProfession).includes(input.role))fail('Choose a person with the selected contact role.');}
  const old=d.contacts.find(x=>x.clientId===id&&x.personId===p.id&&x.role===input.role),relationshipLabel=remove?old?.relationshipLabel??'':label??old?.relationshipLabel??'';
  const wasActive=!!old&&old.active!==false;
  if(wasActive===!remove&&(remove||(old.relationshipLabel??'')===relationshipLabel))return client(c);
  if(remove){if(old)old.active=false;}else if(old)Object.assign(old,{active:true,relationshipLabel});else d.contacts.push({clientId:id,personId:p.id,role:input.role,active:true,relationshipLabel});
  event('clients',id,remove?'Contact unlinked':wasActive?'Contact relationship updated':'Contact linked',{personId:p.id,role:input.role,relationshipLabel});event('people',p.id,remove?'Client link removed':'Client linked',{clientId:id,role:input.role,relationshipLabel});return client(c);
 }
 if(kind==='projects'&&!id&&method==='POST'){
  const isNew=Object.hasOwn(input,'newClient');
  let referral,reviewed;
  if(Object.hasOwn(input,'websiteReferral')){
   referral=validateWebsiteReferral(input.websiteReferral);
   const existing=!isNew&&d.projects.find(p=>p.clientId===input.clientId&&canonical(d.projectAdminDetails?.[p.id]?.websiteReferral)===canonical(referral));
   if(existing)fail('A matching website referral is already on enquiry '+existing.reference+'. Check that enquiry before creating another.',409);
  }
  const metadata=intakeMetadata({...input,websiteReferral:referral},{creating:true});
  if(Object.hasOwn(input,'websiteReferralPdf')){
   if(!referral||input.intakeChannel!=='website')fail('Review the website enquiry before filing its original PDF.');
   const prior=d.projects.find(project=>d.projectAdminDetails?.[project.id]?.websiteReferral&&
    d.attachments[project.id]?.some(file=>file.mime==='application/pdf'&&file.dataBase64===input.websiteReferralPdf.dataBase64));
   if(prior)fail('This website enquiry PDF is already filed on enquiry '+prior.reference+'. Open that enquiry to review it.',409);
  }
  if(Object.hasOwn(input,'clientAdditions')&&(isNew||!referral))fail('Additional client details require a reviewed website enquiry and an existing client.');
  if(isNew){
   if(!referral)fail('Review a website enquiry before creating its client here.');
   try{reviewed=referralClientProfile(input.newClient,input.requestId);}catch(error){fail(error.message);}
  }
  const nextSequence=Math.max(d.projectSequence,5999,...d.projects.map(p=>Number(/^(?:P-\d{4}-)?(\d+)$/.exec(p.reference)?.[1]??0)));if(!Number.isSafeInteger(nextSequence)||nextSequence>=Number.MAX_SAFE_INTEGER)fail('Project reference range is exhausted. Review existing numeric references before creating a project.');
  const value=coordination(input);if(!['Assessment','Technical'].includes(input.kind))fail('Select a project type.');const title=str(input.title,120,true),summary=str(input.summary,2000);
  const followUpOn=input.followUpOn??today();validateReviewDate(followUpOn);
  const referrer=Object.hasOwn(input,'websiteReferrer')?prepareWebsiteReferrer(referral,input.websiteReferrer):null;
  const clientId=isNew?createDirectoryRecord(input.newClient,true,reviewed).id:find('clients',input.clientId).id;
  if(isNew&&input.newClient.ndisNumber){
   d.clientNdis[clientId]={number:input.newClient.ndisNumber,version:1};event('clients',clientId,'NDIS number updated',{numberChanged:true});
  }
  if(referral&&!isNew){
   const selected=find('clients',clientId),person=find('people',selected.personId);
   const saved=d.profileDetails?.[person.id];
   const profile=normaliseProfileDetails(saved);
   if(profile.contact.directoryStatus==='inactive'||person.active===false)fail('This client is inactive. Review the client record before linking this enquiry.',409,{code:'INACTIVE_CLIENT'});
   if(Object.hasOwn(input,'clientAdditions')){
    const details=selected.details??{},oldNumber=d.clientNdis[clientId];
    const current={...profile.contact,phone:person.phone,email:person.email,ndisNumber:oldNumber?.number,
     residence:[details.residentialAddress,details.residentialAddressLine2,details.residentialSuburb,details.residentialState,details.residentialPostcode].some(Boolean)};
    const additions=reviewedContactAdditions(input.clientAdditions,referral.answers,current);
    const {phone,email,residence,ndisNumber,...contact}=additions;
    if(phone)person.phone=phone;
    if(email)person.email=email;
    if(phone||email||residence)person.version++;
    if(residence){
     const address=initialPersonAddress(websiteResidence(residence,referral.answers.addressLine2));
     selected.details={...details,residentialAddress:address.street,residentialAddressLine2:address.street2||'',residentialSuburb:address.suburb,residentialState:address.state,
      residentialPostcode:address.postcode,residentialGeocode:null,...(details.sameAsResidential===false?{}:{workAddress:address.street,workGeocode:null})};
    }
    if(ndisNumber){
     d.clientNdis[clientId]={number:ndisNumber,version:(oldNumber?.version??0)+1};event('clients',clientId,'NDIS number updated',{numberChanged:true});
    }
    if(Object.keys(contact).length){
     Object.assign(profile.contact,contact);
     d.profileDetails??={};d.profileDetails[person.id]={personId:person.id,version:(saved?.version??0)+1,...profile};
    }
    const audit={fields:Object.keys(additions)};
    event('people',person.id,'Missing details added from website enquiry',audit);
    event('clients',clientId,'Missing details added from website enquiry',audit);
   }
  }
  d.projectSequence=nextSequence;
  const p={labourRateCents:d.applicationSettings.labourRateCents,id:next('project'),reference:String(++d.projectSequence),clientId,title,summary,kind:input.kind,status:'open',version:1,openedAt:today(),dueDate:null,feedbackRequired:false,invoiceRequired:false};d.projects.push(p);d.projectAdminDetails??={};d.projectAdminDetails[p.id]={...createProjectDetails(),followUpOn,coordinatorAccountId:actorContext?.id??'',...metadata,...(referral?{enquirySource:(referral.answers.heard??'').slice(0,500),assessmentInstructions:referralAssessmentInstructions(referral.answers)}:{})};d.lifecycles[p.id]=createLifecycle();d.statusEvents.push({id:p.id,fromStatus:null,toStatus:p.status,at:new Date().toISOString()});setCoord(p,value);if(referrer)linkWebsiteReferrer(p,referrer);event('projects',p.id,'Project created',{title,createdByAccountId:actorContext?.id??null});event('clients',clientId,'Project created',{projectId:p.id});
  if(input.websiteReferralPdf)addDeviceProjectFile(d,p.id,input.websiteReferralPdf,actorContext.referralPdf.size,event);
  return project(p);
 }
 if(kind==='projects'&&method==='PATCH'&&!sub){const p=find('projects',id);version(p,input.version);if(!['open','review','closed'].includes(input.status)||typeof input.feedbackRequired!=='boolean'||typeof input.invoiceRequired!=='boolean')fail('Complete the project status fields.');if(p.status==='closed'&&input.status!=='closed'){for(const id of p.coordination.technicianIds){const tech=find('people',id);if(tech.active===false||!tech.roles.includes('Technician')||!tech.roles.every(r=>roles.includes(r)))fail('Choose active technicians or clear their assignment before reopening this project.');}}const value={...(Object.hasOwn(input,'summary')?{summary:str(input.summary,2000)}:{}),title:str(input.title,120,true),status:input.status,feedbackRequired:input.feedbackRequired,invoiceRequired:input.invoiceRequired};if(Object.entries(value).some(([k,v])=>p[k]!==v)){if(p.status!==value.status)d.statusEvents.push({id:p.id,fromStatus:p.status,toStatus:value.status,at:new Date().toISOString()});Object.assign(p,value);bump(p,'Project updated',value);}return project(p);}
 if(kind==='projects'&&sub==='coordination'&&method==='PUT'){const p=find('projects',id);version(p,input.version);const value=coordination(input,p.coordination);if(canonical(value)!==canonical(p.coordination)){setCoord(p,value);bump(p,'Project coordination updated',value);}return project(p);}
 if(kind==='projects'&&sub==='operations'&&method==='GET')return ops(id);
 if(kind==='projects'&&sub==='operations'&&method==='PUT'){const p=find('projects',id);version(p,input.version);const old=ops(id),value={};if(input.workEstimateRecorded!==undefined&&typeof input.workEstimateRecorded!=='boolean')fail('Work estimate recording state must be true or false.');for(const key of Object.keys(operationDefaults)){if(typeof operationDefaults[key]==='boolean'){if(typeof input[key]!=='boolean')fail('Complete every operational choice.');value[key]=input[key];}else if(typeof operationDefaults[key]==='number')value[key]=integer(input[key],600000);else if(typeof operationDefaults[key]==='string')value[key]=str(input[key],key==='fundingExceptionReason'?1000:120);}if(input.workEstimateRecorded===false&&value.remainingMinutes!==0)fail('An unrecorded estimate cannot contain hours.');if(value.approvedOn&&(value.approvedOn.startsWith('0000-')||!/^\d{4}-\d{2}-\d{2}$/.test(value.approvedOn)||!Number.isFinite(Date.parse(value.approvedOn))||new Date(value.approvedOn).toISOString().slice(0,10)!==value.approvedOn))fail('Enter a valid approval date.');if(!d.lifecycles?.[id]&&value.workApproved&&(!value.assessmentComplete||!value.approvedBy||!value.approvedOn))fail('Work approval needs assessment, approver and date.');if(!d.lifecycles?.[id]&&value.fundingExceptionReason&&!(value.clientStopped&&(!old.clientStopped||value.fundingExceptionReason===old.fundingExceptionReason))&&(!value.approvedBy||!value.approvedOn))fail('A funding exception needs approval.');if(value.clientStopped&&!value.onHold)fail('A client stop must place work on hold.');if(value.clientStopped&&!old.clientStopped){value.workApproved=false;value.resumeClientConsent=false;value.approvedBy='';value.approvedOn='';}if(!d.lifecycles?.[id]&&old.clientStopped&&(!value.clientStopped||!value.onHold)&&(!value.resumeClientConsent||!value.approvedBy||!value.approvedOn))fail('Resuming needs client agreement and approval.');if(!Array.isArray(input.fundingContributors)||input.fundingContributors.length>10)fail('Record up to ten contributors.');const seen=new Set();value.fundingContributors=input.fundingContributors.map(x=>{payer(x.type,x.id);integer(x.amountCents,1000000000,1);const key=x.type==='client'?'person:'+find('clients',x.id).personId:x.type+':'+x.id;if(seen.has(key))fail('Record each contributor once.');seen.add(key);return {...x};});value.fundingContributors.sort((a,b)=>(a.type+':'+a.id).localeCompare(b.type+':'+b.id));if(!d.lifecycles?.[id]&&canonical(value.fundingContributors)!==canonical(old.fundingContributors))value.reviewRequired=true;for(const i of old.invoices){const s=i.snapshot,billed=old.invoices.filter(x=>s.billingMode==='nominated'||(x.snapshot.payerType===s.payerType&&x.snapshot.payerId===s.payerId)).reduce((n,x)=>n+x.snapshot.totalCents,0),limit=s.billingMode==='nominated'?value.fundingContributors.reduce((n,x)=>n+x.amountCents,0):value.fundingContributors.find(x=>x.type===s.payerType&&x.id===s.payerId)?.amountCents??0;if((old.fundingContributors.length&&!value.fundingContributors.length)||(value.fundingContributors.length&&billed>limit))fail('Funding cannot be reduced below recorded draft invoices.');}if((input.workEstimateRecorded??true)===old.workEstimateRecorded&&canonical(value)===canonical(Object.fromEntries(Object.keys(operationDefaults).map(k=>[k,old[k]]))))return old;d.operations[id]={...old,...value,workEstimateRecorded:input.workEstimateRecorded??true};bump(p,'Case operations updated',value);return ops(id);}
 if(kind==='projects'&&sub==='notes'&&method==='POST'){const p=find('projects',id),o=ops(id),note={id:crypto.randomUUID(),at:new Date().toISOString(),actor:actorContext?.displayName??'Device demonstration operator',actorAccountId:actorContext?.id??null,actorPersonId:actorContext?.personId??null,actorMode:'device-demo',text:str(input.text,2000,true)};o.notes.unshift(note);d.operations[id]=o;bump(p,'Case note added',{noteId:note.id});return ops(id);}
 if(kind==='projects'&&sub==='invoices'&&!subid&&method==='POST'){const p=find('projects',id);version(p,input.version);const o=ops(id);if(!['deposit','progress','final'].includes(input.milestone)||!['separate','nominated'].includes(input.billingMode)||input.milestoneReached!==true)fail('Confirm a valid billing milestone.');const payerName=payer(input.payerType,input.payerId);if(!Array.isArray(input.lines)||!input.lines.length||input.lines.length>10)fail('Add one to ten invoice lines.');const invoiceFields=invoiceDetails(d,input,{str,integer}),{lines,totalCents}=invoiceFields;if(input.billingMode==='separate'&&!o.fundingContributors.some(x=>x.type===input.payerType&&x.id===input.payerId))fail('Choose a recorded funding contributor.');if(o.invoices.some(i=>i.snapshot.billingMode!==input.billingMode||(input.billingMode==='nominated'&&(i.snapshot.payerId!==input.payerId||i.snapshot.payerType!==input.payerType))))fail('Keep the established billing mode and nominated payer.');const billed=o.invoices.filter(i=>input.billingMode==='nominated'||(i.snapshot.payerId===input.payerId&&i.snapshot.payerType===input.payerType)).reduce((n,i)=>n+i.snapshot.totalCents,0),limit=input.billingMode==='nominated'?o.fundingContributors.reduce((n,x)=>n+x.amountCents,0):o.fundingContributors.find(x=>x.type===input.payerType&&x.id===input.payerId)?.amountCents??0;if(o.fundingContributors.length&&billed+totalCents>limit)fail('Draft invoices exceed the recorded funding contribution.');const pr=project(p),invoice={id:crypto.randomUUID(),number:'TADSA-DRAFT-'+(++d.sequence),at:new Date().toISOString(),snapshot:{...invoiceFields,projectReference:p.reference,projectTitle:p.title,clientName:pr.clientName,payerType:input.payerType,payerId:input.payerId,payerName,milestone:input.milestone,billingMode:input.billingMode,milestoneReached:true,lines,totalCents,currency:'AUD',status:'draft',fundingContributors:structuredClone(o.fundingContributors)}};o.invoices.unshift(invoice);o.workApproved=false;if(!d.lifecycles?.[id])o.reviewRequired=true;d.operations[id]=o;bump(p,'Draft invoice recorded',{invoiceId:invoice.id,totalCents});return ops(id);}
 if(extensionHandler){const result=extensionHandler({d,parts,method,input,query,find,version,bump,project,ops,event,next,payer,str,integer,actorContext,saveContactIdentity,prepareWebsiteReferrer,linkWebsiteReferrer});if(result!==undefined)return result;}
 fail('This device workflow endpoint is not available.',404);
 };
 const result=run();if(replayKey)d.replays[input.requestId]={key:replayKey,result:structuredClone(result)};return result;
}
let extensionHandler=null;
export function installModelExtensions(handler){const previous=extensionHandler;extensionHandler=ctx=>{const result=handler(ctx);return result===undefined?previous?.(ctx):result;};}
