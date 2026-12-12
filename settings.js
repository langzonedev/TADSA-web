import {attachAddressLookup,renderLookupSettings} from './address-lookup.js';
import {renderUpdates} from './appliance-updates.js';
import {renderAssessmentTemplateDownloads} from './assessment-templates.js';
import {node,request,field,editor,action,notice} from './project-care.js';
import {adminSections} from './admin-sections.js';
let host;
export const configureSettings=value=>{host=value;};
const backupDrafts=new Map();
const settingsLoaders=new WeakMap();
let activeSection='preferences';
const preferenceKey='tadsa-preferences-v1';
const money=cents=>new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD'}).format(cents/100);
const backupCountLabels={persons:'People',people:'People',clients:'Clients',projects:'Projects',organisations:'Organisations',audit_events:'Project audit history',case_notes:'Case notes',notes:'Case notes',case_invoices:'Draft invoices',invoices:'Draft invoices',invoice_payments:'Recorded receipts',project_attachments:'Project file records',attachments:'Available project files',person_profile_details:'Person details',project_admin_details:'Project administration details',project_feedback:'Feedback entries',invoice_references:'Invoice references'};
export async function renderSettings(view) {
 view.classList.add('admin-workspace');
 view.append(node('h1','Settings'));
 const account=await request('auth/status');
 const manage=!account.configured || account.user?.role==='administrator';
 const groups=[['preferences','Preferences'],['finance',manage?'Rates & invoicing':'Labour rate']];
 const updateContent=document.createDocumentFragment();
 if(manage){
  groups.push(['templates','Assessment templates'],['backups','Backup & restore']);
  await renderUpdates(updateContent);
  if(updateContent.childElementCount)groups.push(['updates','Updates']);
 }
 const sections=adminSections(view,'Settings sections',groups,{
  selected:activeSection,onSelect:key=>{activeSection=key;}
 });
 activeSection=sections.selected;
 const panels=sections.panels;
 const preferences=node('div',null,'settings-card-grid');
 panels.get('preferences').append(preferences);
 renderAppearance(preferences);
 renderLookupSettings(preferences);
 const finance=panels.get('finance');
 const tasks=[loadSettingsPart(finance,async container=>{
  const settings=await request('settings');
  if(manage)renderRate(container,settings);
  else{
   const panel=node('section',null,'panel admin-card');
   panel.append(node('h2','Labour rate'),node('strong',money(settings.labourRateCents)+' per hour'),
    node('p','An account administrator sets the hourly rate for new projects.','field-help'));
   container.append(panel);
  }
 })];
 if(manage){
  const templateGrid=node('div',null,'settings-card-grid');
  panels.get('templates').append(templateGrid);
  tasks.push(loadSettingsPart(finance,async container=>renderInvoiceSettings(container,await request('business-settings'))),
   ...['general','clinic'].map(slot=>loadSettingsPart(templateGrid,container=>renderAssessmentTemplateDownloads(container,{manage:true,slot}))),
   loadSettingsPart(panels.get('backups'),renderBackups));
  if(panels.has('updates'))panels.get('updates').append(updateContent);
 }
 await Promise.all(tasks);
}

async function loadSettingsPart(parent,renderPart) {
 // Give each form its place before requests finish, including when one service is unavailable.
 const container=node('div',null,'settings-part');
 container.tabIndex=-1;
 parent.append(container);
 let revision=0;
 async function load(){
  const current=++revision,content=document.createDocumentFragment();
  try{await renderPart(content);}catch(error){
   content.replaceChildren(notice(error.message||'Settings could not be loaded.',true),action('Try again',load));
  }
  if(current===revision)container.replaceChildren(content);
 }
 settingsLoaders.set(container,load);
 await load();
}

export function refreshSettingsPart(form) {
 const container=form?.closest('.settings-part');
 const load=container?.isConnected && settingsLoaders.get(container);
 if(!load)return;
 const key=form.dataset.draftKey;
 return load().then(()=>{
  const updated=[...container.querySelectorAll('form')].find(item=>item.dataset.draftKey===key);
  return updated?.querySelector('button[type=submit]') || container.querySelector('button') || container;
 });
}

