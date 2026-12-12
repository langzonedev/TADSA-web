import {spreadsheetMime} from './spreadsheet-file.js';
import {savedAssessmentReport} from './assessment-pack-model.js';
import {participantNumberPattern} from './profile-details-model.js';
export function configureParticipantNumber(input,saved){
 input.maxLength=30;input.inputMode='numeric';
 input.title='Enter nine digits, or leave this blank.';
 // An older stored number may be retained while changing other project details.
 const setPattern=()=>{if(saved&&input.value===saved)input.removeAttribute('pattern');else input.pattern=participantNumberPattern;};
 input.addEventListener('input',setPattern);setPattern();
}
import {registerDraftSource,trackDraftForm,refreshDraftReview} from './draft-review.js';
let host;
const drafts=new Map();
registerDraftSource('care',()=>[...drafts].map(([key,d])=>({key,pending:Boolean(d.pending)})));
const openSections=new Map();
const baselines=new Map();
const draftValue=d=>JSON.stringify(Object.fromEntries(Object.entries(d).filter(([key])=>!['requestId','version','pending'].includes(key))));
import {attachAddressLookup} from './address-lookup.js';
const editorSaveLabels={location:'Save work location',plan:'Save NDIS reference',payment:'Record receipt',upload:'Upload file',remove:'Remove file','business-settings':'Save invoice settings','backup-create':'Create backup','backup-import':'Import backup'};
function rememberSection(section,key){section.open=openSections.get(key)??false;section.addEventListener('toggle',()=>{openSections.set(key,section.open);if(section.open&&matchMedia('(max-width:800px)').matches){for(const other of section.parentElement?.children??[])if(other!==section&&other.tagName==='DETAILS')other.open=false;}});}
export const configureCare=h=>{host=h;};
export const careHasDrafts=()=>drafts.size>0;
export function renderLockedFinanceStatusDraft(parent,id){
 const key='finance-status/'+id,draft=drafts.get(key);
 if(!draft)return;
 const box=node('section',null,'message warning');box.dataset.draftKey='care:'+key;box.tabIndex=-1;
 box.append(node('h3','Unsaved finance status'),node('p','This record is now read-only. Review your unsaved entries against the saved Finance status above.'));
 const values=node('dl',null,'detail-pairs');
 for(const [label,value] of [['Invoice sent date',draft.invoiceSentOn],['Invoice number',draft.invoiceNumber],['Reimbursement date',draft.reimbursedOn],['Payment number',draft.paymentNumber],['Paid in full',draft.paidInFull==='yes'?'Yes':draft.paidInFull==='no'?'No':''],['Payment status date',draft.paidStatusOn]]){
  const row=node('div');row.append(node('dt',label),node('dd',value||'Not recorded'));values.append(row);
 }
 box.append(values,action('Discard unsaved finance status',()=>{drafts.delete(key);baselines.delete(key);host.refresh();}));parent.append(box);
}
export function renderRetainedReferenceDraft(parent,key){
 const draft=drafts.get(key);if(!draft)return;
 const box=node('section',null,'message warning');box.dataset.draftKey='care:'+key;box.tabIndex=-1;box.append(node('h4','Unsaved reference changes'),node('p',draft.pending?'An earlier save was not confirmed. Compare these entered values with the saved references above before discarding this draft.':'The entered values below are still unsaved. Financial references are now read-only; compare them with the saved references above.'));
 const details=node('dl');for(const [label,value]of [['Entered purchase order reference',draft.purchaseOrder],['Entered External Finance invoice reference',draft.financeInvoiceReference]])details.append(node('dt',label),node('dd',value||'Not recorded'));box.append(details,action('Discard unsaved reference changes',()=>{drafts.delete(key);baselines.delete(key);host.refresh();}));parent.append(box);
}
// A successful note is independent evidence, not a change to the pending decision.
// Advance only when that note is the sole intervening project-version increment.
// Pending/retry payloads and every other mutation retain conflict detection.
export function advanceLifecycleDraftAfterNote(projectId,before,after){
 if(!Number.isSafeInteger(before)||after!==before+1)return;
 for(const [key,draft]of drafts)if(key.startsWith('lifecycle/'+projectId+'/')&&!draft.pending&&draft.version===before)draft.version=after;
}
// An acknowledged hours-only save does not alter the technical-work decision.
// Only advance the local work draft across that one known increment; a retry
// payload or any other intervening write still requires conflict review.
export function advanceWorkDraftAfterHours(projectId,before,after){
 if(!Number.isSafeInteger(before)||after!==before+1)return;
 const draft=drafts.get('lifecycle/'+projectId+'/work');
 if(draft&&!draft.pending&&draft.version===before)draft.version=after;
}

