// Shared domain rules. Caller owns authentication, reviewer lookup, persistence,
// optimistic version checks, holds and transactional audit.
const fail=(message,status=422)=>{const e=new Error(message);e.status=status;throw e;};
const exact=(v,keys)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))fail('Supply exactly the fields for this lifecycle action.');};
const text=(v,max=1000,required=true)=>{if(typeof v!=='string'||v.trim().length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v)||(required&&!v.trim()))fail('Record the required description or evidence reference.');return v.trim();};
const day=v=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v<'1900-01-01'||Number.isNaN(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)fail('Enter a valid recorded date.');return v;};
const optionalExact=(v,required,optional)=>{if(!v||typeof v!=='object'||Array.isArray(v)||required.some(k=>!Object.hasOwn(v,k))||Object.keys(v).some(k=>!required.includes(k)&&!optional.includes(k)))fail('Supply exactly the fields for this lifecycle action.');};
const bikeCount=(v,min=1)=>{if(!Number.isSafeInteger(v)||v<min||v>10000)fail(`Record a whole bike count between ${min} and 10,000.`);return v;};
export const lifecycleCostLabels=Object.freeze({labour:'Labour / time',materials:'Materials / existing expenses',travel:'Travel',consumables:'Consumables',other:'Other costs'});
export const lifecycleCostTypes=Object.freeze(Object.keys(lifecycleCostLabels));
export function currentCostReturns(state){
 const returns=state?.costReturns??[];
 const superseded=new Set(returns.map(item=>item.supersedesVersion).filter(Boolean));
 // Historical unnamed entries replaced the entire previous project return.
 const legacy=returns.findLast(item=>!item.technicianId);
 return returns.filter(item=>item===legacy||item.technicianId&&!superseded.has(item.version));
}
export function hasMemberCosts(state){
 return Boolean(state?.costReturns?.some(item=>item.technicianId)||Object.keys(state?.memberNoCosts??{}).length||state?.costSummaries?.length);
}
export function currentCostHandoff(state){
 const handoff=state?.financeHandoff;
 if(!handoff?.sentOn)return false;
 if(handoff.costSummaryVersion)return handoff.costSummaryVersion===state.activeCostSummaryVersion;
 return Boolean(handoff.costReturnVersion&&handoff.costReturnVersion===state.costReturns?.at(-1)?.version);
}
export function assertCostTeamChange(state,memberIds){
 const frozen=state?.costSummaries?.find(s=>s.version===state.activeCostSummaryVersion);
 if(frozen&&(memberIds.length!==frozen.members.length||frozen.members.some(member=>!memberIds.includes(member.id)))){
  fail('Reopen the cost summary before changing the technical team.');
 }
}
function costMember(members,id){
 const member=members?.find(member=>member.id===id);
 if(!member||typeof id!=='string'||!/^person-[a-z\d-]{1,90}$/i.test(id))fail('Select a technician assigned to this project.');
 return {id,name:text(member.name,120)};
}
const currentQuote=s=>s.quotes.at(-1);
export const missingQuoteScopeMessage='The original work description for this quote revision could not be verified. The saved pricing and history remain available. Return to Costing and quote and save a new reviewed revision before sending it.';
export const missingQuoteProgrammeMessage='This project is now Freedom Wheels, but the programme for this quote revision could not be verified. The saved quote remains available. Return to Costing and quote and save a reviewed revision to issue the Freedom Wheels terms.';

function matchingQuoteEvent(event,quote){
 return event?.action==='quote'&&event.data?.version===quote.version&&
  event.at===quote.at&&event.data.at===quote.at&&event.data.totalCents===quote.totalCents;
}

export function quoteRevisionProgramme(current,quote=current.state?.quotes?.at(-1)){
 const event=quote&&current.state?.history?.find(entry=>matchingQuoteEvent(entry,quote));
 if(event?.programme==='TAD'||event?.programme==='FW')return event.programme;
 if(event?.paymentPolicy==='fw-paid-v1')return 'FW';
 // Historic standard quotes had no specialist terms. A later reclassification
 // cannot establish that the specialist warranty formed part of that revision.
 return current.programme==='FW'?null:'TAD';
}

function agreedScope(values){
 if(!values.length||values.some(value=>typeof value!=='string'||!value.trim()))return null;
 const scope=values[0].trim();
 return values.every(value=>value.trim()===scope)?scope:null;
}

export function quoteScopeMissing(quote){
 const value=quote?.workDescription;
 return value==null||typeof value==='string'&&!value.trim();
}

export function quoteRevisionScope(current,quote=current?.state?.quotes?.at(-1)){
 if(!quote)return null;
 const events=(current.state?.history??[]).filter(event=>event.action==='quote'&&event.data?.version===quote.version);
 if(events.length>1||events.some(event=>!matchingQuoteEvent(event,quote)))return null;
 const values=[quote,...events.map(event=>event.data)].filter(record=>!quoteScopeMissing(record)).map(record=>record.workDescription);
 const recovered=current.historicalQuoteScopes??{};
 if(Object.hasOwn(recovered,quote.version))values.push(recovered[quote.version]);
 return agreedScope(values);
}

