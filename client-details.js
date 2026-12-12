import {addressKey} from './location-geocode.js';
import {registerDraftSource,trackDraftForm,refreshDraftReview,baselineDraft,draftChanged} from './draft-review.js';
import {RESIDENTIAL_FIELDS,AUSTRALIAN_STATES,residentialAddressText} from './client-address.js';
import {attachAddressLookup} from './address-lookup.js';
import {reconcileContactDraft} from './contact-draft.js';
import {fieldLabel,formatValue} from './record-values.js';
import {requestInlineConfirmation} from './inline-confirmation.js';
import {configureParticipantNumber,editor,field as careField,action,request as careRequest} from './project-care.js';
const drafts=new Map();
registerDraftSource('client',()=>[...drafts].filter(([,d])=>d.dirty||d.pending).map(([key,d])=>({key,pending:Boolean(d.pending)})));
const ndisEditing=new Set();
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
export const clientDetailsHasDrafts=()=>[...drafts.values()].some(d=>d.dirty||d.pending);
export const clientNdisIsEditing=id=>ndisEditing.has(id);
export function clientNdisControl(client) {
  const ndis=el('div');ndis.className='client-ndis';ndis.append(el('strong','NDIS participant number'),el('p',client.ndis?.number||'Not recorded'));
  const editNdis=action('Edit NDIS number',()=>{ndisEditing.add(client.id);editNdis.hidden=true;ndisEditor.hidden=false;ndisEditor.querySelector('input')?.focus();});const ndisEditor=el('div');ndisEditor.hidden=!ndisEditing.has(client.id);editNdis.hidden=ndisEditing.has(client.id);ndis.append(editNdis,ndisEditor);
  editor(ndisEditor,'client-ndis/'+client.id,{number:client.ndis?.number||'',version:client.ndis?.version??0},null,(form,d)=>{const input=careField(form,'NDIS participant number',d,'number');configureParticipantNumber(input,client.ndis?.number);form.append(el('p','Enter nine digits, or leave the number blank. This number is shared across the client’s projects. It does not confirm funding or approval.'));},'clients/'+client.id+'/ndis','PUT',d=>({requestId:d.requestId,version:d.version,number:d.number}),{saveLabel:'Save NDIS number',draftReview:{label:'NDIS number'},onSaved:()=>ndisEditing.delete(client.id),reviewLabel:'Keep my reviewed NDIS number',reviewConflict:async d=>{const latest=await careRequest('clients/'+client.id+'/ndis');return {version:latest.version,message:'The saved NDIS number changed. Compare it with your draft before saving.',comparison:[['Latest saved number',latest.number||'Not recorded'],['Your draft',d.number||'Not recorded']]};}});
  return ndis;
}
export function clientHistory(client) {
  const history=el('section');history.className='panel client-history';history.append(el('h2','Client history'));
  if(!client.audit.length)history.append(el('p','No client history recorded.'));
  else{
    const entries=el('ol');entries.className='person-history-list';
    for(const event of client.audit){
      const item=el('li'),when=el('time',new Date(event.at).toLocaleString('en-AU',{timeZone:'Australia/Adelaide'}));
      when.dateTime=event.at;
      item.append(el('strong',event.action),when,el('span',event.actor));entries.append(item);
    }
    history.append(entries);
  }
  return history;
}
export function clientDetailsSummary(client) {
  const box=el('section');box.className='panel workflow-panel client-information';box.append(el('h2','Client information'));
  const d=client.details;box.append(el('p',`${d.reference} · ${d.complete?'Contact and addresses recorded':'Intake details incomplete'}`),clientNdisControl(client));
  box.append(el('p',`Preferred contact: ${d.preferredContact==='representative'?(client.contacts.find(p=>p.personId===d.representativePersonId)?.name||'Representative no longer linked — review required'):'Client'}`));
  if(d.contactNeeds)box.append(el('p',d.contactNeeds));
  const link=el('a','Edit contact preferences');link.className='button secondary';link.href='#client-details/'+client.id;box.append(link,clientHistory(client));return box;
}
export function savedContactAddressOption(parent,d,controls,contact){
  if(!contact?.addressLine1||d.residentialAddress)return;
  const street=contact.addressLine1;
  const values={residentialAddress:street,residentialAddressLine2:contact.addressLine2||'',residentialSuburb:contact.suburb||'',residentialState:contact.state||'',residentialPostcode:contact.postcode||''};
  const source=el('p','Saved contact address: '+Object.values(values).filter(Boolean).join(', '));
  source.className='field-help';parent.append(source);
  if((values.residentialState&&!AUSTRALIAN_STATES.includes(values.residentialState))||
     (values.residentialPostcode&&!/^\d{4}$/.test(values.residentialPostcode))||values.residentialSuburb.length>100||street.length>500){
    source.append(' Review this address and enter the residential details manually.');return;
  }
  const copy=el('button','Use saved contact address');copy.type='button';parent.append(copy);
  const keys=Object.keys(values),eventFor=control=>control.tagName==='SELECT'?'change':'input';
  const available=()=>{copy.disabled=Boolean(d.pending||keys.some(key=>d[key]));};
  copy.onclick=()=>{
    available();if(copy.disabled)return;
    for(const [key,value] of Object.entries(values)){
      controls[key].value=value;controls[key].dispatchEvent(new Event(eventFor(controls[key]),{bubbles:true}));
    }
    d.residentialGeocode=contact.geocode?.addressKey===addressKey(keys.map(key=>d[key]))?contact.geocode:null;
    available();controls.residentialAddress.focus();
  };
  for(const key of keys)controls[key].addEventListener(eventFor(controls[key]),available);
  available();
}
export async function renderClientDetails(view,id,host) {
  const client=await host.request('clients/'+id);const current=client.details;
  const [origin,originId]=host.recordReturn?.split('/')??[];
  const fromClient=origin==='client'&&originId===id||origin==='person'&&originId===client.person.id;
  const returnTo=(fromClient||origin==='project')?host.recordReturn:'client/'+id;
  const back=el('a','\u2190 Back to '+(origin==='project'?'project':client.person.name));
  back.href='#'+returnTo;back.className='breadcrumb';view.append(back);
  let profile=null,contactUnavailable=false;
  if(!current.residentialAddress)try{profile=await host.request('people/'+client.person.id+'/profile-details');}catch{contactUnavailable=true;}
  const previous=drafts.get(id);if(previous&&!previous.dirty&&!previous.pending&&previous.version!==current.version)drafts.delete(id);
  if(!drafts.has(id))drafts.set(id,{...current,name:client.person.name,email:client.person.email,phone:client.person.phone,dirty:false,pending:false});
  const d=reconcileContactDraft(drafts.get(id),client.person);baselineDraft(d,!d.dirty&&!d.pending);view.append(el('h1','Client contact and addresses'),el('p','Phone, email and name are shared with the person profile. Saving here updates that same contact record. Complete the address and preferred-contact details for intake.'));
  const form=el('form');trackDraftForm(form,'client',id,{label:'Client contact and addresses',context:client.person.name+' · '+client.id});form.className='panel workflow-panel form-grid';const status=el('div');status.setAttribute('role','status');
  const controls={};
  function field(key,label,max,type='text'){
    const wrap=el('label');wrap.className='workflow-field';wrap.append(el('span',label));const input=el(type==='textarea'?'textarea':'input');if(type!=='textarea')input.type=type;
    input.value=d[key]||'';input.maxLength=max;input.setAttribute('aria-label',label);input.addEventListener('input',()=>{d[key]=input.value;d.dirty=draftChanged(d);});wrap.append(input);form.append(wrap);controls[key]=input;
  }
  field('name','Client name',120);controls.name.required=true;field('email','Email',254,'email');field('phone','Phone',40,'tel');
  field('residentialAddress','Residential address',500,'textarea');controls.residentialAddress.required=true;
  field('residentialAddressLine2','Residential address line 2',250);
  const help=el('p','Keep existing address text as recorded. Enter suburb, state and postcode separately when known; these optional fields support search and reports.');help.className='field-help';form.append(help);
  field('residentialSuburb','Residential suburb',100);
  controls.residentialState=select('residentialState','Residential state',[['','Not recorded'],...AUSTRALIAN_STATES.map(state=>[state,state])]);
  field('residentialPostcode','Residential postcode',4);controls.residentialPostcode.inputMode='numeric';controls.residentialPostcode.pattern='[0-9]{4}';
  const contact=profile?.contact;
  if(contactUnavailable)form.append(el('p','The separate contact address could not be loaded. You can still enter and save the residential address manually.'));
  savedContactAddressOption(form,d,controls,contact);
  const same=el('label');const checkbox=el('input');checkbox.type='checkbox';checkbox.checked=d.sameAsResidential;same.append(checkbox,el('span','TADSA work address is the same as residential'));form.append(same);
  const workHelp=el('p','This is where TADSA will carry out the work. Enter a different address if another location is needed.');workHelp.className='field-help';form.append(workHelp);
  field('workAddress','TADSA work address',500,'textarea');
  attachAddressLookup(controls.residentialAddress,{draft:d,geoField:'residentialGeocode',fields:{street:'residentialAddress',suburb:'residentialSuburb',state:'residentialState',postcode:'residentialPostcode',keys:['residentialAddress',...RESIDENTIAL_FIELDS],elements:controls}});
  attachAddressLookup(controls.workAddress,{draft:d,geoField:'workGeocode',fields:{street:'workAddress',keys:['workAddress'],elements:controls}});
  const toggle=()=>{controls.workAddress.disabled=d.sameAsResidential;controls.workAddress.required=!d.sameAsResidential;};toggle();
  checkbox.addEventListener('change',()=>{d.sameAsResidential=checkbox.checked;d.workGeocode=null;d.dirty=draftChanged(d);toggle();});
  function select(key,label,items){const l=el('label');l.append(el('span',label));const s=el('select');s.setAttribute('aria-label',label);for(const [value,text]of items){const o=el('option',text);o.value=value;s.append(o);}s.value=d[key]||'';s.addEventListener('change',()=>{d[key]=key==='representativePersonId'?(s.value||null):s.value;d.dirty=draftChanged(d);});l.append(s);form.append(l);return s;}
  const preferred=select('preferredContact','Preferred contact',[['client','Client'],['representative','Linked representative']]);
  const rep=select('representativePersonId','Representative',[['','Choose linked contact'],...client.contacts.map(p=>[p.personId,`${p.name} — ${p.relationshipLabel||p.role}`])]);
  const repToggle=()=>{rep.disabled=d.preferredContact!=='representative';rep.required=!rep.disabled;};repToggle();preferred.addEventListener('change',repToggle);
  field('contactNeeds','Contact needs or preferences',1000,'textarea');form.append(status);
  if(d.version!==current.version){status.append(el('p','Saved details changed. Your draft is retained. Compare current values before retrying.'));const latest=el('dl');latest.className='review-list';const resolve=value=>client.contacts.find(c=>c.personId===value)?.name??value;for(const key of ['name','email','phone','residentialAddress','workAddress','sameAsResidential','preferredContact','representativePersonId','contactNeeds',...RESIDENTIAL_FIELDS]){const saved=['name','email','phone'].includes(key)?client.person[key]:current[key];if(JSON.stringify(saved)===JSON.stringify(d[key]))continue;latest.append(el('dt',fieldLabel(key)),el('dd',`Latest saved: ${formatValue(saved,key,resolve)}. Your draft: ${formatValue(d[key],key,resolve)}.`));}status.append(latest);const accept=el('button','Use latest version with my reviewed draft');accept.type='button';accept.onclick=()=>{d.version=current.version;d.saveUnconfirmed=false;d.reviewedConflict=true;status.replaceChildren(el('p','Latest version acknowledged. Review and save.'));};status.append(accept);}
  let discarding=false;
  const save=el('button','Save client details');save.type='submit';const cancel=el('button','Discard changes');cancel.type='button';cancel.onclick=async()=>{
    if(discarding||d.pending||host.isSaving?.()||!form.isConnected||drafts.get(id)!==d)return;
    if(d.dirty){discarding=true;const before=JSON.stringify(d),disabled=[...form.elements].map(n=>[n,n.disabled]),current=()=>form.isConnected&&drafts.get(id)===d&&!d.pending&&!host.isSaving?.()&&JSON.stringify(d)===before;for(const[n]of disabled)n.disabled=true;let confirmed=false;
      try{confirmed=await requestInlineConfirmation(cancel,{title:'Discard client details?',message:'Discard unsaved client details? Saved contact and address details will stay unchanged.',confirmLabel:'Discard changes',isCurrent:current});}
      finally{discarding=false;if(form.isConnected&&drafts.get(id)===d&&!d.pending&&!host.isSaving?.()){for(const[n,state]of disabled)n.disabled=state;cancel.focus({preventScroll:true});}}
      if(!confirmed||!current())return;
    }
    drafts.delete(id);location.hash=returnTo;
  };form.append(save,cancel);view.append(form);for(const event of ['input','change'])form.addEventListener(event,()=>{d.dirty=draftChanged(d);refreshDraftReview();});
  form.addEventListener('submit',async event=>{event.preventDefault();if(d.pending||discarding)return;d.pending=true;host.setSaving?.(true);const disabled=[...form.elements].map(n=>[n,n.disabled]);for(const[n]of disabled)n.disabled=true;status.replaceChildren(el('p','Saving…'));
    const body=Object.fromEntries(['version','name','email','phone','residentialAddress','workAddress','sameAsResidential','preferredContact','representativePersonId','contactNeeds',...RESIDENTIAL_FIELDS].map(k=>[k,d[k]]));if(d.preferredContact==='client')body.representativePersonId=null;
    body.residentialGeocode=d.residentialGeocode??null;if(!d.sameAsResidential)body.workGeocode=d.workGeocode??null;
    try{await host.request(`clients/${id}/details`,'PUT',body);drafts.delete(id);host.announce?.('Client details saved.');location.hash=returnTo;}
    catch(error){d.saveUnconfirmed=!error.status||Boolean(d.saveUnconfirmed);status.replaceChildren(el('p',error.message||'Save was not confirmed. Your draft is retained.'));if(error.status===409||!error.status){const reload=el('button','Compare latest saved details');reload.type='button';reload.onclick=()=>{view.replaceChildren();renderClientDetails(view,id,host).catch(e=>status.append(el('p',e.message)));};status.append(reload);}}
    finally{d.pending=false;d.dirty=draftChanged(d);refreshDraftReview();host.setSaving?.(false);for(const[n,state]of disabled)n.disabled=state;}
  });
}