export const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
export const action=(text,fn)=>{const b=node('button',text,'secondary');b.type='button';b.onclick=fn;return b;};
export const link=(text,hash)=>{const a=node('a',text,'button secondary');a.href='#'+hash;return a;};
export const notice=(text,error=false)=>{const p=node('p',text,error?'message error':'message');p.setAttribute('role',error?'alert':'status');return p;};
export async function request(path,method='GET',body){const r=await fetch('/api/'+path,{method,...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{}),...(method==='GET'?{signal:AbortSignal.timeout(12000)}:{})});const data=await r.json();if(!r.ok){const e=Error(data.error);e.status=r.status;e.code=data.code;e.candidates=data.candidates;throw e;}return data;}
export function field(parent,label,d,key,type='text',options){const l=node('label',null,'workflow-field');l.append(node('span',label,'field-label'));const n=node(options?'select':type==='textarea'?'textarea':'input');n.setAttribute('aria-label',label);if(options){for(const[value,text]of options){const o=node('option',text);o.value=value;n.append(o);}}else if(type!=='textarea')n.type=type;if(type==='checkbox'){n.checked=Boolean(d[key]);l.className='checkbox';}else n.value=d[key]??'';if(type==='text')n.maxLength=200;if(type==='textarea'){n.rows=3;n.maxLength=500;}n.addEventListener(options||type==='checkbox'?'change':'input',()=>d[key]=type==='checkbox'?n.checked:n.value);l.append(n);parent.append(l);return n;}
export function editor(parent,key,initial,title,fields,path,method,payload,options={}){
 const refreshForm=async()=>{const control=await host.refresh(form);control?.focus({preventScroll:true});};
 const d=drafts.get(key)??{...initial,requestId:crypto.randomUUID()},box=node('section',null,'panel workflow-panel'),form=node('form',null,'form-grid');if(title)box.append(node('h2',title));box.append(form);parent.append(box);fields(form,d);trackDraftForm(form,'care',key,{label:title||options.saveLabel||editorSaveLabels[key.split('/')[0]],...options.draftReview});if(!drafts.has(key))baselines.set(key,draftValue(d));const feedback=node('div'),buttons=node('div',null,'actions'),save=node('button','Save','primary');save.type='submit';const discard=action('Discard unsaved changes',()=>{drafts.delete(key);baselines.delete(key);refreshForm();});buttons.append(save,discard);form.append(feedback,buttons);const remember=()=>{if(d.pending||draftValue(d)!==baselines.get(key))drafts.set(key,d);else drafts.delete(key);refreshDraftReview();};form.addEventListener('input',remember);form.addEventListener('change',remember);
 save.dataset.label=options.saveLabel??editorSaveLabels[key.split('/')[0]]??'Save';
 const disabledBeforeSave=new Map();
 const lock=()=>{form.querySelectorAll('input,select,textarea,button').forEach(n=>{if(d.pending){if(!disabledBeforeSave.has(n))disabledBeforeSave.set(n,n.disabled);n.disabled=n!==save;}else if(disabledBeforeSave.has(n)){n.disabled=disabledBeforeSave.get(n);disabledBeforeSave.delete(n);}});form.querySelectorAll('.record-picker').forEach(n=>n.recordPicker?.setDisabled(Boolean(d.pending)));save.textContent=d.pending?'Retry save safely':(save.dataset.label||'Save');};lock();
 form.onsubmit=async e=>{
  e.preventDefault();if(host.isSaving())return;
  const workspace=form.closest('main'),wasInert=workspace?.inert??false;let refreshed=false,refreshedControl;
  if(workspace){workspace.inert=true;workspace.setAttribute('aria-busy','true');}
  host.setSaving(true);form.querySelectorAll('input,select,textarea,button').forEach(n=>{if(!disabledBeforeSave.has(n))disabledBeforeSave.set(n,n.disabled);n.disabled=true;});form.querySelectorAll('.record-picker').forEach(n=>n.recordPicker?.setDisabled(true));
  try{
   d.pending??=await payload(d);remember();feedback.replaceChildren(notice('Saving…'));
   await request(path,method,d.pending);window.dispatchEvent(new Event('tadsa-saved'));drafts.delete(key);baselines.delete(key);options.onSaved?.();
   host.setSaving(false);refreshedControl=await host.refresh(form);refreshed=true;
  }catch(error){
   if(error.status){d.pending=null;d.requestId=crypto.randomUUID();}
   feedback.replaceChildren(notice(error.message||'Save not confirmed. Retry safely.',true));
   if(error.status===401)feedback.append(action('Sign in and keep draft',()=>host.refresh()));
   if(error.code==='DUPLICATE_CANDIDATE'&&options.onDuplicate){
    for(const match of error.candidates??[])feedback.append(node('p',[match.name,match.email,match.phone].filter(Boolean).join(' · ')));
    feedback.append(action('Confirm these details belong to this person',()=>{options.onDuplicate(d);form.requestSubmit();}));
   }else if(error.status===409){
    let review;try{review=await options.reviewConflict?.(d);}catch{/* Keep the draft if the latest record cannot be read. */}
    if(review){
     feedback.append(notice(review.message));
     if(review.comparison?.length){const comparison=node('dl',null,'conflict-comparison');for(const [label,value]of review.comparison)comparison.append(node('dt',label),node('dd',value));feedback.append(comparison);}
     if(review.canKeep!==false)feedback.append(action(options.reviewLabel??'Review latest project and keep draft',async()=>{
      d.version=review.version;options.onAcceptReview?.(d,review);d.requestId=crypto.randomUUID();remember();await refreshForm();
     }));
     else feedback.append(action('Discard this draft and load latest workflow',()=>{drafts.delete(key);baselines.delete(key);refreshForm();}));
    }
    else feedback.append(notice('Discard this draft to load the latest saved version, then reapply your change.'));
   }
  }finally{
   refreshDraftReview();
   host.setSaving(false);if(workspace){workspace.inert=wasInert;workspace.removeAttribute('aria-busy');}lock();
   if(!wasInert){if(refreshed)(refreshedControl??workspace)?.focus({preventScroll:true});else save.focus({preventScroll:true});}
  }
 };
 return {form,d,box};
}
const dollars=c=>new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD'}).format((c||0)/100);
export async function downloadProjectFile(projectId,fileId,name){
 const response=await fetch(`/api/projects/${projectId}/attachments/${fileId}/download`);
 if(!response.ok)throw Error('Could not download '+name+'.');
 downloadBlob(await response.blob(),name);
}
export function downloadBlob(blob,name){
 const url=URL.createObjectURL(blob),a=node('a');a.href=url;a.download=name;
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);
}
export async function renderProjectCare(view,id,summaryTarget=view,context={}){
 const [plan,attachments,ops,options,location,approvers,project,lifecycle]=await Promise.all([context.plan??request(`projects/${id}/work-plan`),request(`projects/${id}/attachments`),context.ops??request(`projects/${id}/operations`),request('availability-options'),context.location??request(`projects/${id}/location`),request('approvers'),context.project??request(`projects/${id}`),context.lifecycle??request(`projects/${id}/lifecycle`)]);
 const closed=project.status==='closed'||Boolean(lifecycle.state?.closed),cancelled=Boolean(lifecycle.state?.cancellation)||project.status==='cancelled',finalised=Boolean(lifecycle.state?.financeFinalisation);
 const summaryText=closed?'This project is closed. Saved costs remain available for review.':cancelled?(finalised?'This project is cancelled and Finance is finalised. Review the guided workflow to complete closure.':(lifecycle.managed?'This project is cancelled. Work remains stopped; review the guided workflow for financial resolution and closure.':'This historical project is cancelled. Work remains stopped; review its history and Details for financial resolution and closure.')):finalised?'Finance is finalised. Review the guided workflow to complete closure.':lifecycle.state?.financeHandoff?'Cost summary is with Finance. Review Finance’s final confirmation before closing this project.':plan.workGate.allowed?'Recorded workflow checks are clear. Review the current project stage before work begins.':plan.workGate.reasons.join(' ');
 const summary=node('section',null,'panel care-summary');summary.append(node('h2',closed?'Saved project costs':plan.lifecycleManaged?'Project costs':plan.assessmentFree?'Free assessment':'Before work begins'),notice(summaryText),node('p',`Labour: ${dollars(plan.labourRateCents)}/hour · Actual ${dollars(plan.actualLabourCents)} · Estimated remaining ${plan.workEstimateRecorded?dollars(plan.remainingLabourCents):'Not recorded'}`));const locationText=[location.address,location.suburb,location.postcode].filter(Boolean).join(', ');if(locationText)summary.append(node('p','Location: '+locationText));if(locationText&&document.documentElement.dataset.hostedStaging!=='true'){const map=node('a','Open location in maps','button secondary');map.href='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(locationText);map.target='_blank';map.rel='noopener noreferrer';summary.append(map);}summary.querySelector('.message').classList.toggle('warning',cancelled||!closed&&!finalised&&!plan.workGate.allowed);summary.classList.add('compact-care-summary');summary.append(link('Hours, funding & draft invoices','operations/'+id));view.append(summary);
 const locationSection=node('details',null,'care-details');locationSection.append(node('summary','Work location'));rememberSection(locationSection,id+'/location');view.append(locationSection);
 editor(locationSection,'location/'+id,location,'Work location',(form,d)=>{form.classList.add('project-location-form');const address=field(form,'Work location / address',d,'address');address.maxLength=500;const locality=node('div',null,'project-location-fields');form.append(locality);const suburb=field(locality,'Suburb or town',d,'suburb');const postcode=field(locality,'Postcode',d,'postcode');postcode.inputMode='numeric';postcode.maxLength=4;attachAddressLookup(address,{draft:d,geoField:'geocode',fields:{street:'address',suburb:'suburb',postcode:'postcode',keys:['address','suburb','postcode'],elements:{address,suburb,postcode}}});field(locality,'Service area',d,'serviceArea','text',[['','Not specified'],...[...options.serviceAreas].sort((a,b)=>a.label.localeCompare(b.label,'en-AU')).map(a=>[a.id,a.label])]);form.append(node('p','Select and save a suggested address to compare technician proximity in Team. Manual entry remains available.','field-help'));},`projects/${id}/location`,'PUT',d=>Object.fromEntries(['requestId','version','address','suburb','postcode','serviceArea','geocode'].map(k=>[k,d[k]??(k==='geocode'?null:d[k])])));
 const details=node('details',null,'care-details');details.append(node('summary','NDIS reference'));rememberSection(details,id+'/ndis');view.append(details);
 editor(details,'plan/'+id,plan,'NDIS reference',(form,d)=>{form.classList.add('project-ndis-form');field(form,'NDIS funded project',d,'ndisApplicable','checkbox');configureParticipantNumber(field(form,'National Disability Insurance Scheme (NDIS) participant number',d,'ndisNumber'),plan.ndisNumber);form.append(node('p','Enter nine digits, or leave the number blank. The externally issued client number is shared across their projects. The client or advocate manages their NDIS budget. TADSA records Finance clearance; it does not approve NDIS funding.','field-help'));},`projects/${id}/work-plan`,'PUT',d=>{const data=Object.fromEntries(['requestId','version','clientNdisVersion','location','serviceArea','ndisApplicable','ndisNumber','ndisApproved','ndisApprovedBy','ndisApprovedOn'].map(k=>[k,d[k]]));if(!d.ndisApplicable||d.ndisNumber!==plan.ndisNumber){data.ndisApproved=false;data.ndisApprovedBy='';data.ndisApprovedOn='';}return data;});
 const payments=node('details',null,'care-details');payments.append(node('summary','Invoices and payment received'));rememberSection(payments,id+'/payments');payments.append(node('p','Record receipt after checking payment. This does not charge a card or connect to a bank. For guided projects, Finance clearance is recorded in the project workflow using the external confirmation. Draft invoice records here do not replace Finance’s accounting system.'));view.append(payments);
 if(project.status==='closed')payments.append(notice(plan.lifecycleManaged?'This project is closed. Reopen it through the guided workflow before recording a receipt.':'This historical project is closed. Review its status in Details before recording a receipt.'));
 if(!ops.invoices.length&&project.status!=='closed')payments.append(link('Create a draft invoice','operations/'+id+'/invoices'));
 for(const invoice of ops.invoices){const i={...invoice,...invoice.snapshot},received=(plan.payments||[]).filter(p=>p.invoiceId===invoice.id).reduce((n,p)=>n+p.amountCents,0);const box=node('section',null,'panel');box.append(node('h3',i.number),node('p',`Invoice ${dollars(i.totalCents)} · Received ${dollars(received)} · Outstanding ${dollars(i.totalCents-received)}`));payments.append(box);if(received>=i.totalCents||project.status==='closed')continue;editor(box,'payment/'+invoice.id,{version:plan.version,amount:((i.totalCents-received)/100).toFixed(2),receivedOn:new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Adelaide'}).format(new Date()),reference:''},'Record payment',(f,d)=>{field(f,'Payment amount ($ AUD)',d,'amount').inputMode='decimal';field(f,'Payment received on',d,'receivedOn','date').required=true;field(f,'Payment reference',d,'reference').required=true;},`projects/${id}/invoices/${invoice.id}/payments`,'POST',d=>{if(!/^\d+(\.\d{1,2})?$/.test(d.amount))throw Error('Enter a dollar amount with up to two decimal places.');return {requestId:d.requestId,version:d.version,amountCents:Math.round(Number(d.amount)*100),receivedOn:d.receivedOn,reference:d.reference};});}
 const files=node('section',null,'project-files'),fileHeading=node('h2','Project files');fileHeading.tabIndex=-1;files.append(fileHeading,node('p',`Images and documents · ${attachments.items.length} of ${attachments.maxFiles} files · up to ${Math.floor(attachments.maxBytes/1024/1024)} MB per file.`,'field-help'));view.append(files);
 for(const file of attachments.items){
  const row=node('div',null,'file-row'),feedback=node('div');
  const revisions=(lifecycle.state?.costReturns??[]).filter(item=>item.sourceFileId===file.id).map(item=>item.version);
  row.append(node('span',file.name+' · '+Math.ceil(file.size/1024)+' KB'));
  if(revisions.length)row.append(node('span','Original technician return · revision '+revisions.join(', '),'field-help'));
  row.append(action('Download',async()=>{try{await downloadProjectFile(id,file.id,file.name);}catch(e){feedback.replaceChildren(notice(e.message,true));}}));
  const assessmentPacks=lifecycle.state?.history?.filter(e=>e.action==='assessmentPackPrepared')??[];
  const packIndex=assessmentPacks.findIndex(e=>e.data.requestFileId===file.id||e.data.reportFileId===file.id);
  if(packIndex>=0){
   const pack=assessmentPacks[packIndex].data;
   const role=pack.requestFileId===file.id?'technician cover note':savedAssessmentReport(pack,file).label;
   row.append(node('span','Assessment documents · set '+(packIndex+1)+' · '+role,'field-help'));
  }
  if(!revisions.length&&packIndex<0){
   const removal=node('details');removal.append(node('summary','Remove file'));
   editor(removal,'remove/'+file.id,{version:file.version},null,(f)=>f.append(node('p','Remove '+file.name+' from this project?')),`projects/${id}/attachments/${file.id}/remove`,'POST',d=>({requestId:d.requestId,version:d.version}));
   row.append(removal);
  }
  row.append(feedback);files.append(row);
 }
 editor(files,'upload/'+id,{},'Add image or document',(form,d)=>{const f=field(form,'Choose file (PNG, JPEG, PDF, DOCX or XLSX)',{},'file','file');f.accept='.png,.jpg,.jpeg,.pdf,.docx,.xlsx';f.required=!d.pending&&!d.file;if(d.file)form.append(node('p','Selected file: '+d.file.name));f.onchange=()=>{d.file=f.files[0];};},`projects/${id}/attachments`,'POST',async d=>{if(!d.file)throw Error('Choose a file first.');if(d.file.size>attachments.maxBytes)throw Error('File exceeds the 10 MB limit.');const file=d.file,extension=file.name.split('.').pop().toLowerCase(),mime=({xlsx:spreadsheetMime,pdf:'application/pdf',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}[extension])||file.type;const dataBase64=await readFileBase64(file);return {requestId:d.requestId,name:file.name,mime,dataBase64};});
}

export function readFileBase64(file){
 return new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(String(reader.result).split(',')[1]);
  reader.onerror=reader.onabort=()=>reject(Error('The selected file could not be read. Choose it again and retry.'));
  reader.readAsDataURL(file);
 });
}