// Earlier client quotes printed the project summary at the time. Only immutable
// project evidence, anchored to the same saved quote event, can reconstruct it.
export function recoverHistoricalQuoteScopes(state,audit,creationScopes=[]){
 const recovered={};
 const time=row=>row.auditOrder??Date.parse(row.at);
 const created=audit.filter(row=>row.action==='Project created');
 const edits=audit.filter(row=>row.action==='Project updated'&&Object.hasOwn(row.changes??{},'summary')).map(row=>{
  const change=row.changes.summary;
  // Earlier device audit entries retained only the value after a save.
  return typeof change==='string'?{time:time(row),to:change}:{time:time(row),from:change?.from,to:change?.to};
 }).sort((a,b)=>a.time-b.time);
 const validEdits=edits.every((edit,index)=>{
  const previous=edits[index-1];
  return Number.isFinite(edit.time)&&typeof edit.to==='string'&&
   (!Object.hasOwn(edit,'from')||typeof edit.from==='string')&&
   (!previous||(previous.time<edit.time&&(edit.from===undefined||previous.to===edit.from)));
 });
 for(const quote of state?.quotes??[]){
  if(!quoteScopeMissing(quote))continue;
  const rows=audit.filter(row=>row.action==='Project lifecycle: quote'&&row.changes?.event?.data?.version===quote.version);
  if(!rows.length)continue;
  if(rows.length!==1||!matchingQuoteEvent(rows[0].changes.event,quote)){
   recovered[quote.version]=null;
   continue;
  }
  const snapshot=rows[0].changes.event.data;
  if(!quoteScopeMissing(snapshot)){
   recovered[quote.version]=agreedScope([snapshot.workDescription]);
   continue;
  }
  const boundary=time(rows[0]);
  if(!Number.isFinite(boundary)||!validEdits||edits.some(edit=>edit.time===boundary))continue;
  const before=edits.findLast(edit=>edit.time<boundary);
  const after=edits.find(edit=>edit.time>boundary);
  const values=[];
  if(before)values.push(before.to);
  else if(created.length===1&&time(created[0])<boundary)values.push(...creationScopes);
  if(after&&Object.hasOwn(after,'from'))values.push(after.from);
  if(values.length)recovered[quote.version]=agreedScope(values);
 }
 return recovered;
}
const readyAssessment=s=>s.assessmentDecision&&(!s.assessmentDecision.required||s.assessment);
export function awaitingAssessmentReport(state){
 if(!state||state.stage!=='assessment'||state.assessmentDecision?.required!==true||state.assessment||state.closed||state.cancellation)return false;
 if(!state.revisionRequested)return true;
 // Returning to assessment deliberately pauses the old quote while a new report is obtained.
 return Boolean(state.history?.some(e=>e.action==='returnTo'&&e.at===state.revisionRequested.at&&['enquiry','assessment'].includes(e.data.target)));
}
export function createLifecycle(schema=2){return {...(schema===2?{assessmentReview:null,workRequest:null,financeHandoff:null}:{}),schema,stage:'enquiry',revisionRequested:null,costReturns:[],cancellation:null,assessmentDecision:null,assessment:null,quotes:[],peerReview:null,acceptance:null,financeClearance:null,work:null,signoff:null,financeFinalisation:null,closed:null,history:[]};}
export function requiresFreedomWheelsPayment(s,context={}){return context.enforceFreedomWheelsPayment!==false&&(context.programme==='FW'||s?.freedomWheelsPaymentRequired===true);}
export function requiresBuildPayment(s,context={}){return requiresFreedomWheelsPayment(s,context)||s?.invoiceBeforeBuildRequired===true||s?.quotes?.at(-1)?.pricing?.invoiceBeforeBuild===true;}
export function assertProgrammeChangeAllowed(previousProgramme,state,nextProgramme){if(previousProgramme==='FW'&&nextProgramme!=='FW'&&(state?.acceptance||state?.workRequest||state?.work))fail('A Freedom Wheels project with accepted or authorised work cannot change programme. Revise and review the work before correcting its classification.');}
export function lifecycleGate(s,context={}){if(s?.cancellation?.closedWithoutFinance)return {allowed:false,reasons:['This enquiry was cancelled and closed.']};const reasons=[];const q=s&&currentQuote(s);if(!s)reasons.push('This historical project has not adopted the lifecycle.');else{if(s.cancellation)reasons.push('This project is cancelled pending financial finalisation.');if(s.revisionRequested)reasons.push('Prepare the requested new quote revision.');if(!readyAssessment(s))reasons.push('Record the assessment decision and any required assessment.');if(!q)reasons.push('Prepare a quote.');if(s.schema===1&&(!s.peerReview?.approved||s.peerReview.quoteVersion!==q?.version))reasons.push('Record technical peer review of the current quote.');if(s.acceptance?.quoteVersion!==q?.version||!s.acceptance)reasons.push('Record client acceptance of the current quote.');if(s.schema===1&&(s.financeClearance?.quoteVersion!==q?.version||!s.financeClearance))reasons.push('Record external finance payment or exemption clearance for the current quote.');if(s.schema===2){if(!s.assessmentReview?.approved)reasons.push('Review the assessment for engineering quality, safety and costs.');if(!s.workRequest||s.workRequest.quoteVersion!==q?.version)reasons.push('Record the project request sent to authorise the current work.');}if(requiresBuildPayment(s,context)&&(s.financeClearance?.status!=='paid'||s.financeClearance.quoteVersion!==q?.version))reasons.push(requiresFreedomWheelsPayment(s,context)?'Finance must confirm payment received for the current Freedom Wheels quote before purchasing or building.':'Finance must confirm payment received for the current invoice-before-build quote before purchasing or building.');if(s.closed)reasons.push('The project is closed.');}return {allowed:reasons.length===0,reasons};}
const schema2ReturnStages=['enquiry','assessment','assessment_review','quote','client_acceptance','work_request','work','customer_signoff','finance_handoff','finance_finalisation','ready_to_close'];
const returnStages=['enquiry','assessment','quote','peer_review','client_acceptance','finance_clearance','work','customer_signoff','finance_finalisation','ready_to_close'];
export function canCancelEnquiryWithoutFinance(state,{actualMinutes,hasInvoice,invoiceRequired,assessmentComplete,workApproved}={}){
 return Boolean(state?.schema===2 && state.stage==='enquiry' && !state.closed && !state.cancellation &&
  !state.assessmentDecision && !state.assessment && !state.assessmentReview && !state.work && !state.workRequest &&
  !state.acceptance && !state.financeClearance && !state.financeHandoff && !state.financeFinalisation && !state.signoff &&
  !state.quotes.length && !state.costReturns?.length && state.history.every(event=>event.action==='begin') &&
  !actualMinutes && !hasInvoice && !invoiceRequired && !assessmentComplete && !workApproved);
}
export function projectLifecycleStatus(state,{projectStatus,programme}={}){
 const sentToFinance=currentCostHandoff(state);
 if(state?.cancellation){
  if(state.cancellation.closedWithoutFinance===true)return 'Enquiry';
  if(state.closed||projectStatus==='closed')return 'Cancelled';
  if(state.financeFinalisation)return 'Cancelled · Finance finalised';
  return sentToFinance?'To finance for invoicing':'Cancelled · Finance pending';
 }
 if(state?.closed||projectStatus==='closed')return 'Closed';
 if(!state)return projectStatus==='review'?'Review':projectStatus==='open'?'Project open':'Status not recorded';
 const stage=lifecycleEffectiveStage(state,{programme}),quote=state.quotes?.at(-1);
 if(stage==='enquiry')return 'Enquiry';
 if(state.financeFinalisation)return 'Finance finalised';
 if(sentToFinance)return 'To finance for invoicing';
 if(state.costReturns?.length&&['finance_handoff','finance_finalisation','ready_to_close'].includes(stage))return 'Cost return received';
 if(stage==='finance_handoff'||stage==='finance_finalisation')return 'Customer sign-off recorded';
 if(stage==='customer_signoff')return 'Technical work completed';
 if(stage==='work'&&state.work?.status==='in_progress')return 'Technical work started';
 if(stage==='work'&&state.work?.status==='paused')return 'Technical work paused';
 if(['work','customer_signoff'].includes(stage)&&state.workRequest?.quoteVersion===quote?.version&&state.workRequest?.sentOn)return 'Work request sent';
 if(stage==='finance_clearance'&&state.acceptance?.quoteVersion===quote?.version)return 'Quote approval received · Finance clearance pending';
 if(['work_request','work'].includes(stage)&&state.acceptance?.quoteVersion===quote?.version)return 'Quote approval received';
 if(['peer_review','client_acceptance'].includes(stage)&&quote){
  return state.history?.some(event=>event.action==='issueQuote'&&event.data.quoteVersion===quote.version)?'Quote sent':'Quote generated';
 }
 if(state.revisionRequested&&stage==='quote')return 'Quote revision requested';
 if(state.assessmentReview?.approved)return state.assessment?'Assessment approved':'Assessment review approved';
 if(state.assessmentReview?.approved===false)return 'Assessment changes requested';
 if(state.assessment)return 'Assessment findings recorded';
 if(stage==='assessment'&&state.assessmentDispatch)return 'Assessment request sent';
 return 'Project open';
}
export function lifecycleEffectiveStage(s,context={}){if(!s)return null;const q=currentQuote(s);return requiresBuildPayment(s,context)&&s.acceptance?.quoteVersion===q?.version&&q&&!s.closed&&!s.cancellation&&!s.signoff&&!s.revisionRequested&&s.work?.status!=='complete'&&(s.financeClearance?.status!=='paid'||s.financeClearance.quoteVersion!==q.version)?'finance_clearance':s.stage;}
export function lifecycleReturnTargets(s){if(!s||s.closed||s.cancellation)return [];const stages=s.schema===2?schema2ReturnStages:returnStages;return stages.slice(0,s.schema===2&&stage(s)==='finance_clearance'?5:Math.max(0,stages.indexOf(stage(s)))).filter(target=>target!=='assessment'||s.assessmentDecision?.required);}
function stage(s){if(s.schema===2){if(s.closed)return 'closed';if(s.cancellation)return s.financeFinalisation?'ready_to_close':s.financeHandoff?'finance_finalisation':'finance_handoff';if(!s.assessmentDecision)return 'enquiry';if(s.assessmentDecision.required&&!s.assessment)return 'assessment';if(!s.assessmentReview?.approved)return 'assessment_review';if(s.revisionRequested)return 'quote';if(s.financeFinalisation)return 'ready_to_close';if(s.signoff)return s.financeHandoff?'finance_finalisation':'finance_handoff';if(s.work?.status==='complete')return 'customer_signoff';if(lifecycleGate(s).allowed)return 'work';if(s.acceptance)return requiresBuildPayment(s)&&(s.financeClearance?.status!=='paid'||s.financeClearance.quoteVersion!==currentQuote(s)?.version)?'finance_clearance':'work_request';if(currentQuote(s))return 'client_acceptance';return 'quote';}if(s.closed)return 'closed';if(s.cancellation)return s.financeFinalisation?'ready_to_close':'finance_finalisation';if(!s.assessmentDecision)return 'enquiry';if(s.assessmentDecision.required&&!s.assessment)return 'assessment';if(s.revisionRequested)return 'quote';if(s.financeFinalisation)return 'ready_to_close';if(s.signoff)return 'finance_finalisation';if(s.work?.status==='complete')return 'customer_signoff';if(lifecycleGate(s).allowed)return 'work';if(s.acceptance)return 'finance_clearance';if(s.peerReview?.approved)return 'client_acceptance';if(currentQuote(s))return 'peer_review';if(!s.assessmentDecision)return 'enquiry';if(s.assessmentDecision.required&&!s.assessment)return 'assessment';return 'quote';}
function clearFollowingQuote(s){if(s.schema===2){s.workRequest=null;s.financeHandoff=null;}s.peerReview=null;s.acceptance=null;s.financeClearance=null;s.signoff=null;s.financeFinalisation=null;s.closed=null;if(s.work)s.work={...s.work,status:'paused'};}
export function applyLifecycle(previous,action,data,context){
 const actor=context?.actor??{id:null,displayName:'Synthetic demonstration operator',role:'administrator'},at=context?.at;
 if(typeof at!=='string'||Number.isNaN(Date.parse(at)))fail('A trusted event time is required.');
 const occurredOn=v=>{const date=day(v),today=new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Adelaide'}).format(new Date(at));if(date>today)fail('An actual event date cannot be in the future.');return date;};
 const paymentPolicy=requiresFreedomWheelsPayment(previous,context)?{paymentPolicy:'fw-paid-v1'}:{};const quotePolicy=context.enforceQuotePolicy===true?{quotePolicy:'q22-v1'}:{};const programmeEvidence={...quotePolicy,...(Object.hasOwn(context,'programme')?{programme:context.programme}:{}),...paymentPolicy};if(Object.hasOwn(context,'programme')&&!['','TAD','FW'].includes(context.programme))fail('Invalid programme evidence.');
 if(action==='begin'){exact(data,[]);if(previous)fail('This project already uses the lifecycle.');if(context.projectStatus==='closed')fail('Reopen this historical project before adopting its lifecycle.');const s=createLifecycle(context.lifecycleSchema??2);s.history.push({action,data:{},actor,at,...programmeEvidence});return s;}
 if(!previous)fail('Start the project lifecycle first.');const s=structuredClone(previous);if(paymentPolicy.paymentPolicy&&(previous.acceptance||previous.workRequest||previous.work))s.freedomWheelsPaymentRequired=true;
 if(s.cancellation&&!['costReturn','memberNoCosts','returnPayment','returnNoPayment','finaliseCostSummary','reviseCostSummary','financeHandoff','financeFinalise','close','reopen'].includes(action))fail('Cancellation requires finance finalisation and closure before reopening.');
 if(s.closed&&action!=='reopen')fail('Reopen the project before changing its lifecycle.');
 let value;
 if(['costReturn','memberNoCosts','finaliseCostSummary'].includes(action)){
  if(s.activeCostSummaryVersion||s.financeHandoff&&(hasMemberCosts(s)||data?.technicianId||action!=='costReturn'))fail('Reopen the cost summary before changing the returns included in it.');
  if(s.financeFinalisation)fail('Finance is already finalised; reopen before changing actual costs.');
  if(!s.work&&!s.cancellation&&!lifecycleGate(s,context).allowed)fail('Start or authorise work, or record cancellation, before returning actual costs.');
 }
 if(action==='assessmentDecision'||action==='returnTo'&&['enquiry','assessment'].includes(data?.target)){
  delete s.assessmentPack;delete s.assessmentDispatch;
 }
 switch(action){
  case 'assessmentPackPrepared':
  case 'assessmentRequestSent':{
   if(context.projectStatus==='closed'||!awaitingAssessmentReport(s)||context.onHold||context.clientStopped)fail('An active assessment awaiting findings is required. Resolve any hold before preparing or sending its documents.');
   const preparing=action==='assessmentPackPrepared';
   if(preparing)optionalExact(data,['instructions','reportTemplateRevision','requestFileId','reportFileId'],['reportTemplateSlot']);
   else exact(data,['sentOn','technicianId','technicianName','technicianEmail','requestFileId','reportFileId']);
   for(const id of [data.requestFileId,data.reportFileId])if(typeof id!=='string'||!id||id.length>100||!/^[a-zA-Z0-9-]+$/.test(id))fail('Choose the two saved assessment documents.');
   if(data.requestFileId===data.reportFileId)fail('The request and report must be separate files.');
   if(preparing){
    if(!Number.isSafeInteger(data.reportTemplateRevision)||data.reportTemplateRevision<0)fail('Choose a valid assessment report template.');
    if(Object.hasOwn(data,'reportTemplateSlot')&&!['clinic','general'].includes(data.reportTemplateSlot))fail('Choose a valid assessment form.');
    if(data.reportTemplateSlot==='clinic'&&context.programme!=='FW')fail('Choose the clinic form for a Freedom Wheels project.');
    value={...data,instructions:text(data.instructions,2000)};s.assessmentPack=value;delete s.assessmentDispatch;
   }else{
    if(!s.assessmentPack||s.assessmentPack.requestFileId!==data.requestFileId||s.assessmentPack.reportFileId!==data.reportFileId)fail('Review the latest saved assessment documents before recording dispatch.');
    if(s.assessmentDispatch?.requestFileId===data.requestFileId&&s.assessmentDispatch?.reportFileId===data.reportFileId)fail('Sending these assessment documents has already been recorded.');
    if(!/^person-[a-z\d-]+$/i.test(data.technicianId)||data.technicianId.length>100)fail('Choose an assigned technician.');
    const technicianEmail=text(data.technicianEmail,254);
    if(!/^[^\s@<>,;?&#]+@[^\s@<>,;?&#]+\.[^\s@<>,;?&#]+$/.test(technicianEmail))fail('Enter one valid technician email address.');
    value={...data,sentOn:occurredOn(data.sentOn),technicianName:text(data.technicianName,120),technicianEmail};s.assessmentDispatch=value;
   }
   break;
  }
  case 'assessmentDecision':exact(data,['required','reason']);if(typeof data.required!=='boolean')fail('Choose whether an assessment is required.');if(s.quotes.length&&stage(s)!=='enquiry')fail('Return to the assessment decision before changing it.');value={required:data.required,reason:text(data.reason)};s.assessmentDecision=value;s.assessment=null;if(s.schema===2)s.assessmentReview=null;break;
  case 'assessmentComplete':optionalExact(data,['notes'],['estimate']);if(!s.assessmentDecision?.required)fail('An assessment must be selected first.');if(s.quotes.length&&stage(s)!=='assessment')fail('Return to assessment before changing it.');value={notes:text(data.notes)};if(Object.hasOwn(data,'estimate')){const e=data.estimate,limits={materialCostCents:1000000000,workMinutes:6000000,travelMinutes:6000000,travelDistanceMilliKm:1000000000};if(!e||typeof e!=='object'||Array.isArray(e)||!Object.keys(e).length||Object.keys(e).some(k=>!Object.hasOwn(limits,k)||!Number.isSafeInteger(e[k])||e[k]<0||e[k]>limits[k]))fail('Enter valid assessment material, time and travel estimates.');value.estimate={...e};}s.assessment=value;if(s.schema===2)s.assessmentReview=null;break;
  case 'assessmentReview':{if(s.schema!==2)fail('This workflow uses the earlier review sequence.');exact(data,['approved','qualityReviewed','safetyReviewed','costsReviewed','reference','reviewedOn','notes']);if(!readyAssessment(s))fail('Record the assessment decision and any required findings first.');if(s.quotes.length&&stage(s)!=='assessment_review')fail('Return to assessment review before changing it.');if(typeof data.approved!=='boolean'||data.qualityReviewed!==true||data.safetyReviewed!==true||data.costsReviewed!==true)fail('Confirm engineering quality, safety and cost review.');value={...data,reference:text(data.reference,300),reviewedOn:occurredOn(data.reviewedOn),notes:text(data.notes),at,actor};s.assessmentReview=value;break;}
  case 'workRequest':{if(s.schema!==2)fail('This workflow uses the earlier authorisation sequence.');exact(data,['quoteVersion','reference','sentOn','instructions']);if(!s.assessmentReview?.approved||!s.acceptance||data.quoteVersion!==currentQuote(s)?.version||s.acceptance.quoteVersion!==data.quoteVersion||s.revisionRequested)fail('Review the assessment and record acceptance of the current quote first.');if(requiresBuildPayment(s,context)&&(s.financeClearance?.status!=='paid'||s.financeClearance.quoteVersion!==data.quoteVersion))fail('Finance must confirm payment received for the current invoice-before-build quote before purchasing or building.');if(s.workRequest)fail('The project request is already recorded; revise the quote to change its authorisation.');if(context.onHold||context.clientStopped)fail('Resolve the project hold and client stop before authorising work.');value={quoteVersion:data.quoteVersion,reference:text(data.reference,300),sentOn:occurredOn(data.sentOn),instructions:text(data.instructions,2000),at,actor};s.workRequest=value;break;}
  case 'quote':{
   optionalExact(data,['lines','notes'],['pricing']);if(context.enforceQuotePolicy===true&&!data.pricing)fail('Record the product manager quote approval, service charge and invoice-before-build decision before saving.');if(!readyAssessment(s))fail('Complete the assessment decision first.');if(s.schema===2&&!s.assessmentReview?.approved)fail('Review the assessment for engineering quality, safety and costs first.');if(s.work&&s.work.status!=='paused')fail('Request a revision and pause work before changing the quote.');if(s.acceptance||s.financeClearance)fail('Request a revision before replacing an accepted quote.');if(!Array.isArray(data.lines)||!data.lines.length||data.lines.length>20)fail('Record between one and twenty quote lines.');
   const lines=data.lines.map(l=>{exact(l,['type','description','quantityMilli','unitPriceCents']);if(!lifecycleCostTypes.includes(l.type)||!Number.isSafeInteger(l.quantityMilli)||l.quantityMilli<1||l.quantityMilli>1000000||!Number.isSafeInteger(l.unitPriceCents)||l.unitPriceCents<0||l.unitPriceCents>100000000)fail('Use valid quote types, quantities and integer-cent prices.');const amountCents=Math.round(l.quantityMilli*l.unitPriceCents/1000);return {type:l.type,description:text(l.description,300),quantityMilli:l.quantityMilli,unitPriceCents:l.unitPriceCents,amountCents};});const totalCents=lines.reduce((n,l)=>n+l.amountCents,0);if(totalCents>1000000000)fail('Quote total is too large.');let pricing;if(Object.hasOwn(data,'pricing')){const p=data.pricing;exact(p,['serviceHoursMilli','serviceRateCents','serviceChargeCents','adjustmentReason','approvedBy','approvalReference','approvedOn','invoiceBeforeBuild','fundingUncertain','invoiceReason']);if(!Number.isSafeInteger(p.serviceHoursMilli)||p.serviceHoursMilli<0||p.serviceHoursMilli>20000000||!Number.isSafeInteger(p.serviceRateCents)||p.serviceRateCents<0||p.serviceRateCents>100000000||!Number.isSafeInteger(p.serviceChargeCents)||p.serviceChargeCents<0||p.serviceChargeCents>1000000000)fail('Enter valid estimated service hours, rate and approved service charge.');const labour=lines.filter(l=>l.type==='labour');if(p.serviceChargeCents!==labour.reduce((n,l)=>n+l.amountCents,0)||p.serviceHoursMilli!==labour.reduce((n,l)=>n+l.quantityMilli,0))fail('The approved service charge and hours must match the labour / service quote lines.');if(context.labourRateCents!==undefined&&p.serviceRateCents!==context.labourRateCents)fail('Use the saved project service rate as the adjustment baseline.');if(typeof p.invoiceBeforeBuild!=='boolean'||typeof p.fundingUncertain!=='boolean')fail('Record the invoice-before-build and funding confidence decisions.');if((requiresBuildPayment(s,context)||p.fundingUncertain)&&!p.invoiceBeforeBuild)fail('This project requires invoice-before-build and confirmed payment; the requirement cannot be removed by a quote revision.');const baselineServiceChargeCents=Math.round(p.serviceHoursMilli*p.serviceRateCents/1000);pricing={...p,adjustmentReason:text(p.adjustmentReason,2000,p.serviceChargeCents!==baselineServiceChargeCents),approvedBy:text(p.approvedBy,120),approvalReference:text(p.approvalReference,300),approvedOn:occurredOn(p.approvedOn),invoiceReason:text(p.invoiceReason,2000,p.invoiceBeforeBuild),baselineServiceChargeCents,verification:'operator-recorded-manager-approval'};if(pricing.invoiceBeforeBuild)s.invoiceBeforeBuildRequired=true;}value={version:(currentQuote(s)?.version??0)+1,lines,totalCents,notes:text(data.notes,2000,false),at,actor};if(context.projectDescription!==undefined)value.workDescription=text(context.projectDescription,2000,false);if(pricing)value.pricing=pricing;clearFollowingQuote(s);s.revisionRequested=null;s.quotes.push(value);break;
  }
  case 'peerReview':exact(data,['quoteVersion','reviewerId','approved','notes']);if(s.revisionRequested||!currentQuote(s)||data.quoteVersion!==currentQuote(s).version)fail('Review the current quote version.');if(s.acceptance||s.work&&s.work.status!=='paused')fail('Request a revision before changing an accepted review.');if(typeof data.approved!=='boolean')fail('Record the review decision.');value={quoteVersion:data.quoteVersion,reviewerId:text(data.reviewerId,100),approved:data.approved,notes:text(data.notes),at,actor};s.peerReview=value;if(!data.approved&&!context.legacyPeerReview){value.requiresRevision=true;s.revisionRequested={reason:value.notes,at,actor};}break;
  case 'issueQuote':{
   exact(data,['quoteVersion','sentOn']);if(context.enforceQuotePolicy===true&&!currentQuote(s)?.pricing)fail('Prepare a quote revision with recorded product manager approval and invoice-before-build review before sending.');if(s.revisionRequested||data.quoteVersion!==currentQuote(s)?.version||(s.schema===1&&(!s.peerReview?.approved||s.peerReview.quoteVersion!==data.quoteVersion)))fail('The current quote needs technical peer review first.');if(s.history.some(e=>e.action==='issueQuote'&&e.data.quoteVersion===data.quoteVersion))fail('This quote revision is already recorded as sent.');
   if(Object.hasOwn(context,'historicalQuoteScopes')){
    if(!quoteRevisionScope({state:s,historicalQuoteScopes:context.historicalQuoteScopes}))fail(missingQuoteScopeMessage);
    if(!quoteRevisionProgramme({state:s,programme:context.programme}))fail(missingQuoteProgrammeMessage);
   }
   value={quoteVersion:data.quoteVersion,sentOn:occurredOn(data.sentOn),at,actor};break;
  }
  case 'acceptQuote':exact(data,['quoteVersion','acceptedBy','reference','date']);if(data.quoteVersion!==currentQuote(s)?.version||s.revisionRequested||(s.schema===1&&(!s.peerReview?.approved||s.peerReview.quoteVersion!==data.quoteVersion)))fail('The current quote needs technical peer review first.');if(s.schema===2&&!s.history.some(e=>e.action==='issueQuote'&&e.data.quoteVersion===data.quoteVersion))fail('Record when the current quote was sent before accepting it.');if(s.acceptance)fail('Client acceptance is already recorded; request a revision to change it.');value={quoteVersion:data.quoteVersion,acceptedBy:text(data.acceptedBy,120),reference:text(data.reference,300),date:s.schema===2?occurredOn(data.date):day(data.date),at,actor};s.acceptance=value;break;
  case 'returnTo':{
   exact(data,['target','reason']);if(!lifecycleReturnTargets(s).includes(data.target))fail('Choose an earlier completed workflow step.');value={target:data.target,reason:text(data.reason)};if(s.schema===2){const index=schema2ReturnStages.indexOf(data.target);if(index<=3){clearFollowingQuote(s);s.revisionRequested={reason:value.reason,at,actor};}if(index<=2)s.assessmentReview=null;if(index<=1)s.assessment=null;if(index===0)s.assessmentDecision=null;if(index<=4){s.acceptance=null;s.workRequest=null;}if(index===5)s.workRequest=null;if(index<=6&&s.work)s.work={...s.work,status:'paused'};if(index<=7)s.signoff=null;if(index<=8)s.financeHandoff=null;s.financeFinalisation=null;s.closed=null;break;}const index=returnStages.indexOf(data.target);
   if(index<=3)clearFollowingQuote(s);
   if(index<=2)s.revisionRequested={reason:value.reason,at,actor};
   if(index<=1)s.assessment=null;
   if(index===0)s.assessmentDecision=null;
   if(index<=4)s.acceptance=null;
   if(index<=5)s.financeClearance=null;
   if(index<=6&&s.work)s.work={...s.work,status:'paused'};
   if(index<=7)s.signoff=null;
   s.financeFinalisation=null;s.closed=null;break;
  }
  case 'revise':exact(data,['reason']);if(!currentQuote(s))fail('There is no quote to revise.');value={reason:text(data.reason)};clearFollowingQuote(s);s.revisionRequested={...value,at,actor};break;
  case 'financeClearance':exact(data,['quoteVersion','status','reference','notes','confirmedOn']);if(actor.role!=='administrator')fail('An administrator must record finance confirmation.',403);if(!s.acceptance||data.quoteVersion!==currentQuote(s)?.version||s.acceptance.quoteVersion!==data.quoteVersion)fail('Record client acceptance before finance clearance.');if(requiresBuildPayment(s,context)&&data.status!=='paid')fail('Invoice-before-build requires payment received; an exemption does not authorise purchasing or building.');if(!['paid','exempt'].includes(data.status))fail('Choose recorded payment or authorised exemption.');if(s.work&&s.work.status!=='paused')fail('Pause work through a revision before changing finance clearance.');value={quoteVersion:data.quoteVersion,status:data.status,reference:text(data.reference,300),notes:text(data.notes,2000,data.status==='exempt'),confirmedOn:requiresBuildPayment(s,context)?occurredOn(data.confirmedOn):day(data.confirmedOn),verification:'operator-recorded-external',at,actor};s.financeClearance=value;break;
  case 'work':optionalExact(data,['status','notes'],['deliveredOn','deliveredQuantity']);if(!['in_progress','complete'].includes(data.status))fail('Choose work in progress or completed.');if(!lifecycleGate(s,context).allowed)fail(lifecycleGate(s,context).reasons.join(' '));if(context.onHold||context.clientStopped)fail('Resolve the project hold and client stop before work continues.');if(s.signoff)fail('Customer sign-off is already recorded.');value={status:data.status,notes:text(data.notes),at,actor};if(Object.hasOwn(data,'deliveredOn')||Object.hasOwn(data,'deliveredQuantity')){if(data.status!=='complete')fail('Record final delivery with completed work.');if(context.programme!=='FW')fail('Bike delivery is only recorded for Freedom Wheels projects.');value.deliveredOn=occurredOn(data.deliveredOn);value.deliveredQuantity=bikeCount(data.deliveredQuantity);}s.work=value;break;
  case 'signoff':exact(data,['acceptedBy','reference','signedOn','notes']);if(s.work?.status!=='complete')fail('Complete work before recording customer sign-off.');if(s.signoff)fail('Customer sign-off is already recorded.');value={acceptedBy:text(data.acceptedBy,120),reference:text(data.reference,300),signedOn:s.schema===2?occurredOn(data.signedOn):day(data.signedOn),notes:text(data.notes,2000,false),at,actor};s.signoff=value;break;
  case 'costReturn':{
   optionalExact(data,['lines','notes'],['receivedOn','sourceFileId','technicianId','supersedesVersion']);
   const named=Object.hasOwn(data,'technicianId');
   const member=named?costMember(context.assignedTechnicians,data.technicianId):null;
   if(!member&&(hasMemberCosts(s)||context.assignedTechnicians?.length))fail('Select the technician whose return you are recording.');
   if(member&&!data.receivedOn)fail('Record when this technician’s return was received.');
   if(Object.hasOwn(data,'supersedesVersion')){
    const prior=currentCostReturns(s).find(item=>item.version===data.supersedesVersion);
    if(!member||prior?.technicianId!==member.id||s.returnPayments?.[prior.version]||s.returnNoPayments?.[prior.version])fail('Only a current unpaid return for the same technician can be corrected.');
   }
   if(!Array.isArray(data.lines)||data.lines.length>20)fail('Record at most twenty actual-cost lines.');const lines=data.lines.map(l=>{exact(l,['type','description','quantityMilli','unitPriceCents']);if(!lifecycleCostTypes.includes(l.type)||!Number.isSafeInteger(l.quantityMilli)||l.quantityMilli<1||l.quantityMilli>1000000||!Number.isSafeInteger(l.unitPriceCents)||l.unitPriceCents<0||l.unitPriceCents>100000000)fail('Use valid quantities and integer-cent prices.');return {...l,description:text(l.description,300),amountCents:Math.round(l.quantityMilli*l.unitPriceCents/1000)};});const totalCents=lines.reduce((n,l)=>n+l.amountCents,0);if(totalCents>1000000000)fail('Actual-cost total is too large.');s.costReturns??=[];value={version:s.costReturns.length+1,lines,totalCents,notes:text(data.notes,2000,!lines.length),at,actor};if(Object.hasOwn(data,'receivedOn'))value.receivedOn=occurredOn(data.receivedOn);
   if(Object.hasOwn(data,'sourceFileId')){
    const file=context.costReturnFile;
    if(typeof data.sourceFileId!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(data.sourceFileId)||file?.id!==data.sourceFileId)fail('Choose an available original from this project.');
    value.sourceFileId=file.id;value.sourceFileName=text(file.name,180);
   }
   if(member){
    if(!totalCents)fail('Record a positive actual cost, or confirm that the technician has no costs.');
    value.technicianId=member.id;value.technicianName=member.name;
    if(Object.hasOwn(data,'supersedesVersion'))value.supersedesVersion=data.supersedesVersion;
    if(s.memberNoCosts)delete s.memberNoCosts[member.id];
   }
   s.costReturns.push(value);if(s.schema===2)s.financeHandoff=null;break;
  }
  case 'memberNoCosts':{
   exact(data,['technicianId','confirmedOn']);
   const member=costMember(context.assignedTechnicians,data.technicianId);
   if(currentCostReturns(s).some(item=>item.technicianId===member.id))fail('This technician already has a cost return.');
   if(s.memberNoCosts?.[member.id])fail('No costs have already been confirmed for this technician.');
   value={technicianId:member.id,technicianName:member.name,confirmedOn:occurredOn(data.confirmedOn),at,actor};
   (s.memberNoCosts??={})[member.id]=value;
   break;
  }
  case 'returnPayment':
  case 'returnNoPayment':{
   const paid=action==='returnPayment';
   exact(data,paid?['returnVersion','paidOn','paymentNumber']:['returnVersion','confirmedOn','reference','reason']);
   if(actor.role!=='administrator')fail('An administrator must record a technician reimbursement.',403);
   if(s.financeFinalisation)fail('Reopen Finance before recording another reimbursement.');
   const claim=currentCostReturns(s).find(item=>item.version===data.returnVersion&&item.technicianId);
   if(!claim)fail('Select a current technician return for reimbursement.');
   if(s.returnPayments?.[claim.version]||s.returnNoPayments?.[claim.version])fail('This return already has a recorded reimbursement or authorised no-payment decision.');
   if(!paid){
    const confirmedOn=occurredOn(data.confirmedOn);
    if(confirmedOn<claim.receivedOn)fail('A Finance decision cannot precede receipt of the return.');
    value={returnVersion:claim.version,confirmedOn,reference:text(data.reference,120),reason:text(data.reason,1000),at,actor};
    (s.returnNoPayments??={})[claim.version]=value;break;
   }
   const paidOn=occurredOn(data.paidOn);
   if(paidOn<claim.receivedOn)fail('The reimbursement date cannot precede the return received date.');
   value={returnVersion:claim.version,paidOn,paymentNumber:text(data.paymentNumber,120),at,actor};
   if(/[\r\n\t]/.test(value.paymentNumber))fail('Use a payment number without line breaks or tabs.');
   (s.returnPayments??={})[claim.version]=value;
   break;
  }
  case 'finaliseCostSummary':{
   exact(data,['confirmedOn']);
   const team=context.assignedTechnicians;
   if(!Array.isArray(team)||team.length>20||new Set(team.map(member=>member.id)).size!==team.length)fail('Review the assigned technical team.');
   const members=team.map(member=>costMember(team,member.id)).sort((a,b)=>a.id.localeCompare(b.id));
   const claims=currentCostReturns(s);
   const noCosts=members.map(member=>s.memberNoCosts?.[member.id]).filter(Boolean);
   if(!members.length&&!claims.length)fail('Assign the technical members or record the project cost return first.');
   const missing=members.filter(member=>!claims.some(item=>item.technicianId===member.id)&&!s.memberNoCosts?.[member.id]);
   if(missing.length)fail('Record a return or confirm no costs for '+missing.map(member=>member.name).join(', ')+'.');
   const confirmedOn=occurredOn(data.confirmedOn);
   if(claims.some(item=>item.receivedOn>confirmedOn)||noCosts.some(item=>item.confirmedOn>confirmedOn))fail('Confirm all returns on or after their receipt and no-cost confirmation dates.');
   const returnVersions=claims.map(item=>item.version);
   const payments=Object.fromEntries(claims.filter(item=>s.returnPayments?.[item.version]?.paidOn<=confirmedOn).map(item=>[item.version,s.returnPayments[item.version]]));
   const noPayments=Object.fromEntries(claims.filter(item=>s.returnNoPayments?.[item.version]?.confirmedOn<=confirmedOn).map(item=>[item.version,s.returnNoPayments[item.version]]));
   value={version:(s.costSummaries?.length??0)+1,confirmedOn,members,returnVersions,noCosts,payments,noPayments,totalCents:claims.reduce((total,item)=>total+item.totalCents,0),at,actor};
   (s.costSummaries??=[]).push(value);s.activeCostSummaryVersion=value.version;
   break;
  }
  case 'reviseCostSummary':{
   exact(data,['reason']);
   if(!s.activeCostSummaryVersion&&!s.financeHandoff)fail('There is no final cost summary to reopen.');
   value={reason:text(data.reason),at,actor};
   s.activeCostSummaryVersion=null;s.financeHandoff=null;s.financeFinalisation=null;
   break;
  }
  case 'cancel':{
   optionalExact(data,['reason'],['cancelledQuantity']);if(s.cancellation)fail('Cancellation is already recorded.');
   value={reason:text(data.reason),at,actor};
   if(Object.hasOwn(data,'cancelledQuantity')){if(context.programme!=='FW')fail('Bike cancellation is only recorded for Freedom Wheels projects.');value.cancelledQuantity=bikeCount(data.cancelledQuantity,0);}
   s.cancellation=value;
   if(context.closeEnquiryWithoutFinance===true){
    if(!canCancelEnquiryWithoutFinance(previous,context))fail('This cancellation requires the Finance workflow.');
    value.closedWithoutFinance=true;s.closed={reason:value.reason,at,actor};
   }else{
    s.financeFinalisation=null;
    if(s.schema===2){s.workRequest=null;s.financeHandoff=null;}
    s.work={status:'stopped',notes:value.reason,at,actor};
   }
   break;
  }
  case 'financeHandoff':{
   if(s.schema!==2)fail('This workflow uses the earlier finance sequence.');
   const summaryMode=hasMemberCosts(s)||context.assignedTechnicians?.length;
   const key=summaryMode?'costSummaryVersion':'costReturnVersion';
   exact(data,[key,'reference','sentOn','notes']);
   if(!s.signoff&&!s.cancellation)fail('Record customer sign-off before the finance handoff.');
   const version=summaryMode?s.activeCostSummaryVersion:s.costReturns?.at(-1)?.version;
   if(!version||data[key]!==version)fail(summaryMode?'Confirm all returns and select the current final cost summary.':'Send the current actual cost return and summary to Finance.');
   if(s.financeHandoff)fail('Finance handoff is already recorded for these costs.');
   const sentOn=occurredOn(data.sentOn);
   if(summaryMode&&sentOn<s.costSummaries.at(-1).confirmedOn)fail('The sent date cannot precede the cost summary confirmation.');
   value={[key]:version,reference:text(data.reference,300),sentOn,notes:text(data.notes,2000,false),at,actor};s.financeHandoff=value;break;
  }
  case 'financeFinalise':{
   exact(data,['reference','confirmedOn','notes',...(s.schema===2?['clientPaymentResolved','technicianPaymentResolved']:[])]);
   if(s.schema===2&&!currentCostHandoff(s))fail('Record the current cost summary handoff to Finance first.');
   if(hasMemberCosts(s)&&!s.activeCostSummaryVersion)fail('Confirm all returns and finalise the cost summary first.');
   if(currentCostReturns(s).some(item=>item.technicianId&&!s.returnPayments?.[item.version]&&!s.returnNoPayments?.[item.version]))fail('Record reimbursement or an authorised no-payment decision for each technician cost return before finalising Finance.');
   if(s.schema===2&&(data.clientPaymentResolved!==true||data.technicianPaymentResolved!==true))fail('Finance must confirm client payment and technician reimbursement are resolved.');
   if(actor.role!=='administrator')fail('An administrator must record finance finalisation.',403);
   if(!s.signoff&&!s.cancellation)fail('Record customer sign-off before finance finalisation.');
   if(!s.costReturns?.length&&!s.activeCostSummaryVersion)fail('Record the actual cost return, including a no-cost explanation when appropriate.');
   if(s.financeFinalisation)fail('Finance finalisation is already recorded.');
   value={reference:text(data.reference,300),confirmedOn:s.schema===2?occurredOn(data.confirmedOn):day(data.confirmedOn),notes:text(data.notes,2000,false),...(s.activeCostSummaryVersion?{costSummaryVersion:s.activeCostSummaryVersion}:{costReturnVersion:s.costReturns.at(-1).version}),verification:'operator-recorded-external',at,actor};
   if(s.schema===2)Object.assign(value,{clientPaymentResolved:true,technicianPaymentResolved:true});s.financeFinalisation=value;break;
  }
  case 'close':exact(data,['reason']);if(!s.financeFinalisation||(!s.cancellation&&(!s.signoff||s.work?.status!=='complete')))fail('Finish work, customer sign-off and finance finalisation before closing.');if(context.onHold||context.clientStopped){if(!s.cancellation)fail('Resolve the hold before closing the project.');}value={reason:text(data.reason),at,actor};s.closed=value;break;
  case 'reopen':exact(data,['reason']);if(!s.closed)fail('This project is not closed.');value={reason:text(data.reason)};s.closed=null;s.signoff=null;s.financeFinalisation=null;if(s.schema===2){s.workRequest=null;s.financeHandoff=null;}if(s.cancellation){s.cancellation=null;clearFollowingQuote(s);s.work=null;if(s.quotes.length)s.revisionRequested={...value,at,actor};}else s.work={status:s.schema===2?'paused':'in_progress',notes:value.reason,at,actor};break;
  default:fail('Choose a supported lifecycle action.');
 }
 if(paymentPolicy.paymentPolicy&&(s.acceptance||s.workRequest||s.work))s.freedomWheelsPaymentRequired=true;s.stage=stage(s);s.history.push({action,data:value,at,actor,...programmeEvidence});return s;
}
