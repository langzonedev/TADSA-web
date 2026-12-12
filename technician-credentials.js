import {node,field,editor,action,link} from './project-care.js';
import {adelaideToday,credentialExpiry} from './credential-expiry.js';
export function renderCredentials(parent,id,current){
 const section=node('section',null,'panel credential-editor');section.append(node('h2','Qualifications, safety training and clearances'),node('p','Record relevant credentials and expiry dates. These entries are not an independent verification or a project-specific safety assessment. Do not enter passwords or identity-document numbers.','field-help'));parent.append(section);
 const due=['qualifications','safetyTraining','clearances'].flatMap(key=>current[key].map(row=>({...row,...credentialExpiry(row.expiresOn)}))).filter(row=>['expired','due'].includes(row.status));
 if(due.length){const warning=node('div',null,'message warning');warning.append(node('strong','Credentials need attention'),...due.map(row=>node('p',`${row.title}: ${row.label} (${row.expiresOn}).`)),link('View technician expiry report','reports/credentials'));section.before(warning);}
 editor(section,'credentials/'+id,{...current,qualifications:structuredClone(current.qualifications),safetyTraining:structuredClone(current.safetyTraining),clearances:structuredClone(current.clearances)},null,(f,d)=>{
  for(const [key,label]of [['qualifications','Qualifications'],['safetyTraining','Safety training'],['clearances','Clearances']]){
   const group=node('fieldset');group.append(node('legend',label));const rows=node('div');group.append(rows);const draw=()=>{rows.replaceChildren();d[key].forEach((row,i)=>{const box=node('div',null,'panel credential-row');field(box,`${label} ${i+1} title`,row,'title').required=true;field(box,`${label} ${i+1} issuer`,row,'issuer');field(box,`${label} ${i+1} expiry`,row,'expiresOn','date');const expiry=fieldStatus();function fieldStatus(){const status=node('p',undefined,'field-help');const refresh=()=>{const value=credentialExpiry(row.expiresOn,adelaideToday());status.textContent=value.label+(value.status==='expired'?' — review suitability before assigning work.':'');status.className=['expired','due'].includes(value.status)?'message warning':'field-help';};box.querySelector('input[type=date]').addEventListener('input',refresh);refresh();return status;}box.append(expiry);box.append(action('Remove '+label.toLowerCase()+' '+(i+1),()=>{d[key].splice(i,1);draw();f.dispatchEvent(new Event('input',{bubbles:true}));}));rows.append(box);});};draw();group.append(action('Add '+label.toLowerCase(),()=>{if(d[key].length>=20)return;d[key].push({title:'',issuer:'',expiresOn:''});draw();f.dispatchEvent(new Event('input',{bubbles:true}));}));f.append(group);
  }
  field(f,'Qualification notes',d,'notes','textarea').maxLength=1000;
 },`people/${id}/credentials`,'PUT',d=>Object.fromEntries(['requestId','version','qualifications','safetyTraining','clearances','notes'].map(k=>[k,d[k]])),{
  saveLabel:'Save qualifications & clearances',draftReview:{label:'qualifications & clearances'}
 });
 return due;
}