function renderAppearance(parent) {
 const section=node('section',null,'panel admin-card');
 section.append(node('h2','Appearance'));
 const fields=node('div',null,'admin-fields'),feedback=node('p',null,'field-help');
 feedback.setAttribute('role','status');
 section.append(fields,node('p','Theme and animation changes apply immediately in this browser.','field-help'),feedback);
 parent.append(section);
 let saved={};
 try{saved=JSON.parse(localStorage.getItem(preferenceKey)||'{}')||{};}catch{}
 const preferences={theme:['system','light','dark'].includes(saved.theme)?saved.theme:'system',motion:['system','reduced'].includes(saved.motion)?saved.motion:'system'};
 const theme=field(fields,'Colour theme',preferences,'theme','text',[['system','Use device setting'],['light','Light'],['dark','Dark']]);
 const motion=field(fields,'Animations',preferences,'motion','text',[['system','Respect device preference'],['reduced','Reduce motion']]);
 function apply(){
  try{
   localStorage.setItem(preferenceKey,JSON.stringify(preferences));
   window.dispatchEvent(new Event('tadsa-preferences'));
   feedback.textContent='Appearance saved on this device.';
  }catch{
   document.documentElement.dataset.theme=preferences.theme==='dark'||preferences.theme==='system'&&matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';
   document.documentElement.dataset.motion=preferences.motion==='reduced'||matchMedia('(prefers-reduced-motion: reduce)').matches?'reduced':'standard';
   feedback.textContent='Appearance changed for this visit. Browser storage could not save the preference.';
  }
 }
 theme.addEventListener('change',apply);motion.addEventListener('change',apply);
}

function renderRate(parent,settings) {
 const initial={version:settings.version,rate:(settings.labourRateCents/100).toFixed(2)};
 const {box}=editor(parent,'application-settings',initial,'Labour rate',(form,d)=>{
  const pair=node('div',null,'admin-fields'),current=node('div',null,'workflow-field');
  current.append(node('span','Current rate','field-label'),node('strong',money(settings.labourRateCents)+' per hour'));
  pair.append(current);
  const rate=field(pair,'Hourly labour rate ($ AUD)',d,'rate');
  rate.inputMode='decimal';rate.required=true;rate.maxLength=9;
  form.append(pair,node('p','The hourly rate applies to new projects. Existing projects and invoices keep their saved rate. Assessments are free.','field-help'));
 },'settings','PUT',d=>{
  if(!/^\d+(\.\d{1,2})?$/.test(d.rate))throw Error('Enter a positive dollar amount with up to two decimal places.');
  const labourRateCents=Math.round(Number(d.rate)*100);
  if(!Number.isSafeInteger(labourRateCents)||labourRateCents<1||labourRateCents>10000000)throw Error('Enter a rate between $0.01 and $100,000.00.');
  return {requestId:d.requestId,version:d.version,labourRateCents};
 },{saveLabel:'Save hourly rate'});
 if(settings.audit.length){
  const history=node('details',null,'care-details');
  history.append(node('summary','Rate change history'));
  for(const entry of settings.audit){
   history.append(node('p',money(entry.fromRateCents)+' → '+money(entry.toRateCents)+' · '+new Date(entry.at).toLocaleString('en-AU')+' · '+entry.actor));
  }
  box.append(history);
 }
}

