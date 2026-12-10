import {node,action,notice} from './project-care.js';

async function openMailWindow(href,useDraft,feedback,context,showCopyOptions){
 // Reserve the tab while the click is active, before checking the saved recipients.
 const handoff=window.open('about:blank','_blank');
 if(!handoff){showCopyOptions();feedback.textContent='Your browser blocked the email window. Copy the fields into a new email, or allow pop-ups for the CRM and try again.';return;}
 handoff.opener=null;
 const tab=handoff.document;
 tab.documentElement.lang='en-AU';const title=context==='quote'?'Client quote email':'Assessment email';tab.title=title+' · TADSA';
 const style=tab.createElement('link');style.rel='stylesheet';style.href=new URL('./customer-feedback.css',import.meta.url).href;
 const viewport=tab.createElement('meta');viewport.name='viewport';viewport.content='width=device-width, initial-scale=1';
 tab.head.append(viewport,style);tab.body.className='assessment-mail-handoff';
 const heading=tab.createElement('h1'),progress=tab.createElement('p'),back=tab.createElement('button');
 heading.textContent=title;progress.setAttribute('role','status');progress.textContent='Checking the project and recipient details…';
 back.type='button';back.textContent='Return to '+context;back.onclick=()=>handoff.close();
 tab.body.append(heading,progress,back);
 const isHandoffTab=()=>{try{return !handoff.closed&&handoff.document===tab;}catch{return false;}};
 let launched=false;
 try{
  await useDraft(()=>{
   if(handoff.closed){feedback.textContent='Email window closed. Open it again or copy the fields below.';return;}
   if(!isHandoffTab())return;
   progress.textContent='Continue in your email app. If it did not open, return to the '+context+' to try again or copy the fields into webmail.';
   handoff.location.replace(href);launched=true;
   feedback.textContent='If your email app did not open, copy the fields into a new email.';
  });
 }finally{
  if(!launched&&isHandoffTab())handoff.close();
 }
}

export function showMail(parent,address,subject,body,nextStep,validate,isCurrent,context='assessment',invoker){
 const message=node('div',null,'assessment-mail-draft');
 const feedback=node('p',null,'field-help');
 const copyOptions=node('details',null,'mail-copy-options');
 const copySummary=node('summary','Copy fields for webmail');
 const copyActions=node('div',null,'actions');
 copyOptions.append(copySummary,copyActions);
 feedback.setAttribute('role','status');
 const current=()=>isCurrent()&&message.isConnected;
 let checking=false;
 async function useDraft(use){
  if(checking||!current())return;
  checking=true;
  try{await validate();if(current())await use();}
  catch(error){if(isCurrent())parent.replaceChildren(notice(error.message,true));}
  finally{checking=false;}
 }
 const open=action('Open in email app',()=>{
  if(checking||!current())return;
  const href='mailto:'+encodeURIComponent(address)+'?subject='+encodeURIComponent(subject)+'&body='+encodeURIComponent(body);
  return openMailWindow(href,useDraft,feedback,context,()=>{copyOptions.open=true;copySummary.focus();});
 });
 open.dataset.actionStyle='primary';
 const heading=node('h4','Review email draft');
 heading.tabIndex=-1;
 message.append(heading);
 const fields=node('div',null,'mail-review-fields');
 for(const [label,copyLabel,value] of [['To','recipient',address],['Subject','subject',subject],['Message','message',body]]){
  const wrapper=node('label',null,'workflow-field');
  const input=node(label==='Message'?'textarea':'input');input.readOnly=true;input.value=value;
  if(label==='Message')input.rows=6;
  wrapper.append(node('span',label,'field-label'),input);
  const copy=action('Copy '+copyLabel,()=>useDraft(async()=>{
   try{await navigator.clipboard.writeText(value);feedback.textContent=label+' copied.';}
   catch{input.focus();input.select();feedback.textContent=label+' selected. Use the Copy command on your device.';}
  }));
  fields.append(wrapper);copyActions.append(copy);
 }
 message.append(fields,node('p',nextStep,'field-help'),open,copyOptions,feedback);parent.replaceChildren(message);
 if(invoker&&document.activeElement===invoker)heading.focus();
}
