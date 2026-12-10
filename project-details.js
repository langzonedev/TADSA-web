import {node,field,editor,request} from './project-care.js';
import {createProjectDetails,createFreedomWheelsDetails} from './project-details-model.js';
import {referralRows} from './website-referral.js';
const payload=d=>Object.fromEntries(['requestId','version',...Object.keys(createProjectDetails())].map(k=>[k,d[k]]));
const labelSave=(entry,label)=>{const button=entry.form.querySelector('button[type=submit]');button.dataset.label=label;if(!entry.d.pending)button.textContent=label;};
export async function renderProjectDetails(view,id,context={}){
 const details=context.details??await request(`projects/${id}/admin-details`);
 if(details.websiteReferral){
  const referral=details.websiteReferral,section=node('details',null,'panel website-referral-readback'),list=node('dl',null,'review-list');
  section.append(node('summary','Website enquiry as received'),node('p','Received '+referral.receivedOn+'. These are the answers supplied on the website. Confirm contacts, funding and work approval separately.','field-help'));
  for(const [label,value] of referralRows(referral.answers))list.append(node('dt',label),node('dd',value));
  section.append(list);view.append(section);
 }
 const entry=editor(view,'project-admin/'+id,details,'Programme & follow-up',(form,d)=>{
  form.classList.add('project-programme-form');
  const schedule=node('div',null,'project-form-pair');
  form.append(schedule);
  const programme=field(schedule,'Programme',d,'programme','text',[['','Not recorded'],['TAD','TAD'],['FW','Freedom Wheels (FW)']]);
  const review=field(schedule,'Review date',d,'followUpOn','date');
  const reviewHelp=node('p','The project team shares this date. Two weeks is a useful starting point. After following up, add a case note and set the next review date. The project stage and target date stay as recorded.','field-help');
  reviewHelp.id='project-follow-up-help';review.setAttribute('aria-describedby',reviewHelp.id);
  form.append(reviewHelp);
  d.freedomWheels={...createFreedomWheelsDetails(),...d.freedomWheels};
  const bike=node('fieldset',null,'project-bike-specifications');bike.append(node('legend','Freedom Wheels bike details'));
  const measurements=node('div',null,'project-bike-fields');bike.append(measurements);
  const leg=field(measurements,'Inside leg measurement (cm)',d.freedomWheels,'insideLegCm');
  leg.inputMode='decimal';leg.maxLength=6;leg.pattern='[0-9]{1,3}([.][0-9]{1,2})?';leg.placeholder='e.g. 64.5';
  for(const [key,label] of [['bikeMake','Bike make'],['bikeSize','Bike size (include units)'],['bikeSerialNumber','Bike serial number'],['bikeSource','Bike supplied by'],['cycleType','Bike or trike'],['colour','Colour'],['pedalClips','Pedal clips'],['linkedPedals','Linked pedals'],['rearSteering','Rear steering'],['handlebars','Handlebars'],['backSupport','Back support'],['seat','Seat'],['notes','Bike specification notes']]){const input=field(measurements,label,d.freedomWheels,key,key==='notes'?'textarea':'text');input.maxLength=key==='notes'?2000:200;}
  bike.append(node('p','Record the supplied bike specification. These details do not replace an assessment or approval.','field-help'));
  const retained=node('p','Bike details are retained when the programme changes. Clear individual fields only if they are incorrect.','field-help');bike.append(retained);form.append(bike);
  const showBike=()=>{bike.hidden=d.programme!=='FW'&&!Object.values(d.freedomWheels).some(Boolean);retained.hidden=d.programme==='FW';};programme.addEventListener('change',showBike);showBike();
  const information=node('div',null,'project-programme-information');
  const assessment=node('div'),office=node('div');information.append(assessment,office);form.append(information);
  const instructions=field(assessment,'Assessment instructions for the technical team',d,'assessmentInstructions','textarea');instructions.maxLength=2000;
  assessment.append(node('p','These instructions appear on the assessment request. Include access arrangements and known safety concerns; an assessment does not authorise building or modifying equipment.','field-help'));
  const folder=field(office,'Project document folder link',d,'documentFolderUrl','url');folder.maxLength=2000;
  office.append(node('p','Paste the SharePoint folder link for this project. Documents stay in SharePoint; this link does not copy files or change access permissions. Check the project number before saving.','field-help'));
  if(details.documentFolderUrl){const a=node('a','Open project document folder','button secondary');a.href=details.documentFolderUrl;a.target='_blank';a.rel='noopener noreferrer';office.append(a);}
  field(office,'How the client heard of TADSA',d,'enquirySource','textarea');
 },`projects/${id}/admin-details`,'PUT',payload);labelSave(entry,'Save project details');
}
export async function renderProjectCoordinator(view,id){
 const [details,options]=await Promise.all([request(`projects/${id}/admin-details`),request('project-admin-options')]);
 const choices=[['','Not assigned'],...options.coordinators.map(a=>[a.id,a.displayName])];
 if(details.coordinatorAccountId&&!options.coordinators.some(a=>a.id===details.coordinatorAccountId))choices.push([details.coordinatorAccountId,'Previously assigned account (inactive or unavailable)']);
 const entry=editor(view,'project-coordinator/'+id,details,'Project coordinator',(form,d)=>{field(form,'Responsible operator',d,'coordinatorAccountId','text',choices);form.append(node('p','Select an application account responsible for following up this project. This is separate from the technical team.','field-help'));},`projects/${id}/admin-details`,'PUT',payload);labelSave(entry,'Save coordinator');
}
export async function renderProjectFeedback(view,id){
 const data=await request(`projects/${id}/feedback`);const local=new Date();const today=[local.getFullYear(),String(local.getMonth()+1).padStart(2,'0'),String(local.getDate()).padStart(2,'0')].join('-');
 const entry=editor(view,'project-feedback/'+id,{version:data.version,recordedOn:today,comments:'',followUpRequired:'unknown',completed:false},'Add customer feedback',(form,d)=>{
  form.classList.add('project-feedback-form');
  form.append(node('p','Record customer feedback separately from work sign-off and internal case notes. Feedback does not close a project or authorise rework.','field-help'));
  const facts=node('div',null,'project-form-pair');form.append(facts);
  field(facts,'Feedback date',d,'recordedOn','date').required=true;
  field(facts,'Does this feedback need follow-up?',d,'followUpRequired','text',[['unknown','Not yet decided'],['yes','Yes'],['no','No']]);
  const comments=field(form,'Customer feedback',d,'comments','textarea');comments.maxLength=4000;comments.required=true;
  field(form,'Completed feedback response',d,'completed','checkbox');
  form.append(node('p','Tick only for a completed customer response, not a contact attempt or internal note. The feedback date is used in reporting.','field-help'),
   node('p','Saved feedback remains in the record. Add a further entry to clarify or correct an earlier one.','field-help'));
 },`projects/${id}/feedback`,'POST',d=>Object.fromEntries(['requestId','version','recordedOn','comments','followUpRequired','completed'].map(k=>[k,d[k]])));labelSave(entry,'Record feedback');
 const history=node('section',null,'panel');history.append(node('h2','Customer feedback history'));view.append(history);if(!data.items.length)history.append(node('p','No customer feedback recorded.'));
 for(const item of data.items){const row=node('article',null,'case-note');row.append(node('h3',new Date(item.recordedOn+'T12:00:00').toLocaleDateString('en-AU')),node('p',item.comments),node('p',item.completed===true?'Completed feedback response':item.completed===false?'Not a completed response':'Response completion not recorded'),node('p','Follow-up: '+({unknown:'not yet decided',yes:'required',no:'not required'}[item.followUpRequired])),node('p',`${item.actor.displayName} · Recorded ${new Date(item.at).toLocaleString('en-AU')}`,'field-help'));history.append(row);}
}
