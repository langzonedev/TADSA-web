import {adminSections} from './admin-sections.js';
import {registerDraftSource,trackDraftForm,refreshDraftReview,baselineDraft,draftChanged} from './draft-review.js';
import {createRecordPicker} from './record-picker.js';
import {requestInlineConfirmation} from './inline-confirmation.js';
import {advanceLifecycleDraftAfterNote,advanceWorkDraftAfterHours} from './project-care.js';
import {projectLifecycleStatus} from './lifecycle-model.js';
import {fieldLabel,formatValue} from './record-values.js';
import {renderSavedDocumentDownloads,renderFinancePack,projectDocumentAvailability,usesTeamCostSummary} from './finance-pack.js';
import {residentialAddressText} from './client-address.js';
import {attachAddressLookup} from './address-lookup.js';
let host;
const drafts=new Map();
registerDraftSource('operations',()=>[...drafts].filter(([,d])=>draftChanged(d)).map(([key,d])=>({key,pending:Boolean(d.pending)})));
export const configureOperations=h=>{host=h;};
export const operationsHaveDrafts=()=>[...drafts.values()].some(draftChanged);
const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const link=(text,hash)=>{const a=node('a',text,'button secondary');a.href='#'+hash;return a;};
const button=(text,fn)=>{const b=node('button',text,'secondary');b.type='button';b.onclick=fn;return b;};
async function api(path,method='GET',body){const r=await fetch('/api/'+path,{method,...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(12000)});const data=await r.json();if(!r.ok){const e=Error(data.error);e.status=r.status;throw e;}return data;}
const notice=(text,error=false)=>{const n=node('p',text,error?'message error':'message');n.setAttribute('role',error?'alert':'status');return n;};
function input(parent,label,d,key,type='text'){const l=node('label',null,'workflow-field');l.append(node('span',label,'field-label'));const n=node(type==='textarea'?'textarea':'input');if(type!=='textarea')n.type=type;n.setAttribute('aria-label',label);n.value=d[key]??'';if(type==='number'){n.min='0';n.step='1';}if(type==='textarea'){n.rows=3;n.maxLength=2000;}else if(type==='text')n.maxLength=200;n.oninput=()=>{d[key]=n.value;};l.append(n);parent.append(l);return n;}
function select(parent,label,d,key,values){const l=node('label',null,'workflow-field');l.append(node('span',label,'field-label'));const n=node('select');n.setAttribute('aria-label',label);for(const[v,t]of values){const o=node('option',t);o.value=v;n.append(o);}n.value=d[key]??'';n.onchange=()=>d[key]=n.value;l.append(n);parent.append(l);return n;}
function check(parent,label,d,key){const l=node('label',null,'checkbox'),n=node('input');n.type='checkbox';n.checked=d[key];n.onchange=()=>d[key]=n.checked;l.append(n,node('span',label));parent.append(l);}
// Prefer one selectable record for the project client's underlying person. Existing
// saved aliases remain selectable so historic contributions and invoice matching keep their IDs.
export function payerChoices(project,people,organisations,clients,retained=[]){
 const client=clients.find(c=>c.id===project.clientId),personId=client?.personId??client?.person?.id;
 const person=people.find(p=>p.id===personId||p.clientId===project.clientId);
 const clientKey='client:'+project.clientId,personKey=person?'person:'+person.id:null;
 const keepPerson=personKey&&retained.includes(personKey),keepClient=retained.includes(clientKey);
 const choices=keepPerson&&!keepClient?[[personKey,person.name+' (client; saved person record)']]:[[clientKey,project.clientName+' (client)']];
 for(const p of [...people].sort((a,b)=>a.name.localeCompare(b.name,'en-AU'))){
  if(p.id===person?.id&&(!keepPerson||!keepClient))continue;
  choices.push(['person:'+p.id,p.name+(p.id===person?.id?(keepClient?' (person record; saved payer)':' (client; saved person record)'):' (person)')]);
 }
 choices.push(...[...organisations].sort((a,b)=>a.name.localeCompare(b.name,'en-AU')).map(o=>['organisation:'+o.id,o.name+' (organisation)']));
 return choices;
}
const money=c=>(c/100).toFixed(2);
function payerPicker(parent,label,target,onChange,excludePersonId=null){
 const wrapper=node('div'),state={type:target?.split(':')[0]||'client'},type=select(wrapper,label+' record type',state,'type',[['client','Client'],['person','Person'],['organisation','Organisation']]),slot=node('div');wrapper.append(slot);parent.append(wrapper);let picker,disabled=false;
 const draw=(selected='')=>{picker?.destroy();slot.replaceChildren();picker=createRecordPicker({label,kind:{client:'clients',person:'people',organisation:'organisations'}[state.type],selectedId:selected,required:true,acceptItem:item=>state.type!=='person'||item.id!==excludePersonId||item.id===selected,onChange:(id,item)=>onChange(id?state.type+':'+id:'',item)});picker.element.recordPicker=picker;picker.setDisabled(disabled);slot.append(picker.element);};
 type.addEventListener('change',()=>{onChange('',null);draw();});draw(target?.split(':')[1]||'');
 return {destroy(){picker?.destroy();},setDisabled(value){disabled=Boolean(value);type.disabled=disabled;picker?.setDisabled(disabled);}};
}
function cents(value){if(!/^\d+(\.\d{1,2})?$/.test(String(value)))throw Error('Enter a positive dollar amount with at most two decimal places.');return Math.round(Number(value)*100);}
const scalarKeys=['actualMinutes','remainingMinutes','assessmentComplete','workApproved','approvedBy','approvedOn','fundingExceptionReason','onHold','clientStopped','resumeClientConsent','reviewRequired'];
async function send(form,d,key,path,method,payload,feedback,submit,onConfirmed){
  if(host.isSaving())return;const workspace=form.closest('main'),wasInert=workspace?.inert??false;let refreshed=false;
  const updateInPlace=onConfirmed&&!d.pending;
  host.setSaving(true);d.pending??=payload;if(workspace){workspace.inert=true;workspace.setAttribute('aria-busy','true');}
  form.querySelectorAll('.record-picker').forEach(n=>n.recordPicker?.setDisabled(true));form.querySelectorAll('input,select,textarea,button').forEach(n=>n.disabled=true);feedback.replaceChildren(notice('Saving…'));
  try{const result=await api(path,method,d.pending);if(/^projects\/[^/]+\/notes$/.test(path))advanceLifecycleDraftAfterNote(path.split('/')[1],d.baseVersion,result.version);if(/^case\/[^/]+\/hours$/.test(key))advanceWorkDraftAfterHours(path.split('/')[1],d.pending.version,result.version);window.dispatchEvent(new Event('tadsa-saved'));drafts.delete(key);host.setSaving(false);// A retried request may replay an older response after another operator has saved.
    if(updateInPlace)onConfirmed(result);else await host.refresh();
    refreshed=true;}
  catch(e){if(e.status){d.pending=null;d.requestId=crypto.randomUUID();}feedback.replaceChildren(notice(e.status?e.message:'Save result not confirmed. Retry the same save safely.',true));if(e.status===401)feedback.append(button('Sign in and keep draft',()=>host.refresh()));if(e.status===409&&method==='PUT')feedback.append(button('Compare latest case',()=>host.refresh()));}
  finally{refreshDraftReview();host.setSaving(false);if(workspace){workspace.inert=wasInert;workspace.removeAttribute('aria-busy');}form.querySelectorAll('.record-picker').forEach(n=>n.recordPicker?.setDisabled(Boolean(d.pending)));form.querySelectorAll('input,select,textarea,button').forEach(n=>n.disabled=Boolean(d.pending)&&n!==submit);submit.disabled=false;submit.textContent=d.pending?'Retry save safely':submit.dataset.label;if(!wasInert){if(updateInPlace&&refreshed)workspace?.querySelector('.case-note-form textarea')?.focus({preventScroll:true});else if(refreshed)workspace?.focus({preventScroll:true});else submit.focus({preventScroll:true});}}
}
export async function renderOperations(view,route,id,options={}){
  if(route==='review-queue'){view.append(node('h1','Needs attention'),node('p','Shared queue: any administrator or coordinator can pick up an item.','subtitle'));const q=await api('review-queue');if(!q.items.length)view.append(notice('No flagged cases.'));for(const p of q.items){const box=node('section',null,'panel');box.append(link(p.title||p.reference||p.projectId,'operations/'+(p.projectId||p.id)),node('p',p.reason||'Review the case, funding or hold details.'));view.append(box);}return true;}
  if(!['operations','documents'].includes(route))return false;
  // A reverted editor must reload current saved values on its next visit.
  for(const [key,d]of drafts)if((key==='case/'+id||key.startsWith('case/'+id+'/')||key==='invoice/'+id)&&!draftChanged(d))drafts.delete(key);
  const requestedFocus=options.focus??location.hash.split('/')[2],focus=route==='operations'&&['invoices','hours','holds'].includes(requestedFocus)?requestedFocus:'';
  const [p,ops,approvers,business]=await Promise.all([api('projects/'+id),api(`projects/${id}/operations`),api('approvers'),api('business-settings')]);
  const identities=new Map();const remember=item=>{if(item)identities.set(item.type+':'+item.id,item);return item;};
  const retained=[...(ops.fundingContributors??[]),...(drafts.get('case/'+id+(focus?'/'+focus:''))?.fundingContributors??[])].map(c=>c.type+':'+c.id);const invoicePayer=drafts.get('invoice/'+id)?.payer;if(invoicePayer)retained.push(invoicePayer);
  await Promise.all([...new Set(['client:'+p.clientId,...retained])].map(async key=>{const[type,recordId]=key.split(':');try{remember((await api('selections/'+({client:'clients',person:'people',organisation:'organisations'}[type])+'/'+recordId)).item);}catch{}}));
  const people={items:[...identities.values()].filter(i=>i.type==='person')},orgs={items:[...identities.values()].filter(i=>i.type==='organisation')},clients={items:[...identities.values()].filter(i=>i.type==='client')};
  const lifecycle=await api(`projects/${id}/lifecycle`);view.dataset.recordContext=p.reference+' · '+p.title;
  ops.invoices=ops.invoices.map(i=>({...i,...i.snapshot}));
  if(!options.embedded)view.append(link('← Back to project','project/'+id),node('h1',route==='documents'?'Project documents':({invoices:'Prepare draft invoice',hours:'Record project hours',holds:'Hold or resume work'})[focus]||'Case workspace'),node('p',p.title,'subtitle'));
  if(route==='documents'){renderDocuments(view,p,ops,lifecycle,options);return true;}
  const canInvoice=lifecycle.managed||p.kind!=='Assessment';
  const groups=focus==='invoices'&&canInvoice
    ? [['invoices','Draft invoices'],['case','Payer contributions']]
    : !focus ? [['case','Hours, funding & holds'],['notes','Case notes'],...(canInvoice?[['invoices','Draft invoices']]:[])] : [];
  const sectionKey=id+'/'+focus;
  const savedSection=history.state?.caseWorkspace;
  const sections=groups.length?adminSections(view,'Case workspace sections',groups,{
    selected:savedSection?.key===sectionKey?savedSection.section:undefined,
    onSelect(section){history.replaceState({...history.state,caseWorkspace:{key:sectionKey,section}},'');}
  }):null;
  const casePane=sections?.panels.get('case')||view;
 const key='case/'+id+(focus?'/'+focus:''),d=drafts.get(key)??{...ops,requestId:crypto.randomUUID(),fundingContributors:ops.fundingContributors.map(c=>({...c,amount:money(c.amountCents)}))};
  d.actualHours??=Number(d.actualMinutes)/60;d.remainingHours??=Number(d.remainingMinutes)/60;baselineDraft(d);
  const box=node('section',null,'panel workflow-panel'),form=node('form',null,'form-grid');trackDraftForm(form,'operations',key,{label:focus==='hours'?'Hours':focus==='holds'?'Hold or resume work':'Case details'});form.classList.add('operations-form');box.append(node('h2','Hours, funding and holds'),form);casePane.append(box);
  form.addEventListener('input',()=>drafts.set(key,d));form.addEventListener('change',()=>drafts.set(key,d));
  input(form,'Actual hours worked (running total)',d,'actualHours','number').value=d.actualHours??Number(d.actualMinutes)/60;
  input(form,'Estimated hours remaining',d,'remainingHours','number').value=d.remainingHours??Number(d.remainingMinutes)/60;
  for(const n of form.querySelectorAll('input[type=number]'))n.step='0.25';
  const funding=node('fieldset');funding.className='funding-fields';funding.append(node('legend','Payer contributions'),node('p','Record a dollar contribution for each payer. This does not record payment received.','field-help'));const rows=node('div');funding.append(rows);
  const payerOptions=payerChoices(p,people.items,orgs.items,clients.items,[...d.fundingContributors.map(c=>c.type+':'+c.id),drafts.get('invoice/'+id)?.payer].filter(Boolean));
  for(const choice of payerOptions){const status=identities.get(choice[0])?.directoryStatus;if(status&&status!=='current')choice[1]+=' · '+(status==='inactive'?'Inactive':'Needs review');}
  const rowPickers=[];
  function draw(){rowPickers.splice(0).forEach(p=>p.destroy());rows.replaceChildren();d.fundingContributors.forEach((c,i)=>{const row=node('div',null,'panel');const state={target:c.type+':'+c.id};const picker=payerPicker(row,'Payer '+(i+1),state.target,(target,item)=>{[c.type,c.id]=target.split(':');remember(item);drafts.set(key,d);},identities.get('client:'+p.clientId)?.personId);rowPickers.push(picker);input(row,'Contribution '+(i+1)+' ($)',c,'amount');row.append(button('Remove payer '+(i+1),()=>{d.fundingContributors.splice(i,1);drafts.set(key,d);draw();}));rows.append(row);});}
  funding.append(button('Add payer',()=>{const [type,payerId]=payerOptions[0][0].split(':');d.fundingContributors.push({type,id:payerId,amount:''});drafts.set(key,d);draw();}));draw();form.append(funding);
  const approvals=node('fieldset');approvals.hidden=Boolean(lifecycle.managed);approvals.append(node('legend','Assessment and work approval'));check(approvals,'Assessment completed',d,'assessmentComplete');check(approvals,'Work approved by administrator/coordinator',d,'workApproved');const approverOptions=[['','Choose an administrator'],...approvers.items.map(a=>[a.id,a.name])];if(d.approvedBy&&!approvers.items.some(a=>a.id===d.approvedBy))approverOptions.push([d.approvedBy,'Previous entry — choose an administrator']);select(approvals,'Approver',d,'approvedBy',approverOptions);input(approvals,'Approval date',d,'approvedOn','date');input(approvals,'Funding context (does not bypass payment)',d,'fundingExceptionReason','textarea');approvals.append(node('p','Historical work approvals are retained. Adopt the guided workflow on the project to record current assessment, acceptance and Finance clearance.','field-help'));form.append(approvals);
  const state=node('fieldset');state.append(node('legend','Hold and review'));check(state,'Client asked work to stop',d,'clientStopped');check(state,'Work is on hold',d,'onHold');check(state,'Client agreed to resume work',d,'resumeClientConsent');check(state,'Needs administrator review',d,'reviewRequired');if(lifecycle.managed)state.append(node('p','After a client stop, an account administrator must record the client’s agreement to resume. The guided workflow keeps the technical and Finance approvals; no separate legacy approver entry is needed.','field-help'));form.append(state);
  if(lifecycle.managed)state.append(node('p','To resume, tick “Client agreed to resume work”, clear “Client asked work to stop” and “Work is on hold”, then save. Clear “Needs administrator review” only when that review is complete. Recording consent alone keeps the hold in place.','field-help'));
  if(!lifecycle.managed&&focus==='holds'){select(state,'Resume approver',d,'approvedBy',approverOptions);if(!approvers.items.length)state.append(node('p','No administrator profiles are recorded. Create a person with the Administrator profile type, then return to select their approval. A sign-in account and an approver profile are separate records.','field-help'),link('Add administrator profile','new-person'));input(state,'Resume approval date',d,'approvedOn','date');state.append(node('p','After a client stop, record their agreement, select an administrator and the approval date, then clear the stop and hold flags. This resumes the legacy project; it does not record new work approval.','field-help'));}
  const feedback=node('div'),actions=node('div',null,'actions'),submit=node('button','Save case details','primary');submit.type='submit';submit.dataset.label='Save case details';actions.append(submit,button('Discard unsaved case changes',()=>{drafts.delete(key);host.refresh();}));form.append(feedback,actions);
  if(d.version!==ops.version&&!d.pending){
    const keys=focus==='holds'?['onHold','clientStopped','resumeClientConsent','reviewRequired',...(!lifecycle.managed?['approvedBy','approvedOn']:[])]:focus==='hours'?['actualMinutes','remainingMinutes']:focus==='invoices'?['fundingContributors']:[...scalarKeys,'fundingContributors'];
    const values={...d,actualMinutes:Math.round(Number(d.actualHours??d.actualMinutes/60)*60),remainingMinutes:Math.round(Number(d.remainingHours??d.remainingMinutes/60)*60),fundingContributors:d.fundingContributors.map(c=>({type:c.type,id:c.id,amountCents:/^\d+(\.\d{1,2})?$/.test(c.amount)?Math.round(Number(c.amount)*100):c.amount}))};
    const resolve=(id,type)=>identities.get((type||'person')+':'+id)?.name??identities.get('organisation:'+id)?.name??id;
    const comparison=node('dl',null,'review-list');for(const k of keys){if(JSON.stringify(values[k])===JSON.stringify(ops[k]))continue;comparison.append(node('dt',fieldLabel(k)),node('dd',`Latest saved: ${formatValue(ops[k],k,resolve)}. Your draft: ${formatValue(values[k],k,resolve)}.`));}
    feedback.append(notice('The project changed since this draft began. Review differences in this form before keeping your draft. Saved values in other sections will be preserved.',true),comparison.children.length?comparison:node('p','The saved values for this form have not changed. Another project section was updated.'),button('Use latest version with my draft',()=>{d.version=ops.version;d.reviewedConflict=true;d.requestId=crypto.randomUUID();feedback.replaceChildren(notice('Latest version acknowledged. Review and save your draft.'));}));
  }
  form.onsubmit=e=>{e.preventDefault();try{drafts.set(key,d);const ownKeys=focus==='holds'?['onHold','clientStopped','resumeClientConsent','reviewRequired',...(!lifecycle.managed?['approvedBy','approvedOn']:[])]:[];const payload={requestId:d.requestId,version:d.version,workEstimateRecorded:focus&&focus!=='hours'?ops.workEstimateRecorded:true,...Object.fromEntries(scalarKeys.map(k=>[k,focus&&!ownKeys.includes(k)?ops[k]:d[k]])),actualMinutes:focus&&focus!=='hours'?ops.actualMinutes:Math.round(Number(d.actualHours??ops.actualMinutes/60)*60),remainingMinutes:focus&&focus!=='hours'?ops.remainingMinutes:Math.round(Number(d.remainingHours??ops.remainingMinutes/60)*60),fundingContributors:focus&&focus!=='invoices'?ops.fundingContributors.map(c=>({type:c.type,id:c.id,amountCents:c.amountCents})):d.fundingContributors.map(c=>({type:c.type,id:c.id,amountCents:cents(c.amount)}))};if(payload.clientStopped){payload.onHold=true;payload.reviewRequired=true;}send(form,d,key,`projects/${id}/operations`,'PUT',payload,feedback,submit);}catch(e){feedback.replaceChildren(notice(e.message,true));}};
  if(d.pending){form.querySelectorAll('.record-picker').forEach(n=>n.recordPicker?.setDisabled(true));form.querySelectorAll('input,textarea,select,button').forEach(n=>n.disabled=n!==submit);submit.textContent='Retry save safely';}
  if(!focus)renderNotes(sections.panels.get('notes'),id,ops);
  if(!['hours','holds'].includes(focus)){
    renderInvoices(sections?.panels.get('invoices')||casePane,id,p,ops,payerOptions,business,identities,lifecycle,()=>{
      sections?.select('case');
      const target=funding.querySelector('input[aria-label^="Contribution"]')||[...funding.querySelectorAll('button')].find(b=>b.textContent==='Add payer');
      target?.focus();
    });
  }
  view.append(link('Review and print documents','documents/'+id));
  if(focus){funding.hidden=focus!=='invoices';state.hidden=focus!=='holds';approvals.hidden=true;for(const label of form.querySelectorAll(':scope > label'))label.hidden=focus!=='hours';box.querySelector('h2').textContent=({invoices:'Payer contributions',hours:'Hours worked and remaining',holds:'Hold and client consent'})[focus];submit.textContent=submit.dataset.label=({invoices:'Save payer contributions',hours:'Save hours',holds:'Save hold status'})[focus];if(currentHold(lifecycle))box.prepend(notice(lifecycle.workGate.reasons.filter(r=>/hold|stop/i.test(r)).join(' ')));}
  return true;
}
function currentHold(lifecycle){return lifecycle.workGate?.reasons?.some(r=>/hold|stop/i.test(r));}
export function renderNotes(view,id,ops,compact=false,onConfirmed){
 const box=node('section',null,'panel workflow-panel case-notes-panel');box.append(node('h2','Case notes'));
 if(!compact)box.append(node('p','Latest updates for a quick handover.','field-help'));
 // The overview leads with the latest saved note, keeping the complete history one click away.
 for(const n of (compact?ops.notes.slice(0,1):ops.notes)){
  const entry=node('article',null,'case-note-entry');
  if(compact)entry.append(node('h3','Latest case note'));
  entry.append(node('p',n.text,'case-note'),node('small',`${n.actor||'Development operator'} · ${new Date(n.at||n.createdAt).toLocaleString('en-AU')}`));box.append(entry);
 }
 if(compact){
  if(ops.notes.length)box.append(link('View all case notes','operations/'+id));
  else{
   const empty=node('article',null,'case-note-entry');
   empty.append(node('h3','Latest case note'),node('p','No case notes recorded yet.','case-note muted'));
   box.append(empty);
  }
 }
 const key='note/'+id,d=drafts.get(key)??{requestId:crypto.randomUUID(),text:'',baseVersion:ops.version};
 baselineDraft(d);const form=node('form',null,'form-grid case-note-form');trackDraftForm(form,'operations',key,{label:'Case note'});input(form,'New case note',d,'text','textarea').required=true;form.oninput=()=>{if(draftChanged(d))drafts.set(key,d);else drafts.delete(key);refreshDraftReview();};
 const feedback=node('div',null,'case-note-feedback'),submit=node('button','Add case note','primary');submit.type='submit';submit.dataset.label='Add case note';const discard=button('Discard unsaved case note',()=>{if(d.pending||host.isSaving?.())return;drafts.delete(key);d.text='';form.querySelector('textarea').value='';feedback.replaceChildren();refreshDraftReview();form.querySelector('textarea').focus();});discard.disabled=Boolean(d.pending);const actions=node('div',null,'actions');actions.append(submit,discard);form.append(feedback,actions);
 form.onsubmit=e=>{e.preventDefault();drafts.set(key,d);send(form,d,key,`projects/${id}/notes`,'POST',{requestId:d.requestId,text:d.text.trim()},feedback,submit,onConfirmed);};
 if(d.pending){form.querySelector('textarea').disabled=true;submit.textContent='Retry save safely';}box.append(form);view.append(box);
}
function renderInvoices(view,id,p,ops,payers,business,identities,lifecycle,reviewFunding){
 if(!lifecycle.managed&&p.kind==='Assessment'){view.append(notice('Assessments are free. No assessment invoice or payment is required.'));return;}
 const box=node('section',null,'panel workflow-panel');box.append(node('h2','Draft invoices'),notice('Save an itemised draft for review. Recording an invoice does not confirm payment. Financial details and tax treatment come from Settings.'));
 for(const i of ops.invoices)box.append(link((i.number||i.invoiceNumber)+' · '+money(i.totalCents)+' AUD','documents/'+id));
 if(lifecycle.managed&&(lifecycle.state.financeFinalisation||lifecycle.state.closed||p.status==='closed')){box.append(notice('Finance is finalised. Reopen the project through its guided workflow before changing financial records.'));view.append(box);return;}
 const key='invoice/'+id,d=drafts.get(key)??{requestId:crypto.randomUUID(),milestone:'deposit',billingMode:'separate',payer:ops.fundingContributors.length===1?ops.fundingContributors[0].type+':'+ops.fundingContributors[0].id:'',invoiceDate:new Intl.DateTimeFormat('sv-SE',{timeZone:'Australia/Adelaide',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),billingAddress:'',lines:[{description:p.title,quantity:'1',unitPrice:''}],milestoneReached:false};
 for(const line of d.lines)line.category??='unclassified';baselineDraft(d);const form=node('form',null,'form-grid invoice-editor');trackDraftForm(form,'operations',key,{label:'Draft invoice'});
 let addressGeneration=0;
 const addressFor=async target=>{const[type,recordId]=target.split(':');let item=identities.get(target);if(type==='person'&&!item){try{item=(await api('selections/people/'+recordId)).item;identities.set(target,item);}catch{}}const clientId=type==='client'?recordId:item?.clientId;if(!clientId)return '';const client=await api('clients/'+clientId);const details=client.details;return (!details?.sameAsResidential&&details?.workAddress)||residentialAddressText(details);};
 input(form,'Invoice date',d,'invoiceDate','date').required=true;select(form,'Billing milestone',d,'milestone',[['deposit','Deposit'],['progress','Progress'],['final','Final']]);check(form,'Administrator confirms this billing milestone has been reached',d,'milestoneReached');const arrangement=select(form,'Invoice arrangement',d,'billingMode',[['separate','Separate invoice for this payer’s contribution'],['nominated','One nominated payer manages the split']]);
 const contributorKeys=new Set(ops.fundingContributors.map(c=>c.type+':'+c.id));const recipientOptions=()=>{const choices=d.billingMode==='nominated'?[...payers]:payers.filter(([key])=>contributorKeys.has(key));if(d.payer&&!choices.some(([key])=>key===d.payer)){const selected=payers.find(([key])=>key===d.payer);choices.unshift([d.payer,(selected?.[1]||d.payer)+' — draft selection; no saved contribution']);}return [['','Choose an invoice recipient'],...choices];};
 const fundingGuide=node('div',null,'message');fundingGuide.setAttribute('role','status');const fundingMessage=node('p'),fundingButton=button('Review payer contributions',()=>{drafts.set(key,d);reviewFunding();});fundingGuide.append(fundingMessage,fundingButton);form.append(fundingGuide);
 const showFundingGuide=()=>{const missing=!contributorKeys.size||Boolean(d.payer&&d.billingMode==='separate'&&!contributorKeys.has(d.payer));fundingGuide.hidden=!missing;fundingMessage.textContent=!contributorKeys.size?'Confirm the agreed payer contribution before creating this draft. No payer contributions have been saved. Review the amount with the client or funder, then save case details. Your invoice draft will be kept.':!contributorKeys.has(d.payer)?'The selected invoice recipient has no saved contribution. For a separate invoice, choose a recorded contributor or confirm and save this payer’s agreed contribution. A nominated payer can manage the recorded funding split. Your draft selection has been retained.':'';};
 const recipientSlot=node('div');form.append(recipientSlot);let recipientPicker;
 const address=input(form,'Billing address',d,'billingAddress','textarea');address.maxLength=640;attachAddressLookup(address,{draft:d,fields:{street:'billingAddress',keys:['billingAddress'],elements:{billingAddress:address}}});
 const populateAddress=async(target,initial=false)=>{const current=++addressGeneration,previous=d.billingAddress;try{const value=await addressFor(target);if(current!==addressGeneration||d.payer!==target||d.billingAddress!==previous||d.pending||host.isSaving())return;if(initial&&d.billingAddress)return;const pristine=!draftChanged(d);d.billingAddress=value;address.value=value;if(initial&&pristine)baselineDraft(d,true);if(!initial)address.dispatchEvent(new Event('input',{bubbles:true}));}catch{}};
 const changeRecipient=(target,item)=>{d.payer=target;d.billingAddress='';address.value='';if(item)identities.set(target,item);drafts.set(key,d);showFundingGuide();void populateAddress(target);};
 const drawRecipient=()=>{recipientPicker?.destroy();recipientSlot.replaceChildren();if(d.billingMode==='nominated'){recipientPicker=payerPicker(recipientSlot,'Invoice recipient',d.payer,changeRecipient,identities.get('client:'+p.clientId)?.personId);}else{const recipient=select(recipientSlot,'Invoice recipient',d,'payer',recipientOptions());recipient.required=true;recipient.addEventListener('change',()=>changeRecipient(recipient.value));}};
 drawRecipient();arrangement.addEventListener('change',()=>{drawRecipient();drafts.set(key,d);showFundingGuide();});if(!drafts.has(key)&&d.payer)void populateAddress(d.payer,true);
 const items=node('fieldset');items.append(node('legend','Invoice items'));const rows=node('div',null,'invoice-lines'),totals=node('div',null,'invoice-totals');
 const quantity=value=>{if(!/^\d+(\.\d{1,3})?$/.test(String(value)))throw Error('Quantity needs up to three decimal places.');const q=Math.round(Number(value)*1000);if(!Number.isSafeInteger(q)||q<1)throw Error('Quantity must be greater than zero.');return q;};
 const calculate=()=>{try{const amount=d.lines.reduce((sum,line)=>sum+Math.round(quantity(line.quantity)*cents(line.unitPrice)/1000),0);let gst=0,total=amount;if(business.gstConfirmed&&business.gstMode==='exclusive'){gst=Math.round(amount*business.gstRateBps/10000);total+=gst;}else if(business.gstConfirmed&&business.gstMode==='inclusive')gst=Math.round(amount*business.gstRateBps/(10000+business.gstRateBps));totals.replaceChildren(node('strong','Preview total: $'+money(total)+' AUD'),node('p',business.gstConfirmed?(business.gstMode==='not-registered'?'No GST charged.':'GST component: $'+money(gst)):'Not ready to issue: tax treatment is unconfirmed and GST has not been calculated. You may save an internal draft only. Confirm Settings before preparing a new draft for external use; saved snapshots do not change.','field-help'));}catch{totals.replaceChildren(node('p','Complete each quantity and unit price to preview the total.','field-help'));}};
 const drawLines=()=>{rows.replaceChildren();d.lines.forEach((line,index)=>{const row=node('div',null,'invoice-line');input(row,'Item '+(index+1)+' description',line,'description').required=true;const q=input(row,'Item '+(index+1)+' quantity',line,'quantity');q.inputMode='decimal';q.required=true;const price=input(row,'Item '+(index+1)+' unit price ($ AUD)',line,'unitPrice');price.inputMode='decimal';price.required=true;line.category??='unclassified';select(row,'Item '+(index+1)+' reporting category',line,'category',[['unclassified','Not classified'],['service_charge','Service charge'],['other','Other charge']]);if(d.lines.length>1)row.append(button('Remove item '+(index+1),()=>{d.lines.splice(index,1);drafts.set(key,d);drawLines();calculate();}));rows.append(row);});};
 const quoteFeedback=node('p',null,'field-help');quoteFeedback.setAttribute('role','status');
 const accepted=lifecycle.state?.quotes?.find(q=>q.version===lifecycle.state.acceptance?.quoteVersion);
 let quoteConfirming=false;
 const useQuote=button('Use accepted quote items',async()=>{
  if(!accepted||quoteConfirming||d.pending||host.isSaving()||!form.isConnected)return;
  if(accepted.lines.length>10){quoteFeedback.textContent='This quote has '+accepted.lines.length+' items. An invoice supports up to10 items. Create separate drafts or deliberately combine appropriate items; no quote items have been copied or omitted.';return;}
  if(drafts.has(key)){
   quoteConfirming=true;const before=JSON.stringify(d.lines),controls=[...form.querySelectorAll('input,select,textarea,button')].map(n=>[n,n.disabled]);controls.forEach(([n])=>n.disabled=true);
   let confirmed=false;
   try{confirmed=await requestInlineConfirmation(useQuote,{title:'Replace invoice items?',message:'Replace the current invoice items with the accepted quote? Other invoice details will stay as entered.',confirmLabel:'Replace invoice items',isCurrent:()=>form.isConnected&&drafts.get(key)===d&&!d.pending&&!host.isSaving()&&JSON.stringify(d.lines)===before});}
   finally{quoteConfirming=false;if(form.isConnected&&!d.pending&&!host.isSaving()){controls.forEach(([n,disabled])=>n.disabled=disabled);useQuote.focus({preventScroll:true});}}
   if(!confirmed||!form.isConnected||drafts.get(key)!==d||d.pending||host.isSaving()||JSON.stringify(d.lines)!==before)return;
  }
  d.lines=accepted.lines.map(line=>({description:line.description,quantity:String(line.quantityMilli/1000),unitPrice:money(line.unitPriceCents)}));drafts.set(key,d);drawLines();calculate();quoteFeedback.textContent='Accepted quote version '+accepted.version+' copied into editable invoice items. Review quantities, prices, payer, milestone and tax before creating a draft.';rows.querySelector('input')?.focus();
 });
 useQuote.disabled=!accepted;items.append(useQuote,quoteFeedback);if(!accepted)quoteFeedback.textContent='Accept a quote in the guided workflow before copying its items.';else if(accepted.lines.length>10)quoteFeedback.textContent='The accepted quote has '+accepted.lines.length+' items; invoices support up to10. Copying will not truncate the quote. Prepare the allocation deliberately.';
 items.append(rows,button('Add invoice item',()=>{if(d.lines.length>=10)return;d.lines.push({description:'',quantity:'1',unitPrice:''});drafts.set(key,d);drawLines();calculate();rows.lastElementChild?.querySelector('input')?.focus();}),totals);drawLines();calculate();form.append(items,node('p','Issuer: '+(business.issuerName||'Not configured')+' · ABN: '+(business.abn||'Not configured'),'field-help'),link('Review issuer and tax settings','settings'));
 const feedback=node('div'),submit=node('button','Create draft invoice','primary');submit.type='submit';submit.dataset.label='Create draft invoice';const actions=node('div',null,'actions');actions.append(submit,button('Discard invoice draft',()=>{drafts.delete(key);host.refresh();}));form.oninput=()=>{drafts.set(key,d);calculate();};form.onchange=()=>{drafts.set(key,d);showFundingGuide();};form.append(feedback,actions);showFundingGuide();
 form.onsubmit=e=>{e.preventDefault();if(quoteConfirming)return;try{if(!d.pending&&d.billingMode==='separate'&&!contributorKeys.has(d.payer)){drafts.set(key,d);showFundingGuide();fundingButton.focus();return;}const[payerType,payerId]=d.payer.split(':');drafts.set(key,d);send(form,d,key,`projects/${id}/invoices`,'POST',{requestId:d.requestId,version:ops.version,milestone:d.milestone,billingMode:d.billingMode,payerType,payerId,invoiceDate:d.invoiceDate,billingAddress:d.billingAddress.trim(),lines:d.lines.map(line=>({description:line.description.trim(),quantityMilli:quantity(line.quantity),unitPriceCents:cents(line.unitPrice),category:line.category??'unclassified'})),milestoneReached:d.milestoneReached},feedback,submit);}catch(e){feedback.replaceChildren(notice(e.message,true));}};
 if(d.pending){form.querySelectorAll('.record-picker').forEach(n=>n.recordPicker?.setDisabled(true));form.querySelectorAll('input,select,textarea,button').forEach(n=>n.disabled=n!==submit);submit.textContent='Retry save safely';}box.append(form);view.append(box);
}
export function projectTeamSummary(project){
 const members=(project.relationships??[]).filter(r=>r.role==='Technician'),leadId=project.coordination?.technicianId;
 const isLead=r=>Boolean(leadId)&&(r.id===leadId||r.personId===leadId);
 return {lead:members.find(isLead)?.name||'Not assigned',team:members.map(r=>r.name+(isLead(r)?' (lead)':'')).join(', ')||'Not assigned'};
}
function projectSummaryArticle(p,ops,lifecycle,summaryOnly=false){
  const article=node('article',null,'print-document panel');const title=summaryOnly||lifecycle.managed?'Project summary':p.kind==='Assessment'?'Assessment Request':'Work Request';
  article.append(node('h2','TADSA — '+title),node('strong',summaryOnly?'Internal project summary':'DRAFT · Fictional development data'),node('p','Printed '+new Date().toLocaleDateString('en-AU',{timeZone:'Australia/Adelaide'})),node('p',p.reference+' · '+p.title),node('p','Client: '+p.clientName),node('p',p.summary),node('p','Lead technician: '+projectTeamSummary(p).lead),node('p','Technical team: '+projectTeamSummary(p).team));
  if(summaryOnly)article.append(node('p','Workflow status: '+projectLifecycleStatus(lifecycle.state,{projectStatus:p.status,programme:lifecycle.programme})));
  if(lifecycle.managed){const state=lifecycle.state;if(ops.onHold||ops.clientStopped)article.append(node('p',ops.clientStopped?'CLIENT STOP — Work must remain stopped until client consent and authorised resumption are recorded.':'WORK ON HOLD — Do not continue work while this hold remains active.','document-warning'));if(state.revisionRequested)article.append(node('p','QUOTE REVISION PENDING — '+state.revisionRequested.reason+'. Previous approvals do not authorise revised work.','document-warning'));article.append(node('p','Guided stage: '+state.stage.replaceAll('_',' ')),node('p','Assessment: '+(!state.assessmentDecision?'Decision not recorded':state.assessmentDecision.required?(state.assessment?'Completed':'Required — pending'):'Not required — '+state.assessmentDecision.reason)),node('p','Accepted quote: '+(state.acceptance?'Version '+state.acceptance.quoteVersion+' · '+state.acceptance.acceptedBy+' · '+state.acceptance.date:'Not recorded')),node('p','Finance clearance: '+(state.financeClearance?state.financeClearance.status+' · external confirmation '+state.financeClearance.reference+' · '+state.financeClearance.confirmedOn:'Not recorded')),node('p','Work: '+(state.work?.status?.replaceAll('_',' ')||'Not started')),node('p','Customer sign-off: '+(state.signoff?state.signoff.acceptedBy+' · '+state.signoff.signedOn+' · '+state.signoff.reference:'Not recorded')),node('p','Finance finalisation: '+(state.financeFinalisation?state.financeFinalisation.reference+' · '+state.financeFinalisation.confirmedOn:'Not recorded')));if(state.cancellation)article.append(node('p','Cancellation: '+state.cancellation.reason));}
  else article.append(node('p','Historical assessment: '+(ops.assessmentComplete?'Recorded complete':'Pending')),node('p','Historical work approval: '+(ops.workApproved?(ops.approvedByName||'Previous approver entry')+' · '+ops.approvedOn:'Not recorded')));
  article.append(node('p','Recorded hours worked: '+ops.actualMinutes/60+' · Estimated hours remaining: '+(ops.workEstimateRecorded?ops.remainingMinutes/60:'Not recorded')));
  return article;
}
export function printProjectSummary(p,ops,lifecycle){
  const article=projectSummaryArticle(p,ops,lifecycle,true);
  article.classList.add('finance-hard-copy');
  document.body.append(article);
  try{window.print();}finally{article.remove();}
}
function renderDocuments(view,p,ops,lifecycle,options={}){
 const quote=lifecycle.state?.quotes?.at(-1),quotePanel=node('section',null,'panel latest-quote-panel');quotePanel.dataset.quotePanel='';quotePanel.tabIndex=-1;quotePanel.setAttribute('aria-label','Latest quote');quotePanel.append(node('h2','Latest quote'));if(quote){quotePanel.append(node('p',`Revision ${quote.version} · $${money(quote.totalCents)} AUD`));if(quote.notes)quotePanel.append(node('p',quote.notes));}else quotePanel.append(node('p','No quote has been recorded. Continue the current workflow to complete the assessment and prepare a quote.'));const reason=projectDocumentAvailability(p,lifecycle).quote;if(quote&&!reason)renderFinancePack(quotePanel,p,lifecycle,{quoteOnly:true});else if(quote)quotePanel.append(node('p',reason));if(options.openWorkflow)quotePanel.append(button('Review current workflow',options.openWorkflow));else quotePanel.append(link('Return to project','project/'+p.id));view.append(quotePanel);
  const copies=node('section',null,'panel project-print-controls');
  copies.append(node('h2','Print and download'),node('p','Review the internal drafts below before printing. No email is sent.','field-help'));
  renderSavedDocumentDownloads(copies,p,{costReturn:Boolean(lifecycle.state?.costReturns?.length),returns:lifecycle.state?.costReturns,summaries:lifecycle.state?.costSummaries,memberCosts:usesTeamCostSummary(lifecycle)});
  copies.append(button('Print / save as PDF',()=>window.print()));
  view.append(copies);
  view.append(projectSummaryArticle(p,ops,lifecycle));

  for (const i of ops.invoices) {
    const business=i.business||{}, inv=node('article',null,'print-document panel invoice-document');
    const brand=node('header',null,'invoice-brand'), logo=node('img');
    logo.src='./assets/tadsa-logo.png';logo.alt='TADSA';logo.width=234;logo.height=45;
    brand.append(logo,node('span',i.documentLabel||'Draft invoice'));inv.append(brand);
    const heading=node('div',null,'invoice-heading');
    heading.append(node('h2',i.number||i.invoiceNumber),node('p','Invoice date: '+(i.invoiceDate||'Not recorded')),node('strong','DRAFT · Fictional development data'));inv.append(heading);
    const parties=node('div',null,'invoice-parties'),issuer=node('section'),recipient=node('section');
    issuer.append(node('h3','From'),node('strong',business.issuerName||'Issuer not configured'),node('p','ABN: '+(business.abn||'Not configured')),node('p',business.address||'Address not configured'),node('p',business.contact||'Contact not configured'));
    recipient.append(node('h3','Bill to'),node('strong',i.payerName||i.payerId||'Recipient not recorded'),node('p',i.billingAddress||'Billing address not recorded'),node('p',i.projectReference+' · '+i.projectTitle),node('p','Milestone: '+i.milestone));parties.append(issuer,recipient);inv.append(parties);
    const table=node('table',null,'invoice-table'),thead=node('thead'),head=node('tr');
    const labels=['Description','Quantity','Unit price','Amount'];
    for(const text of labels){const th=node('th',text);th.scope='col';head.append(th);}thead.append(head);table.append(thead);
    const body=node('tbody');
    for(const line of i.lines||[]){
      const row=node('tr');
      const values=[line.description,line.quantityMilli===undefined?'1':String(line.quantityMilli/1000),'$'+money(line.unitPriceCents??line.amountCents),'$'+money(line.amountCents)];
      for(const [index,value] of values.entries()){
        const td=node('td');td.dataset.label=labels[index];
        const label=node('span',labels[index],'invoice-mobile-label');label.setAttribute('aria-hidden','true');
        td.append(label,node('span',value));row.append(td);
      }
      body.append(row);
    }
    table.append(body);inv.append(table);
    const total=node('div',null,'invoice-totals');
    if(i.subtotalCents!==undefined)total.append(node('p','Subtotal: $'+money(i.subtotalCents)));
    total.append(node('p',business.gstConfirmed?'GST: $'+money(i.gstCents||0):'Tax treatment unconfirmed'),node('strong','Total: $'+money(i.totalCents)+' AUD'));inv.append(total);
    for(const warning of i.readinessWarnings||[])inv.append(node('p',warning,'document-warning'));
    inv.append(node('p','Payment terms: '+(business.paymentTerms||'Not configured')),node('p','Payment details: '+(business.bankDetails||'Not configured')),node('p','Saved invoice snapshot. This document does not confirm receipt of payment.','field-help'));view.append(inv);
  }
}
