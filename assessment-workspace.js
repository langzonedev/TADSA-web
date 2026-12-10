import {showMail} from './mail-draft.js';
import {node,action,field,editor,link,notice,request,downloadProjectFile} from './project-care.js';
import {assessmentRequestDocument,assertStableDocumentSnapshot} from './finance-pack.js';
import {assessmentWordFile,requestParagraphs} from './assessment-word.js';
import {assessmentExcelFile} from './assessment-excel.js';
import {freedomWheelsPeople,freedomWheelsAssessmentFile} from './freedom-wheels-assessment.js';
import {projectMatchLocation} from './technician-location-model.js';
import {referralAssessmentInstructions} from './website-referral.js';
import {residentialAddressText} from './client-address.js';

const defaultInstructions='Where the referrer is arranging the visit, they will contact you to agree a time. Otherwise, confirm arrangements with the project manager. Please record your findings, risks and estimates in the assessment report and return it to the project manager.';
const singleEmail=value=>typeof value==='string'&&value.length<=254&&/^[^\s@<>,;?&#]+@[^\s@<>,;?&#]+\.[^\s@<>,;?&#]+$/.test(value);
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Adelaide'}).format(new Date());
const held=current=>current.workGate?.reasons?.some(reason=>/hold|stop/i.test(reason));

async function readContext(id,includeFitting=false){
 const project=await request('projects/'+id);
 const context=await Promise.all([project,request('projects/'+id+'/lifecycle'),request('clients/'+project.clientId),request('projects/'+id+'/admin-details'),request('projects/'+id+'/location'),request('business-settings')]);
 if(includeFitting){
  if(context[3].programme!=='FW')throw Error('The project programme changed. Reopen the assessment and review the report form.');
  context.push(await freedomWheelsPeople(project,context[2],request));
 }
 return context;
}
function documentContent(context,instructions){
 const [project,current,client,details,location,business]=context;
 const target=projectMatchLocation({location:location.address,suburb:location.suburb,postcode:location.postcode,geocode:location.geocode},client.details);
 const visit=target.source==='client-residential'?residentialAddressText(client.details):[target.address,target.suburb,target.postcode&&!String(target.address).includes(target.postcode)?target.postcode:''].filter(Boolean).join(', ');
 const html=assessmentRequestDocument(project,current,client,{...details,assessmentInstructions:instructions,assessmentVisitAddress:visit},{business});
 const team=project.relationships.filter(r=>r.role==='Technician').map(r=>r.name).join(', ');
 return {requestRows:requestParagraphs(html),reportDetails:{reference:String(project.reference),title:project.title,
  client:client.person?.name||project.clientName,technicians:team||'To be confirmed',visit:visit||'Visit address to be confirmed',work:project.summary||'To be confirmed'}};
}
function previewRows(panel,rows,close){
 const back=action('Back to assessment',close);panel.replaceChildren(back);
 for(const [kind,label,value] of rows){
  if(kind==='fact'){const row=node('p');row.append(node('strong',label+'  '),document.createTextNode(value||'Not recorded'));panel.append(row);}
  else panel.append(node(kind==='title'?'h3':kind==='heading'?'h4':'p',label));
 }
 panel.append(action('Back to assessment',close));panel.hidden=false;back.focus();
}

function renderPreparation(parent,project,current,admin,templates,files){
 const path='projects/'+project.id,pack=current.state.assessmentPack;
 const latest=templates.items[0];
 const isFW=admin.programme==='FW',savedReport=files.items.find(file=>file.id===pack?.reportFileId);
 const initial={version:current.version,instructions:admin.assessmentInstructions||pack?.instructions||referralAssessmentInstructions(admin.websiteReferral?.answers)||defaultInstructions,
  reportTemplateRevision:latest&&pack?.reportTemplateRevision?String(latest.revision):isFW&&!savedReport?.name.toLowerCase().endsWith('.xlsx')?'fw':'0'};
 const preview=node('article',null,'panel assessment-preview');preview.hidden=true;
 let previewContext;
 editor(parent,'assessment-pack/'+project.id,initial,'Prepare the assessment documents',(form,d)=>{
  if(pack)form.append(node('p','Save revised instructions to create a new document set. Record sending again when you send the new files.','field-help'));
  const instructions=field(form,'Instructions to the technical member',d,'instructions','textarea');instructions.required=true;instructions.maxLength=2000;
  const choices=[['0','CRM Excel report · filled in with this client and project']];
  if(isFW)choices.unshift(['fw','Freedom Wheels clinic assessment · editable Word form']);
  if(latest)choices.push([String(latest.revision),latest.name+' · TADSA blank, revision '+latest.revision]);
  field(form,'Report form to send',d,'reportTemplateRevision','text',choices);
  form.append(node('p',(isFW?'The Freedom Wheels form includes the clinic details and bike or trike fitting options. ':'')+'The Excel report includes the work and estimate sections.'+(latest?' TADSA’s uploaded blank is supplied as saved.':''),'field-help'));
  if(admin.documentFolderUrl){const a=node('a','Open project SharePoint folder');a.href=admin.documentFolderUrl;a.target='_blank';a.rel='noopener noreferrer';form.append(a);}
  let previewAttempt=0;
  instructions.addEventListener('input',()=>{previewAttempt++;preview.hidden=true;});
  const message=node('div');const view=action('Preview assessment request',async()=>{
   const attempt=++previewAttempt;
   try{if(!instructions.reportValidity())return;const before=await readContext(project.id);
    if(attempt!==previewAttempt||!form.isConnected)return;
    assertStableDocumentSnapshot(before,before);
    const content=documentContent(before,d.instructions);previewContext=before;
    previewRows(preview,content.requestRows,()=>{preview.hidden=true;view.focus();});message.replaceChildren();
   }catch(error){if(attempt===previewAttempt)message.replaceChildren(notice(error.message,true));}
  });
  form.append(view,message,preview);
 },path+'/assessment-pack','POST',async d=>{
  const fitting=d.reportTemplateRevision==='fw',before=await readContext(project.id,fitting),{requestRows,reportDetails}=documentContent(before,d.instructions);
  if(previewContext&&JSON.stringify(previewContext)!==JSON.stringify(before.slice(0,6)))throw Error('Project or client details changed since the preview. Preview the assessment request again before saving.');
  const reference=String(project.reference).replace(/[^a-zA-Z\d_-]/g,'_');
  const reportTemplateRevision=fitting?0:Number(d.reportTemplateRevision);
  const [requestFile,reportFile]=await Promise.all([assessmentWordFile(reference+'-assessment-request.docx',requestRows),
   fitting?freedomWheelsAssessmentFile(reference+'-freedom-wheels-assessment.docx',before[0],before[2],before[3].freedomWheels??{},before[6]):
    reportTemplateRevision===0?assessmentExcelFile(reference+'-assessment-report.xlsx',reportDetails):null]);
  assertStableDocumentSnapshot(before,await readContext(project.id,fitting));
  return {requestId:d.requestId,version:d.version,instructions:d.instructions,reportTemplateRevision,requestFile,reportFile};
 },{saveLabel:'Save assessment documents to Project files',async reviewConflict(){
  const latest=await request(path+'/lifecycle');
  return {version:latest.version,canKeep:false,message:'The project or report template changed. Review the latest saved documents and instructions before preparing a new copy.'};
 }});
}

function arrangingContacts(project,client){
 const contacts=new Map();
 for(const item of project.relationships.filter(r=>['Contact','Carer','OT','Occupational therapist','Allied-health contact','Referrer'].includes(r.role))){
  contacts.set(item.type+'/'+item.id,item);
 }
 for(const c of client.contacts||[]){
  const key='person/'+c.personId;
  if(c.personId&&!contacts.has(key))contacts.set(key,{id:c.personId,type:'person',name:c.name,role:c.relationshipLabel||c.role});
 }
 return [...contacts.values()];
}

function recipientFields(parent,label,choices,preferred=''){
 const values={selected:preferred,email:''},key=r=>r.type+'/'+r.id;
 const labelFor=r=>r.name+(r.role?' · '+r.role:'')+(choices.some(other=>key(other)!==key(r)&&other.name===r.name&&other.role===r.role)?' · '+r.id:'');
 const choose=field(parent,label,values,'selected','text',[['','Choose a contact'],...choices.map(r=>[key(r),labelFor(r)])]);
 const email=field(parent,label+' email',values,'email','email');email.maxLength=254;let revision=0,directory;
 const load=async()=>{
  const ticket=++revision,selected=choices.find(r=>key(r)===choose.value);directory=null;email.value=values.email='';email.disabled=Boolean(selected);
  if(!selected)return;
  try{const record=await request((selected.type==='organisation'?'organisations/':'people/')+selected.id);
   if(ticket===revision){directory={name:record.name,email:record.email||''};email.value=values.email=directory.email;choose.selectedOptions[0].textContent=labelFor({...selected,name:record.name});}
  }catch{ /* The next action reports that the directory record needs another lookup. */ }
  finally{if(ticket===revision)email.disabled=false;}
 };
 choose.addEventListener('change',load);void load();
 return {choose,email,read(){const selected=choices.find(r=>key(r)===choose.value);if(!selected)throw Error('Choose the '+label.toLowerCase()+'.');
  if(!directory)throw Error('Select the '+label.toLowerCase()+' again to load their directory details.');
  if(email.disabled||!singleEmail(email.value.trim()))throw Error('Check the email address for '+selected.name+'.');
  return {...selected,name:directory.name,email:email.value.trim(),directoryEmail:directory.email};
 }};
}

function assessmentDisclosure(label){
 const details=node('details',null,'care-details workflow-disclosure');
 details.append(node('summary',label));
 return details;
}

function renderDispatch(parent,support,project,current,client,files,options){
 const state=current.state,pack=state.assessmentPack;if(!pack)return;
 const requestFile=files.items.find(f=>f.id===pack.requestFileId),reportFile=files.items.find(f=>f.id===pack.reportFileId);
 const alreadySent=state.assessmentDispatch?.requestFileId===pack.requestFileId;
 const box=alreadySent?assessmentDisclosure('Review sent documents and technician email'):node('section',null,'workflow-dispatch');
 if(alreadySent)parent.append(node('p','Assessment request recorded as sent to '+state.assessmentDispatch.technicianName+' on '+state.assessmentDispatch.sentOn+'.'));
 else box.append(node('h3','Send the assessment documents'));
 parent.append(box);
 if(options.openFiles)support.append(action('Open Project files',options.openProjectFiles||options.openFiles));
 if(!requestFile||!reportFile){
  parent.prepend(notice('One of the recorded files is unavailable. Check Project files before sending.',true));
  if(options.openFiles)support.open=true;
  return;
 }
 const feedback=node('div'),bar=node('div',null,'actions');
 const fileButton=(label,file)=>action(label,async()=>{try{await downloadProjectFile(project.id,file.id,file.name);}catch(e){feedback.replaceChildren(notice(e.message,true));}});
 bar.append(fileButton('Download assessment request',requestFile),fileButton('Download assessment report form',reportFile));
 box.append(node('p','Download both files to attach to the technician’s email.'),bar,feedback);
 if(pack.reportTemplateRevision===0&&reportFile.name.toLowerCase().endsWith('.docx')&&!reportFile.name.toLowerCase().endsWith('-freedom-wheels-assessment.docx')&&!held(current))box.append(node('p','This saved pack has the earlier Word report. Saving a new pack creates the selected report and requires a new send confirmation.','field-help'));
 if(held(current))return;
 const team=project.relationships.filter(r=>r.role==='Technician'&&r.type==='person');
 if(!team.length){box.append(link('Assign a technician to prepare the emails','coordination/'+project.id));return;}
 const tech=recipientFields(box,'Assigned technician',team,project.coordination.technicianId?'person/'+project.coordination.technicianId:team.length===1?'person/'+team[0].id:'');
 let techDraft=0,contactDraft=0;
 const mail=node('div');
 const prepareEmail=action('Prepare technician email',async()=>{const ticket=++techDraft;try{
  const person=tech.read();await checkCurrent(person);if(ticket!==techDraft)return;
  const nextStep='Attach the request and report form before sending.'+(alreadySent?'':' Then record the send below.');
  showMail(mail,person.email,'Assessment request · TADSA '+project.reference,'Hi '+person.name+',\n\nPlease see the attached assessment request and report form for project '+project.reference+'. Please complete the report after the visit and return it to the project manager.\n\nThanks',nextStep,()=>checkCurrent(person),()=>ticket===techDraft,'assessment',prepareEmail);
 }catch(e){if(ticket===techDraft)mail.replaceChildren(notice(e.message,true));}});
 if(!alreadySent){
  prepareEmail.dataset.actionStyle='primary';
  prepareEmail.classList.add('prepare-technician-email');
 }
 box.append(prepareEmail,mail);
 let confirmation;
 if(!alreadySent){
  const recordSend=assessmentDisclosure('Record sending to the technician');
  box.append(recordSend);
  editor(recordSend,'assessment-send/'+project.id+'/'+pack.requestFileId,{version:current.version,sentOn:today(),confirmed:false},null,(form,d)=>{
   field(form,'Assessment request sent date',d,'sentOn','date').required=true;
   if(!d.pending)d.confirmed=false;
   confirmation=field(form,'I sent the request and report form to the selected technician',d,'confirmed','checkbox');confirmation.required=true;
   if(d.pending){tech.choose.disabled=true;tech.email.disabled=true;form.append(node('p','Retry the recorded send to '+d.pending.data.technicianName+' at '+d.pending.data.technicianEmail+'.'));}
  },'projects/'+project.id+'/lifecycle','PUT',async d=>{if(!d.confirmed)throw Error('Confirm the documents have been sent.');const ticket=techDraft,p=tech.read();await checkCurrent(p);if(ticket!==techDraft||!d.confirmed)throw Error('Review the selected technician and confirm sending again.');
   return {requestId:d.requestId,version:d.version,action:'assessmentRequestSent',data:{sentOn:d.sentOn,technicianId:p.id,technicianName:p.name,technicianEmail:p.email,requestFileId:pack.requestFileId,reportFileId:pack.reportFileId}};
  },{saveLabel:'Record assessment request sent'});
 }
 const visitDraft=node('div');
 const clearPreviews=()=>{mail.replaceChildren();visitDraft.replaceChildren();if(confirmation?.checked){confirmation.checked=false;confirmation.dispatchEvent(new Event('change',{bubbles:true}));}};
 const resetRecipient=()=>{techDraft++;contactDraft++;clearPreviews();};
 tech.choose.addEventListener('change',resetRecipient);tech.email.addEventListener('input',resetRecipient);
 const arrange=node('section',null,'workflow-visit');support.append(arrange);arrange.append(node('h3','Ask a contact to arrange the visit'));
 const contacts=arrangingContacts(project,client);
 if(!contacts.length){arrange.append(node('p','Link the referrer or arranging contact to the project or client to prepare their email.'));if(options.openContacts)arrange.append(action('Open project contacts',options.openContacts));return;}
 const ref=recipientFields(arrange,'Arranging contact',contacts);
 const resetContact=()=>{contactDraft++;visitDraft.replaceChildren();};
 ref.choose.addEventListener('change',resetContact);ref.email.addEventListener('input',resetContact);
 arrange.append(action('Prepare visit arrangement email',async event=>{const invoker=event?.currentTarget,ticket=++contactDraft;try{
  const person=tech.read(),recipient=ref.read();await checkCurrent(person,recipient);if(ticket!==contactDraft)return;
  showMail(visitDraft,recipient.email,'Arrange an assessment visit · TADSA '+project.reference,'Hi '+recipient.name+',\n\nCould you please contact '+person.name+' ('+person.email+') to arrange a mutually suitable time with the client for the assessment visit for TADSA project '+project.reference+'?\n\nThanks','Send the visit arrangement from your mailbox.',()=>checkCurrent(person,recipient),()=>ticket===contactDraft,'assessment',invoker);
 }catch(e){if(ticket===contactDraft)visitDraft.replaceChildren(notice(e.message,true));}}),visitDraft);
 async function checkCurrent(person,recipient){
  const originalTech=techDraft,originalContact=contactDraft;
  const verifyAddress=async target=>{
   const entry=await request((target.type==='organisation'?'organisations/':'people/')+target.id);
   if(entry.name!==target.name||(entry.email||'')!==target.directoryEmail)throw Error('Directory contact details changed. Select the recipient again and review their name and email address.');
  };
  try{
   const [fresh,workflow,freshClient]=await Promise.all([request('projects/'+project.id),request('projects/'+project.id+'/lifecycle'),request('clients/'+project.clientId),verifyAddress(person),...(recipient?[verifyAddress(recipient)]:[])]);
   if(fresh.version!==current.version||workflow.state?.assessmentPack?.requestFileId!==pack.requestFileId||workflow.state?.stage!=='assessment'||held(workflow)||
    !fresh.relationships.some(r=>r.role==='Technician'&&r.id===person.id)||recipient&&!arrangingContacts(fresh,freshClient).some(c=>c.id===recipient.id&&c.type===recipient.type))throw Error('The project or its contacts have changed. Reopen the assessment before preparing an email.');
  }catch(error){
   if(originalTech===techDraft&&(!recipient||originalContact===contactDraft))clearPreviews();
   throw error;
  }
 }
}

export async function renderAssessmentWorkspace(parent,project,current,options={}){
 const slot=node('div',null,'assessment-workspace');parent.append(slot);
 try{
  const [client,admin,templates,files]=await Promise.all([request('clients/'+project.clientId),options.adminDetails??request('projects/'+project.id+'/admin-details'),request('assessment-templates'),request('projects/'+project.id+'/attachments')]);
  if(held(current))slot.append(notice('Resume the assessment before preparing documents or recording dispatch.'));
  if(!current.state.assessmentPack){
   if(!held(current))renderPreparation(slot,project,current,admin,templates,files);
   return;
  }
  const support=assessmentDisclosure(held(current)?'Project files':'Amend documents or arrange the visit');
  support.classList.add('workflow-supporting-actions');
  renderDispatch(slot,support,project,current,client,files,options);
  if(!held(current))renderPreparation(support,project,current,admin,templates,files);
  if(support.children.length>1)slot.append(support);
 }catch(e){slot.append(notice('The assessment documents could not be loaded. '+e.message,true));}
}