function renderInvoiceSettings(parent,business) {
 const initial={...business,issuerName:business.issuerName||'TECHNOLOGY FOR AGEING AND DISABILITY (SA) INC.',abn:business.abn||'90 797 478 904',gstRate:((business.gstRateBps??1000)/100).toFixed(2)};
 editor(parent,'business-settings',initial,'Invoice issuer',(form,d)=>{
  const issuer=node('div',null,'admin-fields');
  field(issuer,'Legal issuer name',d,'issuerName').required=true;
  field(issuer,'ABN',d,'abn');
  const addressField=node('div'),address=field(addressField,'Issuer address',d,'address','textarea');
  issuer.append(addressField);
  field(issuer,'Issuer contact details',d,'contact','textarea');
  form.append(issuer);
  attachAddressLookup(address,{draft:d,fields:{street:'address',keys:['address'],elements:{address}}});
  const payment=node('div',null,'admin-fields');
  field(payment,'Payment terms',d,'paymentTerms','textarea');
  field(payment,'Bank / payment instructions',d,'bankDetails','textarea');
  form.append(node('h3','Payment details'),payment);
  const tax=node('div',null,'admin-fields');
  field(tax,'GST treatment',d,'gstMode','text',[['unconfirmed','Not confirmed'],['not-registered','Not registered — no GST'],['inclusive','Prices include GST'],['exclusive','Add GST to prices']]);
  field(tax,'GST rate (%)',d,'gstRate').inputMode='decimal';
  form.append(node('h3','GST'),tax);
  field(form,'I have confirmed the GST treatment for this organisation',d,'gstConfirmed','checkbox');
  form.append(node('p','The legal name and ABN are prefilled from TADSA’s published financial report. Confirm the financial settings before issuing invoices. Saved invoices retain their original details.','field-help'));
 },'business-settings','PUT',d=>{
  if(!/^\d+(\.\d{1,2})?$/.test(d.gstRate))throw Error('Enter a GST percentage with up to two decimal places.');
  const gstRateBps=d.gstMode==='not-registered'?0:Math.round(Number(d.gstRate)*100);
  return {requestId:d.requestId,version:d.version,issuerName:d.issuerName,abn:d.abn.replace(/\s/g,''),address:d.address,
   contact:d.contact,paymentTerms:d.paymentTerms,bankDetails:d.bankDetails,gstMode:d.gstMode,gstConfirmed:d.gstConfirmed,gstRateBps};
 });
}

