import {showMail} from './mail-draft.js';
import {node,action,field,notice,request,downloadProjectFile} from './project-care.js';
import {savedAssessmentReport} from './assessment-pack-model.js';
import {residentialAddressText} from './client-address.js';
import {awaitingAssessmentReport,hasMemberCosts,lifecycleGate,lifecycleCostLabels,missingQuoteProgrammeMessage,missingQuoteScopeMessage,quoteRevisionProgramme,quoteRevisionScope} from './lifecycle-model.js';
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=c=>new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD'}).format((c??0)/100);
export function storedZip(files){
 const enc=new TextEncoder(),parts=[],directory=[];let offset=0;
 const crc=bytes=>{let c=0xffffffff;for(const b of bytes){c^=b;for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0);}return(c^0xffffffff)>>>0;};
 for(const file of files){const name=enc.encode(file.name),data=typeof file.data==='string'?enc.encode(file.data):file.data,checksum=crc(data),h=new Uint8Array(30+name.length),v=new DataView(h.buffer);v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint32(14,checksum,true);v.setUint32(18,data.length,true);v.setUint32(22,data.length,true);v.setUint16(26,name.length,true);h.set(name,30);parts.push(h,data);const d=new Uint8Array(46+name.length),dv=new DataView(d.buffer);dv.setUint32(0,0x02014b50,true);dv.setUint16(4,20,true);dv.setUint16(6,20,true);dv.setUint16(8,0x800,true);dv.setUint32(16,checksum,true);dv.setUint32(20,data.length,true);dv.setUint32(24,data.length,true);dv.setUint16(28,name.length,true);dv.setUint32(42,offset,true);d.set(name,46);directory.push(d);offset+=h.length+data.length;}
 const size=directory.reduce((n,b)=>n+b.length,0),end=new Uint8Array(22),v=new DataView(end.buffer);v.setUint32(0,0x06054b50,true);v.setUint16(8,files.length,true);v.setUint16(10,files.length,true);v.setUint32(12,size,true);v.setUint32(16,offset,true);return new Blob([...parts,...directory,end],{type:'application/zip'});
}
function download(blob,name){const url=URL.createObjectURL(blob),a=node('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);}
const safeName=s=>String(s).replace(/[^a-zA-Z0-9._-]/g,'_').slice(0,100);
export async function readFinanceSnapshot(projectId,read=request){
 const snapshot=await Promise.all([read('projects/'+projectId),read(`projects/${projectId}/lifecycle`),read(`projects/${projectId}/operations`),read(`projects/${projectId}/attachments`),read(`projects/${projectId}/work-plan`),read('business-settings')]);
 const reviewerId=snapshot[1].state?.peerReview?.reviewerId,people={items:[]};
 if(reviewerId){const selected=await read('selections/people/'+encodeURIComponent(reviewerId));if(selected.item)people.items.push({id:selected.item.id,name:selected.item.name});}
 return [...snapshot,people];
}
export function assertStableFinanceSnapshot(before,after){
 const [project,lifecycle,operations,,plan]=before;
 if([project,operations,plan].filter(Boolean).some(record=>record.version!==lifecycle.version)||JSON.stringify(before)!==JSON.stringify(after))throw Error('Project or supporting records changed while preparing the document. Please download it again.');
}
export function workflowNotice(current){
 const s=current.state;
 if(!s)return '<p>Legacy project: no guided workflow decisions recorded.</p>';
 const position=s.closed?'Project closed — no further work authorised':s.cancellation?'Cancelled — no work authorised':s.work?.status==='complete'?'Work completed — follow the remaining sign-off and Finance steps':current.workGate?.allowed?'Recorded prerequisites complete — follow the current project stage':'Prerequisites incomplete — work must not commence';
 return record('Workflow stage',(current.effectiveStage??s.stage).replaceAll('_',' '))+record('Work position',position)+(s.cancellation?record('CANCELLED — do not commence work',s.cancellation.reason):'')+(s.revisionRequested?record('QUOTE REVISION REQUIRED — previous approvals do not authorise work',s.revisionRequested.reason):'')+(s.closed?record('CLOSED',s.closed.reason):'');
}
let documentLogo;
function printableDocumentBrand(business={},logo='',useIssuerTitle=false){
 const image=/^data:image\/png;base64,[a-z0-9+/]+={0,2}$/i.test(logo)
  ?`<img src="${logo}" width="468" height="90" alt="TADSA">`:'';
 const title=useIssuerTitle&&business.issuerName?escape(business.issuerName):'TADSA · Technology for Ageing &amp; Disability SA';
 const issuer=[useIssuerTitle?'':business.issuerName,business.address,business.contact].filter(value=>typeof value==='string'&&value.trim());
 return image+'<strong>'+title+'</strong>'+
  (issuer.length?`<div class="issuer">${issuer.map(value=>`<div>${escape(value)}</div>`).join('')}</div>`:'');
}
export function readDocumentLogo(){
 documentLogo??=fetch(new URL('./assets/tadsa-logo.png',import.meta.url))
  .then(async response=>{
   if(!response.ok)throw Error('Logo unavailable');
   const bytes=new Uint8Array(await response.arrayBuffer());
   let binary='';
   for(const byte of bytes)binary+=String.fromCharCode(byte);
   return 'data:image/png;base64,'+btoa(binary);
  }).catch(()=>{documentLogo=null;return '';});
 return documentLogo;
}
function htmlDocument(title,body,brand){
 const letterhead=printableDocumentBrand(brand?.business,brand?.logo,brand?.useIssuerTitle);
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title><style>
 body{font:16px/1.5 Arial,sans-serif;color:#17213a;max-width:850px;margin:32px auto;padding:0 24px;overflow-wrap:anywhere}
 header,.acceptance-letterhead{border-bottom:3px solid #748f47;padding-bottom:12px}header img,.acceptance-letterhead img{display:block;width:min(100%,290px);height:auto;margin-bottom:8px;filter:brightness(0)}
 .issuer{font-size:14px;white-space:pre-line}.muted{color:#536078}h1{color:#2f3e84;font-size:28px;margin:12px 0 0}h2{font-size:20px;margin-top:24px}
 table{border-collapse:collapse;width:100%}td,th{padding:8px;text-align:left;border-bottom:1px solid #aaa;vertical-align:top}
 .request-context{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:8px 20px;margin:0}
 .request-context>div{border-left:2px solid #a9b0bf;padding:0 8px}.request-context dt{font-weight:700}.request-context dd{margin:0;white-space:pre-line}
 pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit}.customer-acceptance{border-top:1px solid #aaa;margin-top:28px;padding-top:18px}
 .quote-service h2,.quote-service h3{margin-bottom:.25em}.quote-service p{margin:.4em 0}.quote-service .scope{white-space:pre-line}
 .quote-service .signature-row{display:flex;align-items:end;gap:1.5em}.quote-service .write-in{display:flex;align-items:end;gap:.5em;flex:1;padding-top:1em}
 .quote-service .write-in::after{content:"";border-bottom:1px solid currentColor;min-width:2em;flex:1}
 .quote-service .short{flex:.55}.quote-service .quote-appendix{border-top:1px solid #aaa;margin-top:2em;padding-top:1em}
 @media print{
  @page{size:A4;margin:16mm}
  body{margin:0;padding:0;max-width:none;font-size:11pt;line-height:1.35}
  header,.acceptance-letterhead{padding-bottom:6px}header img,.acceptance-letterhead img{width:215px;margin-bottom:4px}
  h1,h2,h3,h4{break-after:avoid}h1{font-size:21pt;margin-top:6px}h2{font-size:15pt;margin:9px 0 4px}h3{margin:7px 0 3px}p{margin:4px 0}
  td,th{padding:4px}.request-context{gap:4px 12px}tr,.request-context>div,.quote-approval{break-inside:avoid}
  body:has(.customer-acceptance){font-size:10.5pt;line-height:1.3}
  body:has(.customer-acceptance) p{margin:3px 0}
  body:has(.customer-acceptance) .request-context{grid-template-columns:repeat(3,minmax(0,1fr))}
  .customer-acceptance{break-before:page;margin:0;padding:0;border:0}
  .quote-service .quote-appendix{break-before:page;border:0;margin:0;padding:0}
 }
 </style></head><body><header>${letterhead}<h1>${escape(title)}</h1></header>${body}</body></html>`;
}
const record=(label,value)=>`<p><strong>${escape(label)}:</strong> ${escape(value||'Not recorded')}</p>`;
export function decisionSummary(state,people=[]){
 const s=state??{},who=x=>x?.actor?.displayName||'Operator not recorded';
 const assessment=s.assessmentDecision?{...s.assessmentDecision,actor:s.assessmentDecision.actor??s.history?.findLast(e=>e.action==='assessmentDecision')?.actor}:null;
 const section=(title,value,fields)=>`<h3>${escape(title)}</h3>${value?fields.map(([label,text])=>record(label,text)).join('')+record('Recorded by',who(value)):'<p>Not recorded.</p>'}`;
 return (s.quotes?.at(-1)?.pricing?section('Product manager quote approval',s.quotes.at(-1),[['Approved by',s.quotes.at(-1).pricing.approvedBy],['Approval evidence',s.quotes.at(-1).pricing.approvalReference],['Approval date',s.quotes.at(-1).pricing.approvedOn],['Service charge included',money(s.quotes.at(-1).pricing.serviceChargeCents)],['Service charge adjustment reason',s.quotes.at(-1).pricing.adjustmentReason],['Invoice before build',s.quotes.at(-1).pricing.invoiceBeforeBuild?'Required — payment must be confirmed before purchasing/building':'Final invoice after completion'],['Funding doubts',s.quotes.at(-1).pricing.fundingUncertain?'Yes':'No'],['Decision reason',s.quotes.at(-1).pricing.invoiceReason]]):'')+section('Assessment',assessment,[['Decision',s.assessmentDecision?.required?'Assessment required':'Assessment not required'],['Reason',s.assessmentDecision?.reason],['Findings',s.assessment?.notes],['Findings recorded by',s.assessment?who(s.history?.findLast(e=>e.action==='assessmentComplete')):'Not recorded']])+
 (s.schema===2&&!s.peerReview?'':section('Technical peer review',s.peerReview,[['Reviewer',people.find(p=>p.id===s.peerReview?.reviewerId)?.name||'Recorded technical member'],['Quote revision',s.peerReview?.quoteVersion],['Decision',s.peerReview?.approved?'Viable':'Revision needed'],['Notes',s.peerReview?.notes]]))+
 (s.schema===2?section('Assessment review',s.assessmentReview,[['Decision',s.assessmentReview?.approved?'Approved for quotation':'Changes required'],['Engineering quality reviewed',s.assessmentReview?.qualityReviewed?'Yes':'Not confirmed'],['Safety reviewed',s.assessmentReview?.safetyReviewed?'Yes':'Not confirmed'],['Costs reviewed',s.assessmentReview?.costsReviewed?'Yes':'Not confirmed'],['Date',s.assessmentReview?.reviewedOn],['Evidence reference',s.assessmentReview?.reference],['Notes',s.assessmentReview?.notes]]):'')+
 section('Client quote acceptance',s.acceptance,[['Accepted by',s.acceptance?.acceptedBy],['Quote revision',s.acceptance?.quoteVersion],['Date',s.acceptance?.date],['Evidence reference',s.acceptance?.reference]])+
 (s.schema===2&&!s.financeClearance?'':section('Finance clearance',s.financeClearance,[['Decision',s.financeClearance?.status==='paid'?'External Finance confirms payment':'External Finance authorises work without prepayment'],['Quote revision',s.financeClearance?.quoteVersion],['Date',s.financeClearance?.confirmedOn],['Evidence reference',s.financeClearance?.reference],['Notes',s.financeClearance?.notes]]))+
 (s.schema===2?section('Work Request authorisation',s.workRequest,[['Quote revision',s.workRequest?.quoteVersion],['Request sent date',s.workRequest?.sentOn],['Evidence reference',s.workRequest?.reference],['Work and access instructions',s.workRequest?.instructions]]):'')+
 (s.schema===2?section('Cost summary sent to Finance',s.financeHandoff,[[s.financeHandoff?.costSummaryVersion?'Cost summary revision':'Cost return revision',s.financeHandoff?.costSummaryVersion??s.financeHandoff?.costReturnVersion],['Sent date',s.financeHandoff?.sentOn],['Evidence reference',s.financeHandoff?.reference],['Notes',s.financeHandoff?.notes]]):'')+
 section('Customer sign-off',s.signoff,[['Accepted by',s.signoff?.acceptedBy],['Date',s.signoff?.signedOn],['Evidence reference',s.signoff?.reference],['Handover notes',s.signoff?.notes]])+
 section('Finance finalisation',s.financeFinalisation,[['Date',s.financeFinalisation?.confirmedOn],['Evidence reference',s.financeFinalisation?.reference],['Notes',s.financeFinalisation?.notes],...(s.schema===2?[['Client payment resolved',s.financeFinalisation?.clientPaymentResolved?'Confirmed by Finance':'Not confirmed'],['Technician reimbursement resolved',s.financeFinalisation?.technicianPaymentResolved?'Confirmed by Finance':'Not confirmed']]:[])]);
}
export function invoiceSummary(invoices=[],payments=[]){
 if(!invoices.length)return '<p>No draft invoices recorded in this application.</p>';
 return invoices.map(i=>{const s=i.snapshot??i,receipts=payments.filter(p=>p.invoiceId===i.id),paid=receipts.reduce((n,p)=>n+p.amountCents,0);return `<h3>${escape(i.number)}</h3>`+record('Recipient',s.payerName)+record('Billing address',s.billingAddress)+record('Invoice date',s.invoiceDate)+quoteTable(s,'Draft invoice total',false)+record('GST',s.business?.gstConfirmed?money(s.gstCents??0):'Tax treatment unconfirmed')+record('Recorded receipts',money(paid))+record('Outstanding',money(s.totalCents-paid))+(receipts.length?'<h4>Receipt evidence</h4>'+receipts.map(p=>record(p.receivedOn,`${money(p.amountCents)} · ${p.reference}`)).join(''):'<p>No receipts recorded.</p>');}).join('');
}
function quoteTable(quote,totalLabel='Estimate total',showTaxNote=true){return quote?`<table><thead><tr><th>Item</th><th>Quantity</th><th>Rate</th><th>Amount</th></tr></thead><tbody>${quote.lines.map(l=>`<tr><td>${escape(l.description)}${l.type?' ('+escape(lifecycleCostLabels[l.type]??l.type)+')':''}</td><td>${escape((l.quantityMilli??1000)/1000)}</td><td>${escape(money(l.unitPriceCents??l.amountCents))}</td><td>${escape(money(l.amountCents??Math.round(l.quantityMilli*l.unitPriceCents/1000)))}</td></tr>`).join('')}</tbody></table>${record(totalLabel,money(quote.totalCents))}${quote.pricing?record('Service charge included in the total',money(quote.pricing.serviceChargeCents))+record('Invoice before build',quote.pricing.invoiceBeforeBuild?'Payment required before purchasing or building':'Final invoice after completion'):''}${showTaxNote?'<p class="muted">AUD. Tax treatment must be confirmed before issuing a final financial document. Synthetic demonstration only.</p>':''}`:'<p>No quote recorded.</p>';}
export function assertCurrentClientQuote(current){
 if(current.state?.cancellation||current.state?.revisionRequested)throw Error('This quote is cancelled or awaiting revision. Save a current quote before preparing it for the client.');
 const quote=current.state?.quotes?.at(-1);
 if(!quote)throw Error('Save a quote revision first.');
 if(current.quotePolicyRequired&&!quote.pricing)throw Error('Prepare a reviewed quote revision with recorded product manager approval before sending or downloading it for the client. Historical quotes remain in the project record.');
 const scope=quoteRevisionScope(current,quote);
 if(!scope)throw Error(missingQuoteScopeMessage);
 if(!quoteRevisionProgramme(current,quote))throw Error(missingQuoteProgrammeMessage);
 return scope===quote.workDescription?quote:{...quote,workDescription:scope};
}
export function clientQuoteUnavailableReason(current){
 try{assertCurrentClientQuote(current);return '';}catch(error){return error.message;}
}
export function assertStableDocumentSnapshot(before,after){
 const [project,current,,details]=before;
 if(project.version!==current.version||(details&&details.version!==project.version)||JSON.stringify(before)!==JSON.stringify(after))throw Error('Project or supporting records changed while preparing the document. Please prepare it again.');
}
const validQuoteEmail=email=>email.length<=254&&/^[^\s@<>,;?&#]+@[^\s@<>,;?&#]+\.[^\s@<>,;?&#]+$/.test(email);
export function clientQuoteDraft(project,current,recipient){
 const quote=assertCurrentClientQuote(current),email=String(recipient??'').trim();
 if(!validQuoteEmail(email))throw Error('Enter one valid client email address first.');
 const subject=`TADSA ${project.reference} — quote revision ${quote.version}`;
 const {issuedOn,expires}=quoteIssueDates(current,quote);
 const body=['Hello,',`Re project reference ${project.reference} — quote revision ${quote.version}`,
  'Please find attached our quotation as requested.','Work requested: '+quote.workDescription,quote.notes,
  'Quoted total: '+money(quote.totalCents)+' AUD.',
  issuedOn?`Issued on ${issuedOn}. Valid until ${expires}.`:quoteValidityTerm,
  'If you would like to proceed, please reply with the approval details requested in the quotation or complete and return its acceptance section.',
  'If you have any questions or would like to discuss the proposed work, please get in touch.',
  'Kind regards,\nProject Manager\n'+quoteOffice.name+'\n'+quoteOffice.street+'\n'+quoteOffice.post+'\nPhone '+quoteOffice.phone+'\nwww.tadsa.org.au\nNDIA provider number 93543924'
 ].filter(Boolean).join('\n\n');
 return {subject,body,href:`mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`};
}
export function quoteValidUntil(at){
 const date=typeof at==='string'?at.slice(0,10):'';if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return '';
 const parsed=new Date(date+'T00:00:00.000Z');if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date)return '';
 parsed.setUTCDate(parsed.getUTCDate()+30);return parsed.toISOString().slice(0,10);
}
const quoteValidityTerm='This quotation is valid for 30 days from its date of issue.';
function quoteIssueDates(current,quote){
 const sent=current.state.history?.find(event=>event.action==='issueQuote'&&event.data?.quoteVersion===quote.version);
 const issuedOn=sent?.data.sentOn,expires=quoteValidUntil(issuedOn);
 return expires?{issuedOn,expires}:{issuedOn:'',expires:''};
}
const quoteOffice={
 name:'Technology for Ageing and Disability (SA) Inc',street:'31 Blacks Rd, Gilles Plains SA 5086',
 post:'PO Box 1096, Gilles Plains SA 5086',phone:'8261 2922',abn:'90797478904',email:'pm@tadsa.org.au'
};
function quoteAcceptance(){
 return `<section class="quote-approval"><h2>Accepting this quotation</h2>
 <h3>Reply by email</h3>
 <p>Reply to <a href="mailto:${quoteOffice.email}">${quoteOffice.email}</a> with the authorised approver’s name, the name and email address of the person or organisation to invoice, and any applicable purchase order, service agreement or service booking number.</p>
 <h3>Complete and return this form</h3>
 <p>Post the completed acceptance to ${quoteOffice.name}, ${quoteOffice.post}.</p>
 <h3>Quotation Acceptance</h3>
 <p>I accept the work and amount in this quotation.</p>
 <p class="signature-row"><span class="write-in">Client or authorised representative name:</span></p>
 <p class="signature-row"><span class="write-in">Signature:</span><span class="write-in short">Date:</span></p></section>`;
}
function freedomWheelsQuoteTerms(reference,version){
 return `<section class="quote-appendix"><h2>Freedom Wheels warranty and standards</h2>
 <p>Quotation ${escape(reference)} / revision ${escape(version)}</p>
 <h3>Warranty</h3><p>Freedom Wheels bikes and trikes come with a five-year warranty on the frame and a six-month warranty on parts.</p>
 <h3>Australian bicycle standards</h3>
 <p>The Australian mandatory standard for pedal bicycles draws on AS/NZS 1927:1998. It excludes one-of-a-kind bicycles constructed for an individual customer. The requirements that apply depend on the cycle supplied.</p>
 <p>Therapeutic supports are selected for the individual rider at their Freedom Wheels trial. Please contact TADSA if you would like the specifications for the cycle and supports in this quotation.</p>
 <p><a href="https://www.productsafety.gov.au/business/search-mandatory-standards/bicycles-mandatory-standard">ACCC Product Safety Australia — Bicycles mandatory standard</a></p></section>`;
}
export function clientQuoteDocument(project,current,client,business={},_plan={},_payer=null,logo=''){
 const quote=assertCurrentClientQuote(current),preparedOn=quote.at?.slice(0,10);
 const {issuedOn,expires}=quoteIssueDates(current,quote);
 const programme=quoteRevisionProgramme(current,quote);
 const title='Quotation — '+project.reference+' / revision '+quote.version;
 const issuer={issuerName:business.issuerName||quoteOffice.name,address:business.address||quoteOffice.street,contact:business.contact||'Phone '+quoteOffice.phone};
 const abn=business.abn||(!business.issuerName?quoteOffice.abn:'');
 const name=client?.person?.name||project.clientName,address=residentialAddressText(client?.details);
 const facts='<h2>Service Agreement</h2>'+(abn?record('ABN',abn):'')+(issuedOn?record('Issued on',issuedOn):preparedOn?record('Prepared on',preparedOn):'')+
  (name?record('Client name',name):'')+(address?record('Client address',address):'');
 const description='<h2>Service summary</h2><p class="scope">'+escape(quote.workDescription)+'</p>'+
  (quote.notes?'<p class="scope">'+escape(quote.notes)+'</p>':'')+record('Quoted total',money(quote.totalCents)+' AUD');
 const tax=business.gstConfirmed===true&&business.gstMode==='not-registered'?'<p>No GST is charged.</p>':'';
 const terms='<h2>Terms and conditions</h2><p>'+quoteValidityTerm+'</p>'+
  (expires?record('Valid until',expires):'')+'<p>Modifications made by TADSA to your equipment may affect the product warranty.</p>';
 const feedback='<h2>Incidents and complaints</h2><p>Clients, NDIS participants, family members, carers and representatives can raise concerns or give TADSA feedback at any time. TADSA reports incidents to the NDIS Quality and Safeguards Commission when required.</p>';
 return htmlDocument(title,'<main class="quote-service">'+facts+description+tax+terms+quoteAcceptance()+feedback+
  (programme==='FW'?freedomWheelsQuoteTerms(project.reference,quote.version):'')+'</main>',{business:issuer,logo,useIssuerTitle:true});
}
function savedCostReturn(current,revision){
 const returns=current.state?.costReturns??[];
 if(!returns.length)throw Error('Record an actual cost return first.');
 const saved=revision==null?returns.at(-1):returns.find(item=>item.version===revision);
 if(!saved)throw Error('This cost return revision is unavailable. Reopen the project and try again.');
 return saved;
}
function costReturnDetails(project,saved){
 return record('Project',project.title)+record('Client',project.clientName)+record('Cost return revision',saved.version)+
  (saved.technicianId?record('Technician',saved.technicianName):'')+record('Cost return received on',saved.receivedOn)+record('Original technician return',saved.sourceFileName)+
  record('Recorded at',saved.at)+record('Recorded by',saved.actor?.displayName);
}
export function costReturnDocument(project,current,revision){
 const saved=savedCostReturn(current,revision);
 const quote=current.state.quotes?.at(-1);
 return htmlDocument('Actual cost return — '+project.reference+' / revision '+saved.version,
  '<p><strong>CRM copy of the technician’s return · Fictional development data · Saved cost evidence, not an invoice</strong></p>'+costReturnDetails(project,saved)+quoteTable(saved,'Actual cost total',false)+record('Cost return notes',saved.notes)+'<h2>Current project context</h2>'+workflowNotice(current)+record('Latest saved quote revision',quote?.version)+record('Latest saved quote total',quote?money(quote.totalCents):'Not recorded')+(saved.technicianId?'':record('Difference from latest saved quote',quote?money(saved.totalCents-quote.totalCents):'Not recorded — no quote saved')));
}
export function usesTeamCostSummary(current){
 return hasMemberCosts(current.state)||Boolean(current.assignedTechnicians?.length&&!current.state?.financeHandoff?.costReturnVersion);
}
export function costSummaryDocument(project,current,revision){
 if(usesTeamCostSummary(current))return teamSummaryDocument(project,current,revision);
 return legacyCostSummary(project,current,revision);
}
function legacyCostSummary(project,current,revision){
 const saved=savedCostReturn(current,revision);
 const totals=new Map();
 for(const line of saved.lines)totals.set(line.type,(totals.get(line.type)??0)+line.amountCents);
 const rows=[...totals].map(([type,cents])=>'<tr><td>'+escape(lifecycleCostLabels[type]??type)+'</td><td>'+money(cents)+'</td></tr>').join('');
 return htmlDocument('Cost summary for Finance — '+project.reference+' / revision '+saved.version,
  '<p>Fictional development data · Actual costs in AUD</p>'+costReturnDetails(project,saved)+
  '<h2>Cost summary</h2><table><thead><tr><th>Cost category</th><th>Amount</th></tr></thead><tbody>'+rows+
  '</tbody><tfoot><tr><th>Total actual cost</th><td>'+money(saved.totalCents)+'</td></tr></tfoot></table>'+
  '<h2>Supporting cost return</h2>'+quoteTable(saved,'Actual cost total',false)+record('Cost return notes',saved.notes));
}
function teamSummaryDocument(project,current,revision){
 const state=current.state,number=revision??state.activeCostSummaryVersion;
 const summary=state.costSummaries?.find(item=>item.version===number);
 if(!summary)throw Error('Confirm All returns received before printing a project cost summary.');
 const claims=summary.returnVersions.map(version=>savedCostReturn(current,version));
 const rows=claims.map(claim=>{
  const paid=summary.payments[claim.version],decision=summary.noPayments?.[claim.version];
  const outcome=paid?'Paid '+paid.paidOn+' · '+paid.paymentNumber:decision?'No payment authorised · '+decision.reference+' · '+decision.reason:'No payment recorded at confirmation';
  return '<tr><td>'+escape(claim.technicianName||'Earlier project-level return')+'</td><td>'+escape(claim.version)+'</td><td>'+escape(claim.receivedOn||'Unknown')+'</td><td>'+money(claim.totalCents)+'</td><td>'+escape(outcome)+'</td></tr>';
 });
 for(const nil of summary.noCosts)rows.push('<tr><td>'+escape(nil.technicianName)+'</td><td colspan="2">No costs confirmed '+escape(nil.confirmedOn)+'</td><td>'+money(0)+'</td><td>No reimbursement due</td></tr>');
 const support=claims.map(claim=>'<h3>'+escape(claim.technicianName||'Earlier project-level return')+' · return '+escape(claim.version)+'</h3>'+quoteTable(claim,'Return total',false)+record('Original return',claim.sourceFileName)+record('Notes',claim.notes)).join('');
 return htmlDocument('Cost summary for Finance — '+project.reference+' / revision '+summary.version,
  record('Project',project.title)+record('Client',project.clientName)+record('All returns received',summary.confirmedOn)+record('Confirmed by',summary.actor?.displayName)+
  record('Assigned technicians at confirmation',summary.members.map(member=>member.name).join(', '))+
  '<table><thead><tr><th>Technician</th><th>Return</th><th>Received</th><th>Actual cost</th><th>Payment at confirmation</th></tr></thead><tbody>'+rows.join('')+'</tbody></table>'+
  record('Total actual cost',money(summary.totalCents))+(support?'<h2>Supporting cost lines</h2>'+support:''));
}
function printCostDocument(html){
 const page=new DOMParser().parseFromString(html,'text/html');
 const sheet=node('article',null,'finance-hard-copy');
 sheet.append(...page.body.childNodes);
 document.querySelector('.finance-hard-copy')?.remove();
 document.body.append(sheet);
 try{window.print();}finally{sheet.remove();}
}
export function projectCoverDocument(project,current,client,details={}){
 const intake=client.details??{},person=client.person??{},residential=residentialAddressText(intake),representative=client.contacts?.find(c=>c.personId===intake.representativePersonId),preferred=intake.preferredContact==='representative'?representative:person;
 return htmlDocument('Enquiry / project cover sheet — '+project.reference,
 '<p><strong>DRAFT · Fictional development data · Internal saved-record summary</strong></p><p>This cover sheet is not approval or authorisation to commence work.</p>'+record('Project',project.title)+record('Project number',project.reference)+record('Client',person.name||project.clientName)+record('Client email',person.email)+record('Client phone',person.phone)+record('Residential address',residential)+record('TADSA work address',intake.sameAsResidential?residential:intake.workAddress)+record('Preferred contact',intake.preferredContact==='representative'?(representative?.name||'Representative no longer linked — review required'):'Client')+record('Preferred contact email',preferred?.email)+record('Preferred contact phone',preferred?.phone)+record('Contact needs',intake.contactNeeds)+record('Work requested',project.summary)+record('Project status',project.status)+record('Target date',project.dueDate)+record('Programme',details.programme==='FW'?'Freedom Wheels (FW)':details.programme)+record('Enquiry source',details.enquirySource)+record('Next follow-up',details.followUpOn)+record('Technical team',(project.relationships??[]).filter(r=>r.role==='Technician').map(r=>r.name).join(', '))+workflowNotice(current));
}
function freedomWheelsRequestDetails(details){if(details.programme!=='FW')return '';const specs=details.freedomWheels??{};const labels={insideLegCm:'Inside leg measurement (cm)',cycleType:'Bike / trike',bikeMake:'Make',bikeSize:'Size',colour:'Colour',pedalClips:'Pedal clips',linkedPedals:'Linked pedals',rearSteering:'Rear steering',handlebars:'Handlebars',backSupport:'Back support',seat:'Seat',bikeSerialNumber:'Serial number',bikeSource:'Source',notes:'Fitting / build notes'};const rows=Object.entries(labels).filter(([key])=>specs[key]).map(([key,label])=>record(label,specs[key])).join('');return rows?'<h2>Freedom Wheels fitting details</h2>'+rows+'<p>Confirm the assessment and approved specification before ordering or building. These recorded details do not replace safety review or authorisation.</p>':'';}
function requestContext(project,client,details){
 const person=client.person??{},intake=client.details??{},address=residentialAddressText(intake),representative=client.contacts?.find(c=>c.personId===intake.representativePersonId),preferred=intake.preferredContact==='representative'?representative:person;
 const facts=entries=>'<dl class="request-context">'+entries.map(([label,value])=>`<div><dt>${escape(label)}</dt><dd>${escape(value||'Not recorded')}</dd></div>`).join('')+'</dl>';
 const team=(project.relationships??[]).filter(relation=>relation.role==='Technician').map(relation=>relation.name).join(', ');
 return '<h2>Project and visit</h2>'+facts([
  ['Project number',project.reference],['Project',project.title],['Assigned technical team',team],
  ['TADSA work address',details.assessmentVisitAddress||(intake.sameAsResidential?address:intake.workAddress)],['Next follow-up',details.followUpOn]
 ])+'<h2>Client and contacts</h2>'+facts([
  ['Client',person.name||project.clientName],['Client phone',person.phone],['Client email',person.email],
  ['Preferred contact',intake.preferredContact==='representative'?(representative?.name||'Representative no longer linked — review required'):'Client'],
  ['Preferred contact email',preferred?.email],['Preferred contact phone',preferred?.phone],['Contact needs',intake.contactNeeds]
 ])+'<h2>Requested scope</h2><p>'+escape(project.summary||'Not recorded')+'</p>'+freedomWheelsRequestDetails(details)+
  '<p>Assignment does not confirm that a technical member has accepted this request. Review the recipient, scope and contact arrangements before sharing.</p>';
}
export function assessmentRequestDocument(project,current,client,details={},brand){
 const s=current.state;
 if(current.workGate?.reasons?.some(reason=>/hold|stop/i.test(reason)))throw Error('Resolve the project hold or client stop before preparing an assessment request.');
 if(project.status==='closed'||!awaitingAssessmentReport(s))throw Error('An assessment request is available only while a required assessment is awaiting findings.');
 const title=details.programme==='FW'?'Assessment request · technician cover note':'Assessment Request';
 const reportInstructions=details.clinicForm
  ?'Return the completed Freedom Wheels clinic form to the project manager. Attach any requested findings, safety considerations or estimates for hours, parts, travel and other costs on a separate sheet or workbook.'
  :'Send the office a separate assessment report covering feasibility, safety and engineering needs, with estimated hours and costs for parts, travel, consumables and other items.';
 return htmlDocument(title+' — '+project.reference,'<p><strong>DRAFT · Fictional development data · Review before sharing</strong></p>'+requestContext(project,client,details)+record('Assessment decision reason',s.assessmentDecision.reason)+record('Instructions to the technical member',details.assessmentInstructions||'Confirm the visit arrangements with the office and client. Return the assessment findings to the office; do not purchase or build from this assessment request.')+'<h2>Report to return</h2><p>'+reportInstructions+' Keep that report in Project files and record the findings before preparing a quote.</p><p>This request is for assessment only. It does not authorise fabrication, purchasing, building or other technical work. Confirm client consent and arrangements before any visit; recheck the live project for a later hold or client stop. Preparing this document does not send it or record acceptance.</p>',brand);
}
function workRequestApproval(state,prepared){
 const accepted=state.acceptance;
 const review=state.schema===2?state.assessmentReview:state.peerReview;
 const savedRequest=state.workRequest;
 const evidence=(...values)=>values.filter(Boolean).join(' · ');
 const reviewSummary=state.schema===2
  ?evidence('Engineering quality, safety and costs reviewed',review?.reviewedOn,review?.reference,review?.notes)
  :evidence('Technical peer review recorded',review?.notes);
 const status=prepared
  ?'Prepared for sending. Wait for the office to send and authorise this specific request before starting.'
  :savedRequest
   ?evidence('Work Request sent',savedRequest.sentOn,savedRequest.reference)
   :'Saved approvals allow work at the current stage.';
 return '<h2>Authorisation</h2>'+
  record('Client quote acceptance',evidence(accepted.acceptedBy,accepted.date,accepted.reference))+
  record('Safety review',reviewSummary)+
  (state.financeClearance?record('Finance clearance',evidence(state.financeClearance.status==='paid'?'Payment confirmed':'Authorised exception',state.financeClearance.reference)):'')+
  record('Work Request status',status);
}
export function technicalTaskRequestDocument(project,current,client,details={},brand){
 const s=current.state;
 const requestDraft=s?.schema===2&&s.stage==='work_request'&&!!s.quotes?.at(-1)&&!!s.acceptance&&s.assessmentReview?.approved&&s.acceptance.quoteVersion===s.quotes.at(-1).version&&(!s.work||s.work.status==='paused')&&Array.isArray(current.workGate?.reasons)&&!current.workGate.reasons.some(r=>/hold|stop/i.test(r))&&lifecycleGate(s,{programme:details.programme??''}).reasons.every(r=>r==='Record the project request sent to authorise the current work.');
 if(project.status==='closed'||!s||s.closed||s.cancellation||s.revisionRequested||(!requestDraft&&(s.stage!=='work'||(s.work&&!['in_progress'].includes(s.work.status))||current.workGate?.allowed!==true||!lifecycleGate(s,{programme:details.programme??''}).allowed)))throw Error(s?.schema===2?'A work request requires the current quote, assessment review and client acceptance at the Work Request or authorised work stage. Resolve any hold or revision first.':'A work request requires the current quote, technical review, client acceptance and Finance clearance, with work permitted at the current stage. Resolve any hold or revision first.');
 const quote=s.quotes.at(-1);if(Object.hasOwn(details,'draftWorkInstructions')&&(typeof details.draftWorkInstructions!=='string'||details.draftWorkInstructions.trim().length>2000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(details.draftWorkInstructions)))throw Error('Enter valid work instructions within 2,000 characters.');
 return htmlDocument('Work Request — '+project.reference+' / quote revision '+quote.version,'<p><strong>DRAFT · Fictional development data · Review before sharing</strong></p>'+requestContext(project,client,details)+workRequestApproval(s,requestDraft)+record(requestDraft?'Instructions after authorisation':'Work Request instructions',s.workRequest?.instructions??details.draftWorkInstructions??'Add work authorisation and access instructions before sending, then record the sent request in the workflow.')+record('Approved quote revision',quote.version)+quoteTable(quote)+record('Quote scope / notes',quote.notes)+'<p>Recheck the live project before work begins. Changes to scope or cost require renewed approval. Return actual costs, receipts and the attached customer acceptance page. Preparing this document does not send it, record technical-member acceptance or start work.</p><section class="customer-acceptance"><div class="acceptance-letterhead">'+printableDocumentBrand(brand?.business,brand?.logo)+'</div><h2>Customer acceptance — completed work</h2>'+record('Project reference',project.reference)+record('Client',project.clientName)+record('Quote revision',quote.version)+'<p>Work completed / changes agreed: __________________________________________________</p><p>____________________________________________________________________________</p><p>Client or authorised representative name: __________________________________________</p><p>Signature: __________________________________ Date: _____________________________</p><p>Technical member name: ________________________________________________________</p><p>Photographs of completed work: obtain the client’s permission before taking or sharing photographs. Record any restrictions with the project documents.</p><p>Permission for project evidence photographs: Yes / No &nbsp; Reference or restrictions: ______________________</p><p>Optional permission for promotional publication: Yes / No / Not requested. Publication restrictions: ______________________</p><p>Promotional permission is separate from acceptance of the completed work and is not required to complete the project.</p><p>Return this acceptance record with the cost return, purchase receipts and permitted photographs. Record the evidence in the project workflow; this blank form does not constitute sign-off.</p></section>',brand);
}
export function renderWorkflowRequestDownloads(parent,project,{assessment=true,task=true,draftInstructions=null}={}){
 if(!assessment&&!task)return;
 const buttons=node('div',null,'actions report-toolbar'),feedback=node('div');parent.append(buttons,feedback);
 const prepare=async(kind)=>{try{
  const read=async()=>{const p=await request('projects/'+project.id);return Promise.all([Promise.resolve(p),request(`projects/${p.id}/lifecycle`),request('clients/'+p.clientId),request(`projects/${p.id}/admin-details`),request('business-settings')]);};
  const [before,logo]=await Promise.all([read(),readDocumentLogo()]);
  const [p,current,client,details,business]=before;
  const html=(kind==='assessment'?assessmentRequestDocument:technicalTaskRequestDocument)(p,current,client,kind==='task'&&draftInstructions?{...details,draftWorkInstructions:draftInstructions()}:details,{business,logo});
  assertStableDocumentSnapshot(before,await read());
  download(new Blob([html],{type:'text/html'}),safeName(p.reference)+'-'+kind+'-request'+(kind==='task'?'-quote-'+current.state.quotes.at(-1).version:'')+'.html');
  feedback.replaceChildren(notice('Draft request downloaded. Open it to review, print or save as PDF. Nothing was sent, accepted or started.'));
 }catch(e){feedback.replaceChildren(notice(e.message,true));}};
 if(assessment)buttons.append(action('Download Assessment Request',()=>prepare('assessment')));
 if(task)buttons.append(action('Download Work Request',()=>prepare('task')));
}
export function renderSavedDocumentDownloads(parent,project,{cover=true,costReturn=true,returns=[],summaries=[],memberCosts=false}={}){
 const feedback=node('div',null,'report-toolbar'),buttons=node('div',null,'actions report-toolbar');parent.append(buttons,feedback);
 const aggregate=memberCosts||summaries.length>0||returns.some(item=>item.technicianId);
 const selection={revision:returns.at(-1)?.version,summary:summaries.at(-1)?.version};
 if(summaries.length>1)field(buttons,'Cost summary revision',selection,'summary','text',summaries.slice().reverse().map(s=>[s.version,'Revision '+s.version+' · '+s.confirmedOn]));
 const revisionPicker=costReturn&&returns.length>1?field(buttons,'Cost return revision',selection,'revision','text',returns.slice().reverse().map(r=>[r.version,'Revision '+r.version+(r.receivedOn?' · '+r.receivedOn:'')])):null;
 const prepare=async(kind,print=false)=>{try{
  const selected=kind==='summary'&&aggregate?selection.summary:selection.revision;
  const revision=selected==null?null:Number(selected);
  const read=async()=>{const p=await request('projects/'+project.id);return Promise.all([Promise.resolve(p),request(`projects/${p.id}/lifecycle`),...(kind==='cover'?[request('clients/'+p.clientId),request(`projects/${p.id}/admin-details`)]:[])]);};
  const before=await read(),[p,current,client,details]=before;
  const renderer=kind==='legacy-summary'?legacyCostSummary:kind==='summary'?costSummaryDocument:costReturnDocument;
  const html=kind==='cover'?projectCoverDocument(p,current,client,details):renderer(p,current,revision);
  assertStableDocumentSnapshot(before,await read());
  if(print){printCostDocument(html);return;}
  const suffix=kind==='cover'?'cover-sheet':(kind==='legacy-summary'?'earlier-cost-summary-':kind==='summary'?'cost-summary-':'cost-return-')+(kind==='summary'&&aggregate?revision:savedCostReturn(current,revision).version);
  download(new Blob([html],{type:'text/html'}),safeName(p.reference)+'-'+suffix+'.html');
  feedback.replaceChildren(notice('Saved document downloaded. Open it to review, print or save as PDF.'));
 }catch(e){feedback.replaceChildren(notice(e.message,true));}};
 if(cover)buttons.append(action('Download enquiry / project cover sheet',()=>prepare('cover')));
 if(costReturn&&returns.length)buttons.append(action('Print cost return',()=>prepare('cost',true)),action('Download saved cost return',()=>prepare('cost')));
 if(aggregate?summaries.length:costReturn&&returns.length)buttons.append(action('Print cost summary',()=>prepare('summary',true)),action('Download cost summary for Finance',()=>prepare('summary')));
 if(aggregate&&returns.some(item=>!item.technicianId)){
  const historic=action('Print earlier project-level cost summary',()=>prepare('legacy-summary',true));
  const show=()=>{historic.hidden=!!returns.find(item=>item.version===Number(selection.revision))?.technicianId;};
  revisionPicker?.addEventListener('change',show);show();buttons.append(historic);
 }
 if(costReturn&&returns.some(item=>item.sourceFileId)){
  const selectedReturn=()=>returns.find(item=>item.version===Number(selection.revision));
  const original=action('Download technician’s original',async()=>{try{
   const saved=selectedReturn();await downloadProjectFile(project.id,saved.sourceFileId,saved.sourceFileName);
   feedback.replaceChildren(notice('Original downloaded. Open the file to print the copy supplied by the technician.'));
  }catch(error){feedback.replaceChildren(notice(error.message,true));}});
  const showOriginal=()=>{original.hidden=!selectedReturn()?.sourceFileId;};
  revisionPicker?.addEventListener('change',showOriginal);showOriginal();buttons.append(original);
 }
}
// Use the very same guards as document generation. Availability is guidance;
// each download still reads a fresh stable snapshot before preparing a file.
export function projectDocumentAvailability(project,current,details={}){
 const reasons={quote:clientQuoteUnavailableReason(current)};const client={person:{},details:{}};
 for(const [kind,prepare] of [['assessment',()=>assessmentRequestDocument(project,current,client,details)],['task',()=>technicalTaskRequestDocument(project,current,client,details)],['cost',()=>costReturnDocument(project,current)]]){
  try{prepare();reasons[kind]='';}catch(error){reasons[kind]=error.message;}
 }
 return reasons;
}
export function renderFinancePack(parent,project,lifecycle,options={}){
 const availability=options.quoteOnly?null:projectDocumentAvailability(project,lifecycle,options.adminDetails);
 const quoteUnavailable=availability?.quote??clientQuoteUnavailableReason(lifecycle);
 const includeQuote=!quoteUnavailable;
 const section=node(options.quoteOnly||options.expanded?'section':'details',null,options.library?'document-catalogue':'care-details');
 section.append(node(options.library?'h2':options.quoteOnly||options.expanded?'h3':'summary',options.library?'Project documents and packs':options.quoteOnly?'Reviewed client quote':'Documents and Finance handoff'));
 parent.append(section);
 const libraryActions={};
 if(options.library){
  section.append(node('p','Open a saved document to review or print it. Keep copies of documents sent or returned in Project files.','field-help'));
  const list=node('dl',null,'project-document-list');
  const documents=[
   ['cover','Enquiry / project cover sheet','Project and client details.'],
   ['assessment','Assessment documents',options.adminDetails?.programme==='FW'?'Technician cover note and Freedom Wheels clinic form or another selected report.':'Assessment request and report form for the technical member.'],
   ['task','Work Request','Includes the customer acceptance page.'],
   ['quote','Client quote','Download the reviewed quote or prepare its email.'],
   ['cost','Actual cost return','Print the recorded return and any available cost summary.']
  ];
  for(const [kind,title,description] of documents){
   const row=node('div'),actions=node('dd',null,'document-row-actions');
   row.append(node('dt',title),node('dd',availability[kind]||description,'document-row-description'),actions);
   libraryActions[kind]=actions;
   list.append(row);
  }
  const pack=lifecycle.state?.assessmentPack;
  const savedForm=options.assessmentFiles?.items.find(file=>file.id===pack?.reportFileId);
  if(savedForm){
   const feedback=node('div'),{label}=savedAssessmentReport(pack,savedForm);
   libraryActions.assessment.append(action('Download saved '+label,async()=>{
    try{await downloadProjectFile(project.id,savedForm.id,savedForm.name);feedback.replaceChildren();}
    catch(error){feedback.replaceChildren(notice(error.message,true));}
   }),feedback);
  }
  section.append(list);
 }
 if(!options.library&&quoteUnavailable&&(options.quoteOnly||lifecycle.state?.quotes?.length))section.append(notice(quoteUnavailable));
 const handoff=options.library?node('section',null,'finance-pack-handoff'):section;
 if(options.library){handoff.append(node('h2','Finance handoff pack'));parent.append(handoff);}
 if(!options.quoteOnly)handoff.append(node('p','Download the pack, review its contents and attach it to your email to Finance. Nothing is sent automatically.','field-help'));
 const controls=node('div',null,'form-grid'),d={purpose:(project.status==='closed'||lifecycle.state?.work?.status==='complete'||lifecycle.state?.cancellation||lifecycle.state?.closed)?'completion':'before_work',recipient:'',mailbox:'pm@tadsa.org.au'};if(!options.quoteOnly)handoff.append(controls);
 field(controls,'Finance pack purpose',d,'purpose','text',[['before_work','Before work — approval and payment'],['completion','Completion — costs and reconciliation']]);
 field(controls,'Finance email address',d,'recipient','email');field(controls,'Suggested sending mailbox',d,'mailbox','text',[['pm@tadsa.org.au','Project management — pm@tadsa.org.au'],['fw@tadsa.org.au','Freedom Wheels — fw@tadsa.org.au'],['own','My own mailbox']]);
 const feedback=node('div'),buttons=node('div',null,'actions');handoff.append(feedback,buttons);
 const quoteButtons=libraryActions.quote?node('div',null,'actions'):buttons;
 const quoteFeedback=libraryActions.quote?node('div'):feedback;
 if(libraryActions.quote&&includeQuote)libraryActions.quote.append(quoteButtons,quoteFeedback);
 if(includeQuote){
  const clientControls=node('div',null,'form-grid'),clientDraft={recipient:''},preview=node('div');
  (libraryActions.quote??section).append(clientControls);
  const clientEmail=field(clientControls,'Client quote email address',clientDraft,'recipient','email');
  clientEmail.maxLength=254;
  const guidance=node('div');clientControls.append(guidance);
  let recipientEdited=false,draftVersion=0;
  clientEmail.addEventListener('input',()=>{recipientEdited=true;draftVersion++;preview.replaceChildren();});
  function showQuoteRecipient(client,details){
   const {quoteName,quoteEmail,quoteAddress}=details.websiteReferral?.answers??{};
   const destination=[quoteName,quoteEmail,quoteAddress].filter(Boolean).join(' · ');
   if(!recipientEdited)clientEmail.value=clientDraft.recipient=destination?'':client.person?.email||'';
   guidance.replaceChildren();
   if(!destination)return;
   guidance.append(node('p','Quote recipient on website form: '+destination,'field-help'));
   if(quoteEmail&&validQuoteEmail(quoteEmail))guidance.append(action('Use website quote email',()=>{
    clientEmail.value=quoteEmail;clientEmail.dispatchEvent(new Event('input',{bubbles:true}));
   }));
   else guidance.append(node('p','Use the postal details above or enter a verified email address.','field-help'));
  }
  Promise.all([request('clients/'+project.clientId),options.adminDetails??request('projects/'+project.id+'/admin-details')])
   .then(([client,details])=>showQuoteRecipient(client,details))
   .catch(()=>{guidance.replaceChildren(node('p','Recipient details could not be loaded. Preparing a draft will check them again.','field-help'));});
  const readDraft=async()=>{
   const p=await request('projects/'+project.id);
   return Promise.all([p,request('projects/'+p.id+'/lifecycle'),request('clients/'+p.clientId),request('projects/'+p.id+'/admin-details')]);
  };
  clientControls.append(action('Prepare client quote email draft',async event=>{
   const invoker=event?.currentTarget;
   const version=++draftVersion,isCurrent=()=>version===draftVersion&&clientControls.isConnected;
   preview.replaceChildren();
   try{
    const reviewed=await readDraft();if(!isCurrent())return;
    const [p,current,client,details]=reviewed;
    assertStableDocumentSnapshot(reviewed,reviewed);
    if(assertCurrentClientQuote(current).version!==lifecycle.state?.quotes?.at(-1)?.version)throw Error('The quote revision changed. Reopen the project and review the current quote.');
    showQuoteRecipient(client,details);
    const address=clientDraft.recipient.trim(),draft=clientQuoteDraft(p,current,address);
    showMail(preview,address,draft.subject,draft.body,'Open the downloaded quote, save it as a PDF from the print menu, and attach that PDF before sending. Then record the send in the workflow.',
     async()=>assertStableDocumentSnapshot(reviewed,await readDraft()),isCurrent,'quote',invoker);
   }catch(error){if(isCurrent())preview.replaceChildren(notice(error.message,true));}
  }),preview);
 }
 if(options.library)renderSavedDocumentDownloads(libraryActions.cover,project,{costReturn:false});
 if(!options.quoteOnly&&(!options.library||lifecycle.state?.costReturns?.length||lifecycle.state?.costSummaries?.length))renderSavedDocumentDownloads(libraryActions.cost??section,project,{cover:!options.library,costReturn:Boolean(lifecycle.state?.costReturns?.length),returns:lifecycle.state?.costReturns,summaries:lifecycle.state?.costSummaries,memberCosts:usesTeamCostSummary(lifecycle)});
 if(!options.quoteOnly){
  if(options.openAssessment&&!availability?.assessment)(libraryActions.assessment??section).append(action('Prepare assessment documents and emails',options.openAssessment));
  if(!options.openAssessment&&!availability?.assessment)renderWorkflowRequestDownloads(libraryActions.assessment??section,project,{assessment:true,task:false});
  if(!availability?.task)renderWorkflowRequestDownloads(libraryActions.task??section,project,{assessment:false,task:true});
 }
 if(!options.quoteOnly)buttons.append(action('Download Finance pack',async()=>{try{
  feedback.replaceChildren(notice('Preparing saved project details…'));
  const readSnapshot=()=>readFinanceSnapshot(project.id);
  const snapshot=await readSnapshot(),[p,current,ops,files,plan,business,people]=snapshot;assertStableFinanceSnapshot(snapshot,snapshot);
  const state=current.state,quote=state?.quotes?.at(-1);
  const named=usesTeamCostSummary(current);
  const final=state?.costSummaries?.find(s=>s.version===state.activeCostSummaryVersion);
  if(d.purpose==='completion'&&named&&!final)throw Error('Confirm All returns received before preparing the final Finance pack.');
  const returnTotal=named?final?.totalCents:state?.costReturns?.at(-1)?.totalCents;
  const rows=[workflowNotice(current),record('Project number',p.reference),record('Client',p.clientName),record('Work',p.summary),record('Purpose',d.purpose==='before_work'?'Approval and payment before work':'Final costs and reconciliation'),record('Prepared',new Date().toLocaleString('en-AU')),record('NDIS reference',plan.ndisNumber),record('Issuer',business.issuerName),record('ABN',business.abn),record('Office',business.address),'<h2>Current estimate</h2>',quoteTable(quote),'<h2>Recorded decisions</h2>',decisionSummary(state,people.items),'<h2>Actual cost return and summary</h2><p>Distinguish technical-member expenses and travel/work time from the reviewed service charge. Check the quantities and rates before sending to Finance; no reimbursement or fee is calculated from an assumed rate.</p>',(named?(final?record('Confirmed project cost total',money(final.totalCents)):record('Cost summary','Awaiting all returns')):state?.costReturns?.length?quoteTable(state.costReturns.at(-1),'Actual cost total'):'<p>No actual cost return recorded yet.</p>'),(named?'':record('Cost return notes',state?.costReturns?.at(-1)?.notes)),record('Difference from quote',returnTotal!=null&&quote?money(returnTotal-quote.totalCents):'Not recorded'),'<p>Differences require an explicit decision by the customer and Finance; they are not automatically billed.</p>','<h2>Hours and invoices</h2>',record('Recorded hours',String(ops.actualMinutes/60)),invoiceSummary(ops.invoices,plan.payments),'<h2>Files in this pack</h2>',`<ul>${files.items.map(f=>`<li>${escape(f.name)}</li>`).join('')}</ul>`,'<p>External Finance records remain authoritative for invoicing and payment. Recorded confirmations are operator-entered evidence, not a bank verification. Review this pack before sending.</p>'];
  if(files.items.reduce((n,f)=>n+f.size,0)>50*1024*1024)throw Error('Project files exceed the 50 MB email-pack limit. Download required files individually from Project files instead.');
  const entries=[{name:'Finance-summary.html',data:htmlDocument('Finance handoff — '+p.reference,rows.join(''))},{name:'Project-record.json',data:JSON.stringify({purpose:d.purpose,preparedAt:new Date().toISOString(),project:p,lifecycle:current,operations:ops,ndisReference:plan.ndisNumber,attachments:files.items},null,2)}];
  if(d.purpose==='completion'&&final){
   entries.push({name:'Cost-summary-'+final.version+'.html',data:teamSummaryDocument(p,current,final.version)});
   for(const version of final.returnVersions)entries.push({name:'Cost-return-'+version+'.html',data:costReturnDocument(p,current,version)});
  }else if(d.purpose==='completion'&&state?.costReturns?.length){
   const revision=state.costReturns.at(-1).version;
   entries.push({name:'Cost-return-'+revision+'.html',data:costReturnDocument(p,current,revision)},
    {name:'Cost-summary-'+revision+'.html',data:costSummaryDocument(p,current,revision)});
  }
  for(const file of files.items){const r=await fetch(`/api/projects/${p.id}/attachments/${file.id}/download`);if(!r.ok)throw Error('Unable to include '+file.name+'. Pack was not downloaded.');entries.push({name:'Documents/'+safeName(file.id)+'-'+safeName(file.name),data:new Uint8Array(await r.arrayBuffer())});}
  assertStableFinanceSnapshot(snapshot,await readSnapshot());
  download(storedZip(entries),safeName(p.reference)+'-finance-'+d.purpose+'.zip');feedback.replaceChildren(notice('Pack downloaded with project records and documents. Review it before sharing; attach it manually to your email.'));
 }catch(e){feedback.replaceChildren(notice(e.message,true));}}));
 if(!options.quoteOnly)buttons.append(action('Prepare email draft',()=>{const recipient=d.recipient.trim();if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(recipient)){feedback.replaceChildren(notice('Enter the Finance email address first.',true));return;}const subject=`TADSA ${project.reference} — ${d.purpose==='before_work'?'approval and payment':'final costs and reconciliation'}`;const body=`Please review the Finance pack for project ${project.reference}: ${project.title}.\n\n[Attach the downloaded Finance pack before sending.]\n\nPlease return confirmation and your reference so the project record can be updated.`;const a=node('a');a.href=`mailto:${encodeURIComponent(recipient)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;a.click();feedback.replaceChildren(notice(`If your email app opened, choose ${d.mailbox==='own'?'your own mailbox':d.mailbox} as the sender and attach the downloaded pack. A browser cannot select the From account or attach files automatically.`));}));
 if(includeQuote)quoteButtons.append(action('Download client quote',async()=>{try{const readQuote=async()=>{const p=await request('projects/'+project.id);return Promise.all([p,request('projects/'+p.id+'/lifecycle'),request('business-settings'),request('clients/'+p.clientId)]);};const [snapshot,logo]=await Promise.all([readQuote(),readDocumentLogo()]);const [p,current,business,client]=snapshot;const q=assertCurrentClientQuote(current);if(q.version!==lifecycle.state?.quotes?.at(-1)?.version)throw Error('The quote revision changed. Reopen the project and review the current quote.');const html=clientQuoteDocument(p,current,client,business,undefined,undefined,logo);const after=await readQuote();if(p.version!==current.version||JSON.stringify(snapshot)!==JSON.stringify(after))throw Error('Project changed while preparing the quote. Please download it again.');download(new Blob([html],{type:'text/html'}),safeName(project.reference)+'-quote-'+q.version+'.html');quoteFeedback.replaceChildren(notice('Quote downloaded. Open it to review or print to PDF before sharing.'));}catch(e){quoteFeedback.replaceChildren(notice(e.message,true));}}));
}
