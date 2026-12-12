import {costDraftTotal,drawCostEntry,costReturnInput,usesMemberReturns} from './technician-returns.js';
export {costDraftTotal,quoteCostDraft} from './technician-returns.js';
import {node,field,editor,notice,request,link,action} from './project-care.js';
import {lifecycleReturnTargets,lifecycleCostTypes,lifecycleCostLabels,quoteRevisionScope,requiresBuildPayment} from './lifecycle-model.js';
import {clientQuoteUnavailableReason,renderFinancePack,renderWorkflowRequestDownloads} from './finance-pack.js';
import {renderAssessmentWorkspace} from './assessment-workspace.js';
import {createRecordPicker} from './record-picker.js';
import {pendingDrafts} from './draft-review.js';

const assessmentReferenceChoices=new Map();
let narrowReferenceLayout;

function setReferenceOpen(reference){
 const preferred=assessmentReferenceChoices.get(reference.dataset.projectId);
 const open=preferred??!narrowReferenceLayout?.matches;
 // A resize must not hide the link that currently has keyboard focus.
 const focused=document.activeElement;
 reference.open=open||(reference.contains(focused)&&!reference.firstElementChild.contains(focused));
}

function assessmentReference(projectId,hasTechnician){
 if(!narrowReferenceLayout&&window.matchMedia){
  narrowReferenceLayout=window.matchMedia('(max-width: 1000px)');
  narrowReferenceLayout.addEventListener('change',()=>{
   for(const reference of document.querySelectorAll('.assessment-reference'))setReferenceOpen(reference);
  });
 }
 const reference=node('details',null,'panel task-evidence assessment-reference');
 reference.dataset.projectId=projectId;
 const summary=node('summary',hasTechnician?'Project context':'Project context · Lead technician not assigned');
 summary.addEventListener('click',()=>assessmentReferenceChoices.set(projectId,!reference.open));
 reference.append(summary);setReferenceOpen(reference);
 return reference;
}
const names={enquiry:'Enquiry',assessment:'Assessment',assessment_review:'Assessment review',quote:'Costing and quote',peer_review:'Technical peer review',client_acceptance:'Client acceptance',finance_clearance:'Finance clearance',work_request:'Work Request',work:'Technical work',customer_signoff:'Customer sign-off',finance_handoff:'Cost summary to Finance',finance_finalisation:'Finance finalisation',ready_to_close:'Ready to close',closed:'Closed'};
const actionNames={memberNoCosts:'Technician confirmed no costs',returnPayment:'Technician reimbursement recorded',returnNoPayment:'No payment authorised',finaliseCostSummary:'All returns received',reviseCostSummary:'Cost summary reopened',assessmentPackPrepared:'Assessment documents saved',assessmentRequestSent:'Assessment request sent',begin:'Guided workflow started',assessmentDecision:'Assessment decision',assessmentComplete:'Assessment completed',assessmentReview:'Assessment reviewed',workRequest:'Work Request sent',financeHandoff:'Cost summary sent to Finance',quote:'Quote saved',issueQuote:'Quote sent recorded',peerReview:'Technical peer review',acceptQuote:'Client acceptance',revise:'Quote revision requested',returnTo:'Returned to an earlier step',financeClearance:'Finance clearance',work:'Technical work updated',signoff:'Customer sign-off',costReturn:'Actual cost return',financeFinalise:'Finance finalisation',close:'Project closed',cancel:'Project cancelled',reopen:'Project reopened'};
const money=value=>new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD'}).format((value??0)/100);
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Adelaide'}).format(new Date());
const costOptions=()=>lifecycleCostTypes.map(type=>[type,lifecycleCostLabels[type]]);
export function costComparison(actual,quote){return quote?`Difference from latest quote: ${money(actual-quote.totalCents)}`:'Quote comparison unavailable — no quote recorded.';}
// Rebase only unchanged decisions or the same quote's sole intervening send event.
// A changed quote, approval, work decision or cancellation requires fresh review.
export function lifecycleConflictReview(baseline,latest,actionName){
 let before;try{before=JSON.parse(baseline);}catch{return {canKeep:false};}
 const same=JSON.stringify(before)===JSON.stringify(latest.state);
 const stripSent=state=>{const copy=structuredClone(state);copy.history=copy.history.filter(event=>event.action!=='issueQuote');return copy;};
 const sentOnly=actionName==='acceptQuote'&&before?.stage==='client_acceptance'&&latest.state?.stage==='client_acceptance'&&JSON.stringify(stripSent(before))===JSON.stringify(stripSent(latest.state));
 const describe=state=>state?.quotes?.at(-1)?`Revision ${state.quotes.at(-1).version} · ${money(state.quotes.at(-1).totalCents)} · ${names[state.stage]??state.stage}`:'No quote recorded';
 return {version:latest.version,baseline:JSON.stringify(latest.state),canKeep:same||sentOnly,comparison:[['Draft started from',describe(before)],['Latest saved workflow',describe(latest.state)],['Latest event',actionNames[latest.state?.history?.at(-1)?.action]??'No recorded event']],message:same||sentOnly?'Compare the latest saved details below. Your entries are retained. Continuing loads the latest project before you explicitly save again.':'The workflow changed, so this draft cannot safely approve or replace it. Your entries are shown below. Review the latest workflow before starting a fresh decision.'};
}
export function workflowFollowUp(state,date,todayDate=today()){
 if(!state||state.closed||state.cancellation)return null;
 const prompts={assessment:'Arrange or follow up the assessment report.',client_acceptance:'Follow up the client’s response to the current quote.',finance_clearance:'Follow up Finance’s recorded payment confirmation and the project’s payment requirements.',customer_signoff:'Follow up acceptance of the completed work.',finance_finalisation:'Follow up cost returns, receipts and Finance’s final confirmation.'};
 let prompt=prompts[state.stage];if(!prompt)return null;
 if(state.stage==='client_acceptance'&&!state.history?.some(e=>e.action==='issueQuote'&&e.data.quoteVersion===state.quotes?.at(-1)?.version))prompt='Prepare the reviewed quote for the client and record when it is sent.';
 const timing=!date?'No follow-up date recorded.':date<todayDate?'Follow-up overdue: '+date:date===todayDate?'Follow-up due today: '+date:'Next follow-up: '+date;
 return {prompt,timing};
}
function stageSection(parent,label,isCurrent){const d=node('details',null,'care-details lifecycle-section');d.append(node('summary',label));d.open=isCurrent;parent.append(d);return d;}
function savedScope(current,quote){
 const scope=quoteRevisionScope(current,quote);
 return node('p',scope?'Quoted work: '+scope:'Original work description unavailable for this revision.');
}
function lifecycleForm(parent,id,current,actionName,label,initial,draw,data,onSaved){
 const result=editor(parent,'lifecycle/'+id+'/'+actionName,{...initial,version:current.version,lifecycleBaseline:JSON.stringify(current.state)},null,draw,`projects/${id}/lifecycle`,'PUT',d=>({requestId:d.requestId,version:d.version,action:actionName,data:data(d)}),{
  onSaved:()=>onSaved?.(actionName),
  async reviewConflict(d){
   const latest=await request(`projects/${id}/lifecycle`);
   const review=lifecycleConflictReview(d.lifecycleBaseline,latest,actionName);
   review.comparison??=[];for(const [key,label] of [['acceptedBy','Client / representative'],['reference','Confirmation reference'],['date','Confirmation date'],['notes','Notes'],['reason','Reason']])if(d[key])review.comparison.push(['Your draft: '+label,String(d[key])]);return review;
  },
  reviewLabel:'Load latest project and keep my draft',
  onAcceptReview(d,review){d.lifecycleBaseline=review.baseline;}
 });
 const save=result.form.querySelector('button[type=submit]');save.textContent=label;save.dataset.label=label;return result;
}
function noteField(f,d,label='Notes'){return field(f,label,d,'notes','textarea');}
function existingPerson(f,d,label,key){
 const picker=createRecordPicker({label,kind:'people',selectedId:d[key+'Id']??'',required:true,onChange(id,item){d[key+'Id']=id;d[key]=item?.name??'';f.dispatchEvent(new Event('change',{bubbles:true}));}});f.append(picker.element);
 f.append(node('p','Select the existing person who gave approval. Their name is retained with this decision; selecting them does not grant account permissions.','field-help'));
}
function evidence(f,d,whoLabel,dateKey,parties=[]){
 const choices=[...new Set(parties.map(person=>person.name).filter(Boolean))];
 const chosen=choices.includes(d.acceptedBy)?d.acceptedBy:'__other';d.acceptedByChoice??=chosen;
 const select=field(f,whoLabel,d,'acceptedByChoice','text',[...choices.map(name=>[name,name]),['__other','Another authorised representative']]);
 d.otherRepresentative??=choices.includes(d.acceptedBy)?'':d.acceptedBy;
 const other=field(f,'Other representative name',d,'otherRepresentative');const update=()=>{const isOther=select.value==='__other';other.closest('label').hidden=!isOther;other.required=isOther;d.acceptedBy=isOther?d.otherRepresentative:select.value;};select.addEventListener('change',update);other.addEventListener('input',update);update();
 field(f,'Confirmation reference',d,'reference').required=true;field(f,'Confirmation date',d,dateKey,'date').required=true;
}
export async function financeRecordingAccess(stage,read=request){
 if(!['finance_clearance','finance_finalisation','finance_status'].includes(stage))return {allowed:true};
 let status;try{status=await read('auth/status');}catch{return {allowed:false,message:'Your account role could not be confirmed. Sign in or refresh before an account administrator records Finance’s confirmation.'};}
 if(status?.configured===false||(status?.configured===true&&status.authenticated===true&&status.user?.role==='administrator'))return {allowed:true};
 if(stage==='finance_status')return {allowed:false,message:'An account administrator can record invoice and payment details after checking the Finance records.'};
 return {allowed:false,message:'An account administrator must record '+(stage==='finance_clearance'?'Finance clearance':'Finance finalisation')+'. Ask an account administrator to review Finance’s confirmation and record it here. Saved evidence and Finance documents remain available below.'};
}
// A project's workflow needs its own parties and recorded reviewers, not every
// fully hydrated person and their project history in the organisation.
export async function loadLifecyclePeople(project,state,read=request){
 const people=new Map((project.relationships??[]).filter(p=>p.type==='person').map(p=>[p.id,{id:p.id,name:p.name}]));
 if(project.clientName)people.set('client:'+project.clientId,{id:'client:'+project.clientId,name:project.clientName});
 const reviewerIds=[...new Set((state.history??[]).filter(e=>e.action==='peerReview'&&e.data?.reviewerId).map(e=>e.data.reviewerId))].filter(id=>!people.has(id));
 for(let i=0;i<reviewerIds.length;i+=4){
  const ids=reviewerIds.slice(i,i+4),results=await Promise.allSettled(ids.map(id=>read('selections/people/'+encodeURIComponent(id))));
  results.forEach((result,index)=>{if(result.status==='fulfilled'&&result.value.item?.name)people.set(ids[index],result.value.item);});
 }
 return {items:[...people.values()]};
}
export async function renderLifecycle(parent,project,options={}){
 const current=options.current??await request(`projects/${project.id}/lifecycle`),id=project.id;
 const form=(...args)=>lifecycleForm(...args,options.onSaved);
 const closedHistorical=!current.managed&&project.status==='closed';
 const declinedEnquiry=current.state?.cancellation?.closedWithoutFinance===true;
 const box=node('section',null,'panel lifecycle-panel');box.append(node('h2',declinedEnquiry?'Cancelled enquiry':closedHistorical?'Closed historical project':current.managed?(names[current.effectiveStage??current.state.stage]||'Project workflow'):'Start guided workflow'));parent.append(box);
 if(closedHistorical){box.append(node('p','This project is closed and keeps its previous records. Review its details and history. To start guided workflow, first reopen it through Details → Edit project, following the agreed project policy.'));return current;}
 if(!current.managed){box.append(node('p','This existing project keeps its previous records. Start the guided workflow when you are ready to record assessment, quote, Finance and sign-off in this project. Nothing is merged or discarded.'));form(box,id,current,'begin','Use guided workflow',{},f=>f.append(node('p','Existing files, notes, invoices and project number stay with this project. Previous approvals are not assumed to approve a new quote.','field-help')),()=>({}));return current;}
 const s=current.state,quote=s.quotes.at(-1),stage=current.effectiveStage??s.stage;
 const financeAccess=await financeRecordingAccess(stage);
 const stages=Object.keys(names).filter(key=>key!=='closed'&&(s.schema===2?key!=='peer_review'&&(key!=='finance_clearance'||requiresBuildPayment(s,{programme:current.programme??''})):!['assessment_review','work_request','finance_handoff'].includes(key)));
 if(stage==='closed'&&!declinedEnquiry)box.append(node('p','Workflow complete','field-help'));
 const guidance={enquiry:'Decide whether an assessment is needed before preparing a quote.',assessment:'Arrange the assessment, add its documents, then record the findings.',assessment_review:'Review the assessment for engineering quality, safety and costs before quoting.',work_request:'Prepare and send the Work Request for the accepted quote. This is the recorded authorisation to carry out the work.',quote:'Record the proposed work and estimated costs for technical review.',peer_review:'Have a technical member review this solution and its costing.',client_acceptance:'Share the reviewed quote, then record the client’s confirmation.',finance_clearance:requiresBuildPayment(s,{programme:current.programme??''})?'Invoice before build: Finance must confirm payment received for this quote before purchasing or building. Assessment can proceed before payment.':'Prepare the invoice and Finance handoff. Record Finance’s payment confirmation or approved exception before work starts.',work:'Record progress and hours, then confirm the work is complete.',customer_signoff:'Record the customer’s acceptance of the completed work.',finance_handoff:'Record the actual cost return, review the cost summary and record when it is sent to Finance.',finance_finalisation:s.costReturns?.length?'Send the final costs to Finance, then record their confirmation.':'Record the technician’s actual costs first. Finance confirmation follows this step.',ready_to_close:'Finance is finalised. Add a closure note to complete the project.',closed:'The complete project record, notes and files remain available.'};
 if(!declinedEnquiry&&!(stage==='assessment'&&s.assessmentPack)){
  const prompt=current.canCancelEnquiryWithoutFinance?'Review the request against TADSA’s remit. Accept it to begin the project under this reference, or decline it and record the reason.':guidance[stage];
  box.append(node('p',prompt,'field-help'));
 }
 const recordTarget=options.recordTarget??stageSection(parent,'Project record',false),actionsTarget=options.actionsTarget??stageSection(parent,'Project actions',false);
 const holdReasons=(current.workGate?.reasons??[]).filter(r=>/hold|stop/i.test(r));if(holdReasons.length)box.append(notice(holdReasons.join(' ')));else if(stage==='work'&&current.workGate?.reasons?.length)box.append(notice(current.workGate.reasons.join(' ')));if(s.revisionRequested)box.append(notice('Changes to address: '+s.revisionRequested.reason));
 if(current.workGate?.reasons?.some(r=>/hold|stop/i.test(r)))box.append(link('Review hold or client stop','operations/'+id+'/holds'));
 const [technicians,contacts,adminDetails]=await Promise.all([stage==='peer_review'?request('technicians'):{items:(project.relationships??[]).filter(person=>person.role==='Technician')},loadLifecyclePeople(project,s),options.adminDetails??request(`projects/${id}/admin-details`)]);
 const isFreedomWheels=adminDetails.programme==='FW',delivery=s.history.findLast(e=>e.action==='work'&&e.data.deliveredOn)?.data;
 const followUp=workflowFollowUp(s,adminDetails.followUpOn);
 if(followUp){
  const panel=node('div',null,'workflow-follow-up');
  panel.append(node('p',followUp.timing));
  if(options.openFollowUp){
   const followUpAction=action('Update follow-up date',options.openFollowUp);
   followUpAction.dataset.actionStyle='secondary';
   followUpAction.classList.add('workflow-follow-up-action');
   panel.append(followUpAction);
  }
  box.append(panel);
 }
 const partyList=node('datalist');partyList.id='lifecycle-parties';for(const person of contacts.items){const option=node('option');option.value=person.name;partyList.append(option);}box.append(partyList);
 const currentQuote=quote?`Revision ${quote.version} · ${money(quote.totalCents)}`:'No quote yet';
 if(options.contextTarget){
  const tech=technicians.items.find(t=>t.id===project.coordination?.technicianId);
  const context=options.contextTarget;
  const brief=stage==='assessment'?assessmentReference(project.id,Boolean(tech)):node('section',null,'panel task-evidence');
  if(stage!=='assessment')brief.append(node('h2','Project context'));
  brief.append(node('p',project.summary||project.title));
  brief.append(node('p','Client: '+project.clientName),tech?link('Lead technician: '+tech.name,'person/'+tech.id):node('p','Lead technician not assigned.','field-help'));
  if(project.coordination?.requiredSkills?.length)brief.append(node('p','Required skills: '+project.coordination.requiredSkills.join(', ')));
  if(['enquiry','assessment','quote','work','customer_signoff'].includes(stage))context.append(brief);
  if(s.assessment&&['quote','peer_review'].includes(stage)){const findings=node('section',null,'panel task-evidence');findings.append(node('h2','Assessment findings'),node('p',s.assessment.notes||'Assessment recorded.'));context.append(findings);}
  if(quote&&['peer_review','client_acceptance','finance_clearance','finance_finalisation','ready_to_close'].includes(stage)){const evidence=node('section',null,'panel task-evidence quote-evidence');evidence.append(node('h2','Quote revision '+quote.version),savedScope(current,quote));for(const line of quote.lines){const row=node('div',null,'quote-evidence-line');row.append(node('span',line.description),node('strong',money(line.amountCents??Math.round(line.quantityMilli*line.unitPriceCents/1000))));evidence.append(row,node('small',`${lifecycleCostLabels[line.type]??line.type} · ${line.quantityMilli/1000} × ${money(line.unitPriceCents)}`));}evidence.append(node('p','Quote total: '+money(quote.totalCents)));if(quote.notes)evidence.append(node('p',quote.notes));if(s.acceptance)evidence.append(node('p','Accepted by '+s.acceptance.acceptedBy+' · '+s.acceptance.date));context.prepend(evidence);}
  if(stage==='customer_signoff'&&s.work?.notes)brief.append(node('h3','Work completion notes'),node('p',s.work.notes));
  if(['finance_clearance','finance_finalisation','ready_to_close'].includes(stage)){
   const [ops,plan]=await Promise.all([options.operations??request(`projects/${id}/operations`),options.workPlan??request(`projects/${id}/work-plan`)]);
   const financial=node('section',null,'panel task-evidence');financial.append(node('h2','Invoices and recorded receipts'));
   if(!ops.invoices.length)financial.append(node('p','No draft invoice recorded.'));
   for(const invoice of ops.invoices){const total=invoice.snapshot?.totalCents??invoice.totalCents??0,paid=(plan.payments??[]).filter(p=>p.invoiceId===invoice.id).reduce((sum,p)=>sum+p.amountCents,0);financial.append(node('p',`${invoice.number} · ${money(total)} · Received ${money(paid)} · Outstanding ${money(total-paid)}`));}
   if(s.costReturns?.length){const actual=s.costReturns.at(-1);financial.append(node('p','Actual cost return: '+money(actual.totalCents)),node('p',costComparison(actual.totalCents,quote)));}
   const outstanding=ops.invoices.reduce((sum,invoice)=>sum+Math.max(0,(invoice.snapshot?.totalCents??invoice.totalCents??0)-(plan.payments??[]).filter(p=>p.invoiceId===invoice.id).reduce((n,p)=>n+p.amountCents,0)),0);if(outstanding>0){financial.append(notice(money(outstanding)+' remains unmatched by recorded receipts against draft invoices. Check Finance’s reconciliation before finalising or closing; record its reference and explanation. A draft balance is not proof of an unpaid debt.'),link('Review invoices and record receipts','project/'+id+'/costs'));}financial.append(node('p','External Finance clearance and recorded receipts are separate records. Receipts can still be recorded after Finance finalisation while the project is open.','field-help'));context.append(financial);
  }
 }

 if(declinedEnquiry){
  const recorded=s.cancellation;
  const actor=typeof recorded.actor==='string'?recorded.actor:recorded.actor?.displayName;
  box.append(node('h3','Cancellation reason'),node('p',recorded.reason),node('p',`Recorded by ${actor||'Operator'} · ${new Date(recorded.at).toLocaleString('en-AU',{timeZone:'Australia/Adelaide'})}`,'field-help'));
 }else if(s.cancellation){box.append(notice('Cancelled: '+s.cancellation.reason+'. Retain any incurred costs and finalise the Finance handoff before closing.'));}
 const returnTargets=lifecycleReturnTargets(s);
 if(returnTargets.length){
  const returnPanel=node('section',null,'workflow-return');
  const reveal=action('Return to an earlier step',()=>{returnPanel.hidden=!returnPanel.hidden;reveal.textContent=returnPanel.hidden?'Return to an earlier step':'Continue current step';reveal.setAttribute('aria-expanded',String(!returnPanel.hidden));const active=box.querySelector('.lifecycle-current-step');if(active)active.hidden=!returnPanel.hidden;if(!returnPanel.hidden)returnPanel.querySelector('select')?.focus();});reveal.classList.add('workflow-return-action');reveal.setAttribute('aria-expanded','false');returnPanel.hidden=true;
  box.append(reveal,returnPanel);
  form(returnPanel,id,current,'returnTo','Return to selected step',{target:returnTargets.includes('quote')?'quote':returnTargets.at(-1),reason:''},(f,d)=>{
   const picker=field(f,'Step to revisit',d,'target','text',returnTargets.map(target=>[target,names[target]]));
   field(f,'Reason for returning',d,'reason','textarea').required=true;
   const impact=node('p',null,'message warning');f.append(impact);
   const nextStep=node('p',null,'field-help');
   f.append(nextStep);
   const update=()=>{
    impact.textContent=['enquiry','assessment','quote'].includes(picker.value)?'A new quote revision will need technical review, client acceptance and Finance clearance. Any work already started pauses. Earlier quotes, comments, files, invoices and receipts remain in the record.':'This step and later confirmations must be recorded again. Earlier history, files, invoices and receipts remain in the record.';
    nextStep.hidden=picker.value!=='enquiry';
    nextStep.textContent=s.schema===2?'Returning to Enquiry reopens the assessment decision. Saving that decision starts Assessment if it is needed, or goes to Assessment review if it is skipped.':'Returning to Enquiry reopens the assessment decision.';
   };
   picker.addEventListener('change',update);update();
  },d=>({target:d.target,reason:d.reason}));
 }
 const assessment=stageSection(box,'Assessment (AP)',['enquiry','assessment','assessment_review'].includes(stage));

 if(s.assessmentDecision)assessment.append(node('p',s.assessmentDecision.required?'Assessment required':'Assessment not required — '+s.assessmentDecision.reason));
 if(s.assessment){assessment.append(node('p',s.assessment.notes||'Assessment recorded.'));const estimate=s.assessment.estimate;if(estimate){const entries=[['Materials',estimate.materialCostCents===undefined?'Not recorded':money(estimate.materialCostCents)],['Work time',estimate.workMinutes===undefined?'Not recorded':estimate.workMinutes/60+' hours'],['Return travel time',estimate.travelMinutes===undefined?'Not recorded':estimate.travelMinutes/60+' hours'],['Travel distance',estimate.travelDistanceMilliKm===undefined?'Not recorded':estimate.travelDistanceMilliKm/1000+' km']];for(const [label,value]of entries)assessment.append(node('p',label+': '+value));}}
 if(stage==='assessment_review'&&s.assessmentReview?.approved===false){const feedback=notice('The latest assessment review requires changes. Quotation remains blocked. Use Return to an earlier step to update the assessment, then record a fresh review.');feedback.classList.add('warning');assessment.append(feedback,node('h3','Latest review feedback'),node('p',s.assessmentReview.notes),node('p','Evidence: '+s.assessmentReview.reference+' · '+s.assessmentReview.reviewedOn,'field-help'));}
 if(stage==='enquiry'){
  if(current.canCancelEnquiryWithoutFinance)assessment.append(node('h3','Accept enquiry'));
  const previousDecision=s.history.findLast(item=>item.action==='assessmentDecision')?.data;
  form(assessment,id,current,'assessmentDecision','Save assessment decision',{required:(previousDecision?.required??true)?'yes':'no',reason:previousDecision?.reason??''},(f,d)=>{
   const choice=field(f,'Assessment needed?',d,'required','text',[['yes','Yes — arrange an assessment'],['no','No — proceed with available information']]);
   field(f,'Assessment decision reason',d,'reason','textarea').required=true;
   const nextStep=node('p',null,'field-help');
   nextStep.id='assessment-decision-next-step';
   choice.setAttribute('aria-describedby',nextStep.id);
   const explainNextStep=()=>{
    nextStep.textContent=choice.value==='yes'
     ?'After saving, the next step is Assessment.'
     :s.schema===2
      ?'After saving, the next step is Assessment review. Engineering quality, safety and costs still need to be reviewed before preparing a quote.'
      :'After saving, the next step is Costing and quote.';
   };
   choice.addEventListener('change',explainNextStep);
   explainNextStep();
   f.append(node('p','Record why an assessment is needed, or why the available information is sufficient to proceed without one.','field-help'),nextStep);
  },d=>({required:d.required==='yes',reason:d.reason}));
  if(current.canCancelEnquiryWithoutFinance&&options.openAction){
   assessment.append(node('h3','Outside TADSA’s remit'),action('Decline enquiry',()=>options.openAction('Cancel this enquiry')));
  }
 }
 if(stage==='assessment'){
  await renderAssessmentWorkspace(assessment,project,current,options);
  const findings=node('details',null,'care-details workflow-disclosure');findings.append(node('summary','Record the returned assessment report'));
  if(s.assessmentDispatch){
   findings.open=true;
   findings.classList.add('workflow-report-next');
   assessment.insertBefore(findings,assessment.querySelector('.assessment-workspace'));
  }else assessment.append(findings);
  if(options.openFiles)findings.append(action('Upload assessment report and supporting files',options.openFiles));
  const priorEstimate=s.history.findLast(item=>item.action==='assessmentComplete')?.data.estimate??{};form(findings,id,current,'assessmentComplete','Complete assessment',{notes:s.history.findLast(item=>item.action==='assessmentComplete')?.data.notes??'',materialCost:priorEstimate.materialCostCents===undefined?'':String(priorEstimate.materialCostCents/100),workHours:priorEstimate.workMinutes===undefined?'':String(Math.round(priorEstimate.workMinutes/60*1000)/1000),travelHours:priorEstimate.travelMinutes===undefined?'':String(Math.round(priorEstimate.travelMinutes/60*1000)/1000),travelDistance:priorEstimate.travelDistanceMilliKm===undefined?'':String(priorEstimate.travelDistanceMilliKm/1000)},(f,d)=>{noteField(f,d,'Assessment findings and safety considerations').required=true;field(f,'Estimated material costs ($ AUD)',d,'materialCost').inputMode='decimal';field(f,'Estimated work hours',d,'workHours').inputMode='decimal';field(f,'Estimated travel hours (return travel)',d,'travelHours').inputMode='decimal';field(f,'Estimated total travel distance (km)',d,'travelDistance').inputMode='decimal';f.append(node('p','Enter the technical member’s estimates when available. Leave unknown values blank. These are quote inputs, not actual expense reimbursements; no mileage rate is inferred.','field-help'));},d=>{const estimate={};for(const [key,fieldName,multiplier] of [['materialCostCents','materialCost',100],['workMinutes','workHours',60],['travelMinutes','travelHours',60],['travelDistanceMilliKm','travelDistance',1000]])if(d[fieldName]!==''){if(!/^\d+(\.\d{1,3})?$/.test(d[fieldName]))throw Error('Enter valid positive estimates or leave unknown values blank.');estimate[key]=Math.round(Number(d[fieldName])*multiplier);}return {notes:d.notes,...(Object.keys(estimate).length?{estimate}:{})};});
 }
 if(stage==='assessment_review')form(assessment,id,current,'assessmentReview','Record assessment review',{approved:'yes',qualityReviewed:false,safetyReviewed:false,costsReviewed:false,reference:'',reviewedOn:today(),notes:''},(f,d)=>{field(f,'Engineering quality reviewed',d,'qualityReviewed','checkbox').required=true;field(f,'Safety reviewed',d,'safetyReviewed','checkbox').required=true;field(f,'Costs reviewed',d,'costsReviewed','checkbox').required=true;field(f,'Assessment review decision',d,'approved','text',[['yes','Approved for quotation'],['no','Changes required']]);field(f,'Assessment review evidence reference',d,'reference').required=true;f.append(node('p','Enter the filename of the report you reviewed, or the date and author of the case note recording the review. Supporting documents can be added in Files at any stage.','field-help'));field(f,'Assessment reviewed on',d,'reviewedOn','date').required=true;noteField(f,d,'Assessment review notes').required=true;f.append(node('p','The logged-in coordinator records the review. Keep the assessment report and supporting documents in Project files.','field-help'));},d=>({approved:d.approved==='yes',qualityReviewed:d.qualityReviewed,safetyReviewed:d.safetyReviewed,costsReviewed:d.costsReviewed,reference:d.reference,reviewedOn:d.reviewedOn,notes:d.notes}));
 const costing=stageSection(box,'Costing, quote and technical review',stage==='quote'||stage==='peer_review');costing.hidden=!quote&&!['quote','peer_review'].includes(stage);costing.append(node('p',currentQuote));if(quote?.pricing)costing.append(node('p','Product manager approval: '+quote.pricing.approvedBy+' · '+quote.pricing.approvedOn+' · '+quote.pricing.approvalReference),node('p','Approved service charge included: '+money(quote.pricing.serviceChargeCents)),node('p','Invoice before build: '+(quote.pricing.invoiceBeforeBuild?'Required; current payment confirmation is needed before purchasing/building.':'No; final invoice after completion.')));
 if(quote)costing.append(savedScope(current,quote));
 if(quote&&!options.contextTarget){const list=node('dl',null,'quote-summary');for(const l of quote.lines){list.append(node('dt',l.description),node('dd',`${l.quantityMilli/1000} × ${money(l.unitPriceCents)} = ${money(l.amountCents??Math.round(l.quantityMilli*l.unitPriceCents/1000))}`));}costing.append(list,node('p','Estimate in AUD. Confirm tax treatment with Finance.','field-help'));}
 if(stage==='quote'){
  const estimate=s.assessment?.estimate??{},estimatedHours=(estimate.workMinutes??0)+(estimate.travelMinutes??0);const initialLines=quote?quote.lines.map(l=>({type:l.type,description:l.description,quantity:String(l.quantityMilli/1000),rate:String(l.unitPriceCents/100)})):[{type:'materials',description:'Estimated materials',quantity:'1',rate:estimate.materialCostCents===undefined?'':String(estimate.materialCostCents/100)},{type:'labour',description:'Service charge including estimated work and travel time',quantity:estimate.workMinutes!==undefined&&estimate.travelMinutes!==undefined&&estimatedHours>0?String(Math.round(estimatedHours/60*1000)/1000):'',rate:String(current.labourRateCents/100)}];
  form(costing,id,current,'quote','Save quote revision',{lines:initialLines,notes:quote?.notes??'',adjustmentReason:'',approvedBy:'',approvalReference:'',approvedOn:today(),invoiceBeforeBuild:requiresBuildPayment(s,{programme:current.programme??''})?'yes':'no',fundingUncertain:quote?.pricing?.fundingUncertain??false,invoiceReason:''},(f,d)=>{
   f.append(node('h3','Description on the client quote'),node('p',project.summary?.trim()||project.title),node('p','Edit the work description in Project details before saving this quote revision. The client sees that description and the quoted total.','field-help'));
   const rows=node('div',null,'lifecycle-quote-lines'),total=node('p',null,'quote-total');f.append(rows);
   const dirty=()=>f.dispatchEvent(new Event('input',{bubbles:true}));
   total.setAttribute('aria-live','polite');
   const updateTotal=()=>{const value=costDraftTotal(d.lines),service=costDraftTotal(d.lines.filter(l=>l.type==='labour'));total.textContent=value!==null?'Estimated total: '+money(value)+' · Service charge included: '+money(service)+' · Saved service rate baseline: '+money(current.labourRateCents)+'/hour':'Enter valid quantities and rates to see the total.';};
   const draw=()=>{rows.replaceChildren();d.lines.forEach((l,i)=>{const row=node('fieldset',null,'quote-line');row.append(node('legend','Quote item '+(i+1)));field(row,'Item '+(i+1)+' type',l,'type','text',costOptions());field(row,'Item '+(i+1)+' description',l,'description').required=true;const quantity=field(row,'Item '+(i+1)+' quantity',l,'quantity');quantity.inputMode='decimal';quantity.required=true;const rate=field(row,'Item '+(i+1)+' rate ($ AUD)',l,'rate');rate.inputMode='decimal';rate.required=true;if(d.lines.length>1)row.append(action('Remove quote item '+(i+1),()=>{d.lines.splice(i,1);draw();dirty();}));rows.append(row);});updateTotal();};draw();
   f.append(action('Add quote item',()=>{if(d.lines.length>=20)return;d.lines.push({type:'materials',description:'',quantity:'1',rate:''});draw();dirty();}),total);f.addEventListener('input',updateTotal);noteField(f,d,'Client-facing quote notes');field(f,'Service charge adjustment reason',d,'adjustmentReason','textarea');existingPerson(f,d,'Product manager who approved this quote','approvedBy');field(f,'Manager approval evidence reference',d,'approvalReference').required=true;field(f,'Manager approval date',d,'approvedOn','date').required=true;const payment=field(f,'Invoice before build?',d,'invoiceBeforeBuild','text',[['yes','Yes — payment required before purchasing/building'],['no','No — final invoice after completion']]);const funding=field(f,'Doubt about funding being available',d,'fundingUncertain','checkbox');const invoiceReason=field(f,'Reason for the invoice-before-build decision',d,'invoiceReason','textarea');const updatePayment=()=>{if(requiresBuildPayment(s,{programme:current.programme??''})||d.fundingUncertain){d.invoiceBeforeBuild='yes';payment.value='yes';payment.disabled=true;}else payment.disabled=false;invoiceReason.required=d.invoiceBeforeBuild==='yes';invoiceReason.closest('label').hidden=d.invoiceBeforeBuild!=='yes';};funding.addEventListener('change',updatePayment);payment.addEventListener('change',updatePayment);updatePayment();f.append(node('p','Record the product manager’s actual approval before saving. Adjust the labour / service lines when a different service charge is agreed and explain the change from the saved rate. Choose invoice before build for each project, regardless of the amount. Freedom Wheels and funding doubts require payment first. Keep the manager approval and supporting assessment in Project files.','field-help'));
  },d=>({lines:d.lines.map(l=>{if(!/^\d+(\.\d{1,3})?$/.test(l.quantity)||!/^\d+(\.\d{1,2})?$/.test(l.rate))throw Error('Enter quantities with up to three decimals and rates with up to two.');return {type:l.type,description:l.description,quantityMilli:Math.round(Number(l.quantity)*1000),unitPriceCents:Math.round(Number(l.rate)*100)};}),notes:d.notes,pricing:{serviceHoursMilli:d.lines.filter(l=>l.type==='labour').reduce((n,l)=>n+Math.round(Number(l.quantity)*1000),0),serviceRateCents:current.labourRateCents,serviceChargeCents:costDraftTotal(d.lines.filter(l=>l.type==='labour')),adjustmentReason:d.adjustmentReason,approvedBy:d.approvedBy,approvalReference:d.approvalReference,approvedOn:d.approvedOn,invoiceBeforeBuild:d.invoiceBeforeBuild==='yes',fundingUncertain:d.fundingUncertain,invoiceReason:d.invoiceReason}}));
 }
 if(stage==='peer_review')form(costing,id,current,'peerReview','Record technical peer review',{reviewerId:'',approved:'yes',notes:''},(f,d)=>{const picker=field(f,'Technical reviewer',d,'reviewerId','text',[['','Choose a technical member'],...technicians.items.map(t=>[t.id,t.name])]);picker.required=true;const profile=node('div');f.append(profile);const showProfile=()=>{profile.replaceChildren();if(picker.value)profile.append(link('View reviewer qualifications & clearances','person/'+picker.value+'/qualifications'));};picker.addEventListener('change',showProfile);showProfile();field(f,'Review decision',d,'approved','text',[['yes','Solution and costing are viable'],['no','Revision needed']]);noteField(f,d,'Peer review and safety notes').required=true;},d=>({quoteVersion:quote.version,reviewerId:d.reviewerId,approved:d.approved==='yes',notes:d.notes}));
 const acceptance=stageSection(box,'Client quote acceptance',stage==='client_acceptance');acceptance.hidden=!s.acceptance&&stage!=='client_acceptance';
 if(s.acceptance)acceptance.append(node('p',`Revision ${s.acceptance.quoteVersion} accepted by ${s.acceptance.acceptedBy} · ${s.acceptance.date}`));
 const issued=s.history.findLast(e=>e.action==='issueQuote'&&e.data.quoteVersion===quote?.version);if(issued)acceptance.append(node('p','Quote sent: '+issued.data.sentOn));
 if(stage==='client_acceptance'){
  const send=node(issued?'details':'section',null,issued?'care-details workflow-disclosure':'workflow-response-step');
  send.append(node(issued?'summary':'h3',issued?'Review or resend the issued quote':'Send the quote'));
  if(!issued)acceptance.append(send);
  renderFinancePack(send,project,current,{quoteOnly:true});
  if(!issued&&!clientQuoteUnavailableReason(current))form(send,id,current,'issueQuote','Record quote sent',{sentOn:today()},(f,d)=>{field(f,'Quote sent date',d,'sentOn','date').required=true;f.append(node('p','Record the date you actually sent this revision. Saving or downloading a quote does not send it.','field-help'));},d=>({quoteVersion:quote.version,sentOn:d.sentOn}));
  const response=node('section',null,'workflow-response-step');response.append(node('h3','Record the client response'));acceptance.append(response);
  if(!issued)response.append(node('p','Available after you record sending this quote. You can return later to record the response.','field-help'));
  else {
   form(response,id,current,'acceptQuote','Record client acceptance',{acceptedBy:project.clientName,reference:'',date:today()},(f,d)=>{evidence(f,d,'Client or authorised representative','date',contacts.items);f.append(node('p','Record actual confirmation for '+currentQuote+'. An enquiry form or NDIS number is not quote acceptance.','field-help'));},d=>({quoteVersion:quote.version,acceptedBy:d.acceptedBy,reference:d.reference,date:d.date}));
   const declined=stageSection(response,'Client declined or requested changes',false);
   declined.append(node('p','If the client wants a different solution or declines this quote, record their response and return to quotation. No work is authorised. To stop the project altogether, use Cancel this project. To wait for a decision, use Hold or resume work.','field-help'));
   form(declined,id,current,'revise','Record decline / changes and revise quote',{reason:''},(f,d)=>field(f,'Client response and reason for revision',d,'reason','textarea').required=true,d=>({reason:'Client declined or requested changes: '+d.reason}));
   const actions=node('div',null,'actions');if(options.openHold)actions.append(action('Hold or resume work',options.openHold));if(options.openAction)actions.append(action('Cancel this project',()=>options.openAction('Cancel this project')));declined.append(actions);
   if(clientQuoteUnavailableReason(current))send.open=true;
   acceptance.append(send);
  }
 }
 const finance=stageSection(box,'Finance clearance before work',stage==='finance_clearance');finance.hidden=!s.financeClearance&&stage!=='finance_clearance';if(stage==='finance_clearance')finance.append(link('Prepare draft invoice','operations/'+id+'/invoices'));
 if(s.financeClearance)finance.append(node('p',`${s.financeClearance.status==='paid'?'Payment confirmed':'Exception confirmed'} by external Finance · ${s.financeClearance.reference}`));
 if(stage==='finance_clearance'&&s.work&&s.work.status!=='paused')finance.append(notice('Pause the previously authorised work by returning to an earlier workflow step before recording payment confirmation. No further purchasing or building is permitted until the current payment is confirmed.'));if(stage==='finance_clearance'&&!financeAccess.allowed)finance.append(notice(financeAccess.message));if(stage==='finance_clearance'&&financeAccess.allowed)form(finance,id,current,'financeClearance','Record Finance clearance',{status:'paid',reference:'',notes:'',confirmedOn:today()},(f,d)=>{const financeDecision=field(f,'Finance decision',d,'status','text',requiresBuildPayment(s,{programme:current.programme??''})?[['paid','Finance confirms payment received']]:[['paid','Finance confirms payment received'],['exempt','Finance authorises work without prepayment']]);field(f,'Finance confirmation reference',d,'reference').required=true;field(f,'Finance confirmation date',d,'confirmedOn','date').required=true;const financeNotes=noteField(f,d,'Finance confirmation / exception details');const updateFinanceNotes=()=>{financeNotes.required=d.status==='exempt';};financeDecision.addEventListener('change',updateFinanceNotes);updateFinanceNotes();f.append(node('p','An account administrator records the confirmation received from Finance. This does not issue an invoice or verify a bank payment.','field-help'));},d=>({quoteVersion:quote.version,status:d.status,reference:d.reference,notes:d.notes,confirmedOn:d.confirmedOn}));
 const work=stageSection(box,s.schema===2?'Work Request and technical work':'Technical work (TP)',['work_request','work'].includes(stage));work.hidden=!s.work&&!['work_request','work'].includes(stage);
 if(stage==='work_request'){form(work,id,current,'workRequest','Record Work Request sent',{reference:'',sentOn:today(),instructions:'Proceed with the work described in the accepted quote. Contact the office before changing the scope or cost.'},(f,d)=>{renderWorkflowRequestDownloads(f,project,{assessment:false,task:true,draftInstructions:()=>d.instructions});field(f,'Work Request evidence reference',d,'reference').required=true;field(f,'Work Request sent date',d,'sentOn','date').required=true;field(f,'Work authorisation and access instructions',d,'instructions','textarea').required=true;f.append(node('p','Record the request actually sent to the technical team. Downloading a draft does not authorise or start work. Include access instructions and retain the sent request in Project files.','field-help'));},d=>({quoteVersion:quote.version,reference:d.reference,sentOn:d.sentOn,instructions:d.instructions}));}
 if(s.workRequest)work.append(node('p','Work Request sent: '+s.workRequest.sentOn+' · '+s.workRequest.reference),node('p',s.workRequest.instructions));
 if(stage==='work')renderWorkflowRequestDownloads(work,project,{assessment:false,task:true});
 if(s.work)work.append(node('p',({complete:'Technical work completed',in_progress:'Technical work in progress',paused:'Technical work paused',stopped:'Technical work stopped — project cancelled'})[s.work.status]||'Technical work status not recorded'));
 if(stage==='work')form(work,id,current,'work',s.work?.status==='in_progress'?'Record work completion':'Update technical work',{status:s.work?.status==='in_progress'?'complete':'in_progress',notes:'',deliveredOn:delivery?.deliveredOn??'',deliveredQuantity:delivery?String(delivery.deliveredQuantity):''},(f,d)=>{const status=field(f,'Technical work status',d,'status','text',[['in_progress','Work in progress'],['complete','Work complete — ready for customer sign-off']]);noteField(f,d,'Work and delivery notes').required=true;if(isFreedomWheels){const deliveryFields=node('fieldset');deliveryFields.append(node('legend','Final bike delivery (optional)'));field(deliveryFields,'Final delivery date',d,'deliveredOn','date');const count=field(deliveryFields,'Total bikes delivered for this project',d,'deliveredQuantity','number');count.min='1';count.max='10000';count.step='1';deliveryFields.append(node('p','Complete both fields only when all planned bike deliveries are complete. Leave blank if unknown. This is the project total; corrections replace the earlier delivery total in reports while retaining history.','field-help'));f.append(deliveryFields);const show=()=>{deliveryFields.hidden=status.value!=='complete';deliveryFields.disabled=status.value!=='complete';};status.addEventListener('change',show);show();}f.append(link('Record hours','operations/'+id+'/hours'));},d=>({status:d.status,notes:d.notes,...(isFreedomWheels&&d.status==='complete'&&(d.deliveredOn||d.deliveredQuantity)?{deliveredOn:d.deliveredOn,deliveredQuantity:Number(d.deliveredQuantity)}:{})}));
 const closing=stageSection(box,'Customer sign-off and closure',['customer_signoff','finance_handoff','finance_finalisation','ready_to_close','closed'].includes(stage));closing.hidden=!s.work&&!s.cancellation&&!['customer_signoff','finance_handoff','finance_finalisation','ready_to_close','closed'].includes(stage);
 if(s.signoff)closing.append(node('p',`Customer sign-off: ${s.signoff.acceptedBy} · ${s.signoff.signedOn} · ${s.signoff.reference}`));
 if(stage==='customer_signoff')form(closing,id,current,'signoff','Record customer sign-off',{acceptedBy:project.clientName,reference:'',signedOn:today(),notes:''},(f,d)=>{evidence(f,d,'Customer or authorised representative','signedOn',contacts.items);noteField(f,d,'Handover notes');f.append(node('p','Customer acceptance of the delivered work is separate from optional feedback. Save any signed acceptance document under Project files.','field-help'));},d=>({acceptedBy:d.acceptedBy,reference:d.reference,signedOn:d.signedOn,notes:d.notes}));
 const memberCosts=usesMemberReturns(current);
 if(memberCosts&&options.openReturns&&!declinedEnquiry){
  const returnsAction=action('Manage technician returns',options.openReturns);
  (['work','work_request'].includes(stage)?work:closing).append(returnsAction);
 }
 if(!declinedEnquiry&&!memberCosts&&(s.work||s.cancellation||s.costReturns?.length)){
  const canRecordReturn=['customer_signoff','finance_handoff','finance_finalisation'].includes(stage);
  const costs=stageSection(canRecordReturn?closing:recordTarget,'Actual costs and finance summary',canRecordReturn);const latest=s.costReturns?.at(-1);costs.append(node('p','Save the technician’s original in Project files, then enter the actual quantities and rates from the return. Finance’s cost summary uses these saved figures.','field-help'));
  if(latest)costs.append(node('p',`Actual costs: ${money(latest.totalCents)} · ${costComparison(latest.totalCents,quote)}`));
  if(latest?.notes)costs.append(node('p',latest.notes));
  if(latest)for(const item of latest.lines)costs.append(node('p',item.description+' · '+(lifecycleCostLabels[item.type]??item.type)+' · '+money(item.amountCents)));
  if(canRecordReturn&&options.openFiles)costs.append(action('Upload original technician return to Project files',options.openFiles));
  if(canRecordReturn)form(latest?stageSection(actionsTarget,'Correct actual cost return before Finance finalisation',false):costs,id,current,'costReturn','Save actual cost return',{lines:latest?latest.lines.map(l=>({type:l.type,description:l.description,quantity:String(l.quantityMilli/1000),rate:String(l.unitPriceCents/100)})):[],notes:latest?.notes??'',receivedOn:latest?.receivedOn??'',sourceFileId:latest?.sourceFileId??'',copiedQuote:false,actualCostsReviewed:false},(f,d)=>{
   drawCostEntry(f,d,{latest,quote,files:request('projects/'+id+'/attachments')});
  },costReturnInput);
 }
 if(s.schema===2&&stage==='finance_handoff'&&(memberCosts?s.activeCostSummaryVersion:s.costReturns?.length)&&!s.financeHandoff)form(closing,id,current,'financeHandoff','Record cost summary sent to Finance',{reference:'',sentOn:today(),notes:''},(f,d)=>{field(f,'Finance handoff evidence reference',d,'reference').required=true;field(f,'Cost summary sent date',d,'sentOn','date').required=true;noteField(f,d,'Finance handoff notes');f.append(node('p','Retain the cost return, receipts, client sign-off and reviewed cost summary. Sending these to Finance does not prove an invoice was issued or a payment was received.','field-help'));},d=>({...(memberCosts?{costSummaryVersion:s.activeCostSummaryVersion}:{costReturnVersion:s.costReturns.at(-1).version}),reference:d.reference,sentOn:d.sentOn,notes:d.notes}));
 if(s.financeHandoff)closing.append(node('p','Cost summary sent to Finance: '+s.financeHandoff.sentOn+' · '+s.financeHandoff.reference));
 if(stage==='finance_finalisation'&&!financeAccess.allowed)closing.append(notice(financeAccess.message));
 if(stage==='finance_finalisation'&&financeAccess.allowed&&!options.paymentPending&&s.costReturns?.length&&(s.schema!==2||s.financeHandoff))form(closing,id,current,'financeFinalise','Record Finance finalisation',{reference:'',confirmedOn:today(),notes:'',clientPaymentResolved:false,technicianPaymentResolved:false},(f,d)=>{if(s.schema===2){field(f,'Finance confirms client payment resolved',d,'clientPaymentResolved','checkbox').required=true;field(f,'Finance confirms technician reimbursement resolved',d,'technicianPaymentResolved','checkbox').required=true;f.append(node('p','Record Finance’s actual confirmation, including an authorised no-payment outcome where applicable. This application does not check bank or accounting records.','field-help'));}field(f,'Final Finance reference',d,'reference').required=true;field(f,'Finance finalisation date',d,'confirmedOn','date').required=true;noteField(f,d,'Final costs and technician expenses (optional)');f.append(node('p','Record Finance’s confirmation that invoices and technician claims are finalised. Cost overruns need a deliberate decision; they are not automatically charged to the client.','field-help'));},d=>({reference:d.reference,confirmedOn:d.confirmedOn,notes:d.notes,...(s.schema===2?{clientPaymentResolved:d.clientPaymentResolved,technicianPaymentResolved:d.technicianPaymentResolved}:{})}));
 if(['finance_finalisation','ready_to_close'].includes(stage)&&options.paymentPending){closing.append(notice('An invoice is awaiting payment in full. Record payment in Finance status to continue.'));if(options.openFinance)closing.append(action('Review finance status',options.openFinance));}
 if(stage==='ready_to_close'&&!options.paymentPending)form(closing,id,current,'close','Close project',{reason:''},(f,d)=>{field(f,'Closure note',d,'reason','textarea').required=true;f.append(node('p','The project remains searchable with its complete notes, files and decision history.','field-help'));},d=>({reason:d.reason}));
 if(stage==='closed'){if(!declinedEnquiry)closing.append(notice('Closed. All project history and documents remain accessible.'));form(actionsTarget,id,current,'reopen','Reopen for review',{reason:''},(f,d)=>field(f,'Reason for reopening',d,'reason','textarea').required=true,d=>({reason:d.reason}));}
 if(stage!=='closed'&&!s.cancellation){const cancel=stageSection(actionsTarget,current.canCancelEnquiryWithoutFinance?'Cancel this enquiry':'Cancel this project',false);form(cancel,id,current,'cancel','Record cancellation',{reason:'',cancelledQuantity:''},(f,d)=>{field(f,'Cancellation reason',d,'reason','textarea').required=true;if(isFreedomWheels){const count=field(f,'Bikes cancelled (optional)',d,'cancelledQuantity','number');count.min='0';count.max='10000';count.step='1';f.append(node('p','Record zero when no bikes were cancelled, or leave blank if unknown. Do not include bikes already delivered.','field-help'));}f.append(node('p',current.canCancelEnquiryWithoutFinance?'This records the status as Cancelled and keeps the workflow status at Enquiry. The reason, date and operator are kept for reporting.':'Work stops. Quotes, hours, notes and documents remain. Record any actual costs and Finance finalisation before closing the cancelled project.','field-help'));},d=>({reason:d.reason,...(isFreedomWheels&&d.cancelledQuantity?{cancelledQuantity:Number(d.cancelledQuantity)}:{})}));}
 if(!declinedEnquiry&&(['finance_clearance','ready_to_close','closed'].includes(stage)||(['finance_handoff','finance_finalisation'].includes(stage)&&(s.costReturns?.length||s.activeCostSummaryVersion))))renderFinancePack(stage==='finance_clearance'?finance:closing,project,current,{expanded:true});
 if(s.quotes.length>1){const previous=stageSection(recordTarget,'Previous quote revisions',false);for(const q of s.quotes.slice(0,-1).reverse()){const revision=stageSection(previous,`Revision ${q.version} · ${money(q.totalCents)}`,false);revision.append(node('p',new Date(q.at).toLocaleString('en-AU')),savedScope(current,q));for(const line of q.lines)revision.append(node('p',`${line.description} · ${line.quantityMilli/1000} × ${money(line.unitPriceCents)} = ${money(line.amountCents)}`));if(q.notes)revision.append(node('p',q.notes));}}

 const history=stageSection(recordTarget,'Workflow history',false);recordTarget.prepend(history);history.classList.add('workflow-history');history.append(node('p','Decisions, review feedback and revision reasons, newest first.','field-help'));for(const item of [...s.history].reverse()){const entry=stageSection(history,`${new Date(item.at).toLocaleString('en-AU')} · ${actionNames[item.action]||item.action}`,false);entry.append(node('p','Recorded by '+(typeof item.actor==='string'?item.actor:item.actor?.displayName||'Operator'),'field-help'));if(item.action==='returnTo')entry.append(node('p','Returned to: '+(names[item.data.target]||item.data.target)));if(item.action==='peerReview'){entry.append(node('p',item.data.approved?'Review decision: Approved':'Review decision: Changes requested'));const reviewer=contacts.items.find(person=>person.id===item.data.reviewerId);entry.append(node('p','Technical reviewer: '+(reviewer?.name||item.data.reviewerId||'Not recorded')));}for(const key of ['reason','notes','reference','acceptedBy'])if(item.data?.[key])entry.append(node('p',item.data[key],'workflow-comment'));if(item.action==='assessmentRequestSent')entry.append(node('p','Technician: '+item.data.technicianName+' · '+item.data.technicianEmail));if(item.action==='assessmentPackPrepared')entry.append(node('p',item.data.instructions,'workflow-comment'));if(item.data?.sentOn)entry.append(node('p','Sent on '+item.data.sentOn));if(item.data?.deliveredOn)entry.append(node('p','Final bike delivery: '+item.data.deliveredOn+' · '+item.data.deliveredQuantity+' bikes (project total)'));if(Number.isInteger(item.data?.cancelledQuantity))entry.append(node('p','Bikes cancelled: '+item.data.cancelledQuantity));if(item.data?.quoteVersion)entry.append(node('p','Quote revision '+item.data.quoteVersion));}if(!s.history.length)history.append(node('p','No decisions recorded yet.'));
 const activeSection=({enquiry:assessment,assessment,assessment_review:assessment,work_request:work,quote:costing,peer_review:costing,client_acceptance:acceptance,finance_clearance:finance,work,customer_signoff:closing,finance_handoff:closing,finance_finalisation:closing,ready_to_close:closing,closed:closing})[stage];
 for(const section of [assessment,costing,acceptance,finance,work,closing]){
  if(section===activeSection){const step=node('section',null,'lifecycle-current-step');for(const child of [...section.children])if(child.tagName!=='SUMMARY')step.append(child);section.replaceWith(step);}
  else if(!section.hidden&&section.children.length>1)recordTarget.append(section);
  else section.remove();
 }
 // The active gate is always visible; only optional record/history stays collapsible.
 for(const details of box.querySelectorAll('.lifecycle-current-step > details.lifecycle-section')){const section=node('section',null,'lifecycle-current-substep');for(const child of [...details.children])section.append(child.tagName==='SUMMARY'?node('h4',child.textContent):child);details.replaceWith(section);}
 // A task disclosure may have been closed before a save failed or an operator navigated away.
 const retained=new Set(pendingDrafts().map(draft=>draft.token));
 if(retained.size)for(const form of box.querySelectorAll('form[data-draft-key]')){
  if(!retained.has(form.dataset.draftKey))continue;
  for(let parent=form.parentElement;parent&&parent!==box;parent=parent.parentElement){
   if(parent.tagName==='DETAILS')parent.open=true;
  }
 }
 return current;
}