async function renderBackups(view){
 const backups=await request('backups');
 const tools=node('div',null,'settings-card-grid');
 view.append(tools);
 editor(tools,'backup-create',{},'Create a backup',form=>form.append(node('p',backups.capabilities.import?'Capture this browser’s demonstration records and files. Keep exported backups private.':'Capture the current workspace before important changes.','field-help')),'backups','POST',d=>({requestId:d.requestId}));
 if(backups.capabilities.import){editor(tools,'backup-import',{},'Import a device backup',(form,d)=>{const f=field(form,'Choose an exported JSON backup',{},'file','file');f.accept='.json,application/json';f.required=!d.file&&!d.pending;f.onchange=()=>{d.file=f.files[0];};if(d.file)form.append(node('p',d.file.name));},'backups/import','POST',async d=>{if(!d.file)throw Error('Choose a backup file.');if(d.file.size>256*1024*1024)throw Error('Backup exceeds the 256 MB import limit. Your workspace has not changed.');let data;try{data=JSON.parse(await d.file.text());}catch{throw Error('This file is not readable JSON. Your current workspace has not changed.');}return {requestId:d.requestId,name:d.file.name,data};});}
 const section=node('section',null,'panel admin-card settings-backup');
 section.append(node('h2','Saved backups'),node('p','Download a backup or preview it before choosing whether to replace the workspace.','field-help'));
 view.append(section);
 if(!backups.items.length)section.append(node('p','No backups recorded yet.','field-help'));
 for(const backup of backups.items){const item=node('article',null,'backup-item');item.append(node('h3',backup.name),node('p',`${new Date(backup.createdAt).toLocaleString('en-AU')} · ${Math.ceil(backup.size/1024)} KB`));const tools=node('div',null,'actions'),feedback=node('div');feedback.setAttribute('role','status');item.append(tools,feedback);section.append(item);
  tools.append(action('Download backup',async()=>{try{const r=await fetch('/api/backups/'+encodeURIComponent(backup.id)+'/download');if(!r.ok)throw Error('Backup download failed.');const url=URL.createObjectURL(await r.blob()),a=node('a');a.href=url;a.download=backup.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){if(host.isSaving()){feedback.prepend(notice(e.message,true));return;}if(state.result)showPreview(state.result);else feedback.replaceChildren();feedback.prepend(notice(e.message,true));}}));
  const state=backupDrafts.get(backup.id)??{};backupDrafts.set(backup.id,state);
  let refreshRestoreControls=()=>{};
  const restoreLabels={preview:'Preview restore',activate:'Restore this backup',discard:'Discard restore preview'};
  const run=async(button,key,path,payload,done)=>{if(host.isSaving())return;host.setSaving(true);const controls=[...tools.querySelectorAll('button'),...feedback.querySelectorAll('button,input')].map(control=>({control,disabled:control.disabled}));for(const {control}of controls)control.disabled=true;state[key]??={requestId:crypto.randomUUID(),...payload};if(key==='preview')feedback.replaceChildren(notice('Preparing and checking restore candidate…'));else feedback.prepend(notice(key==='discard'?'Discarding restore preview…':'Restoring the selected backup…'));try{const result=await request(path,'POST',state[key]);done(result);delete state[key];}catch(e){if(e.status)delete state[key];if(key==='preview')feedback.replaceChildren(notice(e.message||'Result not confirmed. Retry the same action safely.',true));else feedback.prepend(notice(e.message||'Result not confirmed. Retry the same action safely.',true));button.textContent=state[key]?'Retry safely':restoreLabels[key];}finally{host.setSaving(false);for(const {control,disabled}of controls)if(control.isConnected)control.disabled=disabled;previewButton.disabled=Boolean(state.result?.ready||state.activate||state.discard);refreshRestoreControls();}};
  function showPreview(preview){feedback.replaceChildren();if(!preview.ready){feedback.append(notice('This backup did not pass the restore checks.',true));return;}feedback.append(node('h4','Restore preview ready'));const counts=node('dl',null,'review-list');for(const [name,count]of Object.entries(preview.counts||{})){counts.append(node('dt',backupCountLabels[name]??name.replaceAll('_',' ')),node('dd',String(count)));}feedback.append(counts);const label=node('label',null,'checkbox'),confirm=node('input');confirm.type='checkbox';confirm.checked=state.activate?.confirm===true;label.append(confirm,node('span','Replace the current workspace with this backup. Current unsaved changes will be discarded.'));feedback.append(label);const activate=action('Restore this backup',()=>{if(!confirm.checked){confirm.focus();return;}run(activate,'activate','backups/restore/'+encodeURIComponent(preview.previewId)+'/activate',{confirm:true},result=>{if(!result.restored)throw Error('Restore did not complete.');window.dispatchEvent(new Event('tadsa-workspace-restored'));location.reload();});});activate.disabled=true;confirm.onchange=()=>refreshRestoreControls();feedback.append(activate);const discard=action('Discard restore preview',()=>run(discard,'discard','backups/restore/'+encodeURIComponent(preview.previewId)+'/discard',{},result=>{if(!result.discarded)throw Error('Discard was not confirmed.');delete state.result;state.discarded=true;feedback.replaceChildren(notice('Restore preview discarded. Your current workspace has not changed.'));queueMicrotask(()=>{if(previewButton.isConnected)previewButton.focus();});}));feedback.append(discard);refreshRestoreControls=()=>{const pending=state.activate?'activate':state.discard?'discard':null;confirm.disabled=host.isSaving()||Boolean(pending);activate.disabled=host.isSaving()||pending==='discard'||(!confirm.checked&&!state.activate);discard.disabled=host.isSaving()||pending==='activate';if(state.activate)activate.textContent='Retry safely';if(state.discard)discard.textContent='Retry safely';};refreshRestoreControls();}
  const previewButton=action('Preview restore',()=>{if(state.result?.ready||state.activate||state.discard)return;return run(previewButton,'preview','backups/'+encodeURIComponent(backup.id)+'/restore-preview',{},result=>{state.result=result;delete state.discarded;showPreview(result);});});tools.append(previewButton);previewButton.disabled=Boolean(state.result?.ready||state.activate||state.discard);if(state.result)showPreview(state.result);else if(state.discarded)feedback.append(notice('Restore preview discarded. Your current workspace has not changed.'));
 }
}
