import {AUSTRALIAN_STATES} from './client-address.js';
import {validParticipantNumber} from './profile-details-model.js';
import {reviewDay} from './project-details-model.js';
import {referralContactNumber} from './website-referral-matches.js';

export const intakeChannelLabels={website:'Website form email',phone:'Phone call',other:'Other enquiry'};

// Earlier projects may have no recorded channel. A saved website referral identifies its source.
export function intakeMetadata(record,{creating=false}={}){
  const metadata={};
  if(creating&&Object.hasOwn(record,'programme')){
    if(!['TAD','FW'].includes(record.programme))throw Object.assign(Error('Choose TAD or Freedom Wheels for this enquiry.'),{status:422});
    metadata.programme=record.programme;
  }
  if(Object.hasOwn(record,'intakeChannel')){
    const channel=record.intakeChannel;
    if(typeof channel!=='string'||!Object.hasOwn(intakeChannelLabels,channel)||(channel==='website')!==Boolean(record.websiteReferral)){
      throw Object.assign(Error('Choose the intake channel that matches this enquiry.'),{status:422});
    }
    metadata.intakeChannel=channel;
  }
  if(record.websiteReferral)metadata.websiteReferral=record.websiteReferral;
  return metadata;
}

const months=['january','february','march','april','may','june','july','august','september','october','november','december'];
export function referralBirthDate(value){
  if(typeof value!=='string')return '';
  let day=value.trim();
  const numeric=/^(\d{1,2})([./-])(\d{1,2})\2(\d{4})$/.exec(day);
  const words=/^(\d{1,2})\s+([a-z]+)\.?\s+(\d{4})$/i.exec(day);
  if(numeric)day=[numeric[4],numeric[3].padStart(2,'0'),numeric[1].padStart(2,'0')].join('-');
  if(words){
    const token=words[2].toLowerCase();
    const month=months.findIndex(name=>name===token||name.slice(0,3)===token||name==='september'&&token==='sept');
    if(month===-1)return '';
    day=[words[3],String(month+1).padStart(2,'0'),words[1].padStart(2,'0')].join('-');
  }
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||day.startsWith('0000')||day>reviewDay())return '';
  const parsed=new Date(day+'T00:00:00Z');
  return Number.isFinite(parsed.getTime())&&parsed.toISOString().startsWith(day)?day:'';
}

const stateNames={'australian capital territory':'ACT','new south wales':'NSW','northern territory':'NT',
  queensland:'QLD','south australia':'SA',tasmania:'TAS',victoria:'VIC','western australia':'WA'};
const postalState=new RegExp('(?:^|\\s)('+[...Object.keys(stateNames),...AUSTRALIAN_STATES].join('|')+')$','i');
export function websiteResidence(text='',street2=''){
  const empty={street:'',suburb:'',state:'',postcode:''};
  if(street2&&street2.length<=250&&!/[\r\n]/.test(street2))empty.street2=street2;
  const parts=text.split(/[\n,]+/).map(part=>part.trim()).filter(Boolean);
  if(/^australia$/i.test(parts.at(-1)))parts.pop();
  if(!parts.length||/^(?:n\s*\/?\s*a|none|unknown|not supplied)$/i.test(parts.join(' ')))return empty;
  const freeText=parts.join(', ');
  const unsplit=freeText.length<=250?{...empty,street:freeText}:empty;
  const end=parts.at(-1),postal=/(?:^|\s)(\d{4})$/.exec(end);
  if(!postal)return unsplit;
  parts.pop();
  let locality=end.slice(0,postal.index).trim();
  if(!locality&&parts.length)locality=parts.pop();
  const stateMatch=postalState.exec(locality);
  const state=stateMatch?(stateNames[stateMatch[1].toLowerCase()]||stateMatch[1].toUpperCase()):'';
  if(stateMatch){
    locality=locality.slice(0,stateMatch.index).trim();
    if(!locality&&parts.length)locality=parts.pop();
  }
  // A one-line street and locality can share a postal suffix. Retain their
  // wording together unless the sender provided a street/locality boundary.
  let street=parts.join(', '),suburb=locality;
  if(!street&&/\d/.test(locality)){street=locality;suburb='';}
  if(street.length>250||suburb.length>100)return unsplit;
  return {...empty,street,suburb,state,postcode:postal[1]};
}
export function suppliedNdisNumber(answers){
  const entries=(answers.additional||'').split('\n\n').map(entry=>entry.split('\n'))
    .filter(([label])=>/^NDIS (?:participant )?number$/i.test(label.trim()));
  if(answers.participantNumber)entries.push(['Client NDIS number',answers.participantNumber]);
  if(entries.length!==1||entries[0].length!==2)return '';
  return entries[0][1].trim();
}
export function referralNdisNumber(answers){
  const number=suppliedNdisNumber(answers);
  return validParticipantNumber(number)?number:'';
}

function reportedNotes(rows,max){
  const lines=rows.filter(([,value])=>value).map(([label,value])=>label+': '+value);
  const notes=lines.join('\n');
  if(notes.length<=max)return notes;
  return 'See original website answers for '+lines.map(line=>line.split(':')[0].toLowerCase()).join(', ')+'.';
}
export function referralFundingNotes(answers){
  return reportedNotes([['Quote requested before work (website)',answers.quote],
    ['NDIS funding reported by client',answers.ndis],['Authority or payment contact supplied',answers.authorityName],
    ['Authority or payment address supplied',answers.authorityAddress],
    ['Quote recipient supplied',[answers.quoteName,answers.quoteEmail,answers.quoteAddress].filter(Boolean).join(' · ')],
    ['Invoice recipient supplied',[answers.invoiceName,answers.invoiceEmail,answers.invoiceAddress].filter(Boolean).join(' · ')]],1000);
}
export function referralPreferredContact(answers){
  if(!answers?.contactRole)return '';
  const referrer=normal(answers.contactRole)==='referrer';
  return [answers.contactRole,referrer?answers.referrer:answers.contactName,referrer?answers.referrerPhone:answers.preferredPhone,
    referrer?answers.referrerEmail:answers.preferredEmail,answers.contactOrganisation].filter(Boolean).join(' · ');
}
export function referralAssessmentInstructions(answers={}){
  const informative=value=>value&&!/^(?:n\s*\/?\s*a|none|no|not applicable|nil)[.!]?$/i.test(value.trim())?value:'';
  return reportedNotes([['Access and communication',informative(answers.access)],
    ['Safety issues reported on website',informative(answers.safety)],
    ['Referrer or carer attendance requested on website',informative(answers.attendance)],
    ['Communication or support needs',informative(answers.supportDetails)||informative(answers.support)]],2000);
}
export function reviewableClientDetails(answers){
  const single=(value,max)=>value&&value.length<=max&&!/[\u0000-\u001f\u007f]/.test(value)?value:'';
  const address=websiteResidence(answers.address,answers.addressLine2);
  const mobilePhone=referralContactNumber(answers.mobile);
  const email=answers.clientEmail||answers.contactEmail;
  return {phone:referralContactNumber(answers.phone)||mobilePhone,mobilePhone,
    dateOfBirth:referralBirthDate(answers.birth),residence:address.street?answers.address:'',
    disability:answers.disability?.length<=1000?answers.disability:'',
    email:/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email||'')?single(email,254):'',
    ndisNumber:referralNdisNumber(answers)};
}
export function reviewedContactAdditions(choices,answers,current){
  const supplied=reviewableClientDetails(answers);
  if(!choices||typeof choices!=='object'||Array.isArray(choices)||!Object.keys(choices).length)invalid('Choose the missing client details to add.');
  for(const [key,value] of Object.entries(choices)){
    if(!Object.hasOwn(supplied,key)||!value||value!==supplied[key])invalid('Choose a valid detail supplied on the reviewed client form.');
    if(current[key])throw Object.assign(Error('This client’s details changed. Check the client again before adding information.'),{status:409});
  }
  return {...choices};
}
// The office reviews the notification locally. Keep its answers separate from CRM identities and decisions.
const fields = [
  ['need','Request','Please provide a brief description of the problem or enquire.','Please provide a brief description of the problem or enquiry.'],
  ['client','Client name','Client Name'], ['birth','Client date of birth','Client Date of Birth'],
  ['address','Client address','Client Address'], ['phone','Client phone','Client Phone'], ['mobile','Client mobile','Client Mobile'],
  ['addressLine2','Client address line 2'], ['clientEmail','Client email address','Client email'],
  ['participantNumber','Client NDIS number','Client NDIA Number'],
  ['disability','Disability information as supplied','Please tell us a little about your disability'],
  ['contactEmail','Client, carer or parent email','Client, Carer or Parent Email'],
  ['ndis','NDIS funding as reported','Funded by NDIS?'], ['heard','How the client heard about TADSA','How did the client know about TADSA?'],
  ['referrer','Referrer name','Referee Name'], ['referrerPhone','Referrer phone','Referee Phone / Mobile'],
  ['referrerEmail','Referrer email','Referee Email'], ['quote','Quote requested','Is a quote required before we start the project?'],
  ['contactRole','Preferred contact role','Who should we contact regarding this referral?'],
  ['contactName','Preferred contact name'], ['preferredPhone','Preferred contact phone'],
  ['preferredEmail','Preferred contact email'], ['contactOrganisation','Preferred contact organisation'],
  ['quoteName','Quote recipient name'], ['quoteEmail','Quote recipient email'], ['quoteAddress','Quote recipient address'],
  ['invoiceName','Invoice recipient name'], ['invoiceEmail','Invoice recipient email'], ['invoiceAddress','Invoice recipient address'],
  ['authorityName','Name supplied under authority and payment','Name'], ['authorityAddress','Address supplied under authority and payment','Address'],
  ['access','Access and communication instructions','Is there anything our volunteers should know about contacting you or visiting your home?'],
  ['safety','Safety issues as reported','Are there any significant Safety Issues?','Are there any safety considerations at your home or property that our volunteers should be aware of?'],
  ['attendance','Referrer or carer attendance','Does your referee/carer need to be in attendance for the assessment?','Does your referrer need to be in attendance for the assessment?'],
  ['support','Communication or support requested','Are there any other circumstances that would help volunteers prepare for a visit?'],
  ['supportDetails','Communication or support details'],
  ['additional','Other answers from the website form']
];
const normal = value => value.normalize('NFKC').toLowerCase()
  .replace(/\s*\(e\.g\.[\s\S]*$/,'').replace(/\s*(?:\(drop down\)\s*)?yes\s*\/\s*no\s*$/,'')
  .replace(/(?:\(\s*(?:required|optional|if applicable)\s*\)|\s+required)\s*[*:]*$/,'').replace(/['’]s\b/g,'')
  .replace(/\be[- ]mail\b/g,'email').replace(/&/g,' and ').replace(/[^a-z0-9]+/g,' ').trim();
// Only use labels that identify the subject of the answer. A contact or payer
// name elsewhere in the form is never a substitute for the client's name.
const aliases = {
  need:['Request description','Enquiry description','Project description','Description of the problem or enquiry','What does the client need?','How can we help?'],
  client:['Client full name','Full name of client','Name of client','Name of the client','Client first and last name'],
  birth:['Client DOB','Date of birth of client'], address:['Client residential address','Residential address of client'],
  phone:['Client phone number','Client telephone','Client telephone number'],mobile:['Client mobile number','Client mobile phone'],
  contactEmail:['Client carer or parent email address'],referrer:['Referrer full name','Referrer name','Referee full name'],
  referrerPhone:['Referrer phone number','Referrer phone / mobile','Referee phone number'],referrerEmail:['Referrer email address','Referee email address'],
  ndis:['Is the client funded by NDIS?'],heard:['How did the client hear about TADSA?'],quote:['Is a quote required?']
};
const labels = new Map(fields.filter(([key])=>key!=='additional').flatMap(([key,label,...titles])=>
  [label,...titles,...(aliases[key]??[])].map(title=>[normal(title),key])));
const sections = new Map(Object.entries({
  client:['Client information','Client details'],referrer:['If referred, by whom','Referrer details','Referrer information','Referee details'],
  authority:['Authority to proceed and payment information','Authority and payment details'],
  contact:['Additional contact information'],funding:['Funding'],
  quote:['If yes, to whom should we send the quote?','To whom should we send the quote?'],
  invoice:['To whom should we send our invoice?'],
  visit:['Access & Communication','Safety Considerations','Presence of others during assessment visit'],
  support:['Communication or Support Needs'],
  other:['Other information','Additional contact details','Self','Agency','Plan manager']
}).flatMap(([section,titles])=>titles.map(title=>[normal(title),section])));
const parts={client:{'first name':'clientFirst','last name':'clientLast',day:'day',month:'month',year:'year',
  street:'street','address line 2':'addressLine2',suburb:'suburb',postcode:'postcode',state:'state'},
  contact:{'first name':'contactFirst','last name':'contactLast'}};
const scopedLabels=new Set(['name','full name','address','date of birth','dob','email','phone mobile','preferred phone number',
  'organisation business','address if no email available','address if no email','if yes please describe',...Object.keys(parts.client)]);
function fieldKey(name,section,v2){
  if(name==='name'||name==='full name')return {client:'client',referrer:'referrer',authority:'authorityName',contact:'contactName',quote:'quoteName',invoice:'invoiceName'}[section];
  if(['address','address if no email available','address if no email'].includes(name))return {client:'address',authority:'authorityAddress',quote:'quoteAddress',invoice:'invoiceAddress'}[section];
  if(name==='email')return {client:v2?'clientEmail':undefined,contact:'preferredEmail',quote:'quoteEmail',invoice:'invoiceEmail'}[section];
  if(section==='contact'&&name==='phone mobile')return 'preferredPhone';
  if(section==='contact'&&name==='organisation business')return 'contactOrganisation';
  if(section==='client'&&name==='preferred phone number')return 'phone';
  if(section==='support'&&name==='if yes please describe')return 'supportDetails';
  if(scopedLabels.has(name)&&parts[section]?.[name])return parts[section][name];
  if(section==='client'&&['date of birth','dob'].includes(name))return 'birth';
  return labels.get(name);
}
// Gravity Forms conditionally includes these questions. Retain them as supplied
// without treating them as part of a preceding identity, funding or safety answer.
const extraLabels = new Set([
  'If photos or diagrams are available, please attach them here','Is this request in the current NDIS plan',
  'NDIS Number','NDIS participant number','Plan Start Date','Plan End Date','NDIS funding managed by','Authority to proceed and payment information - to be sent by',
  'Email','NDIS Plan - Start Date','NDIS Plan - End Date','Support Budget','Item Number','NDIS Support Category','NDIS Support Item',
  'Details','Business Name','Additonal Contact','Additional Contact','Contact Name','Contact Phone','Contact Mobile','Contact Email',
  'Relation to Client','Referee Organisation','Invoicing Details','Comments'
].map(normal));
const fundingChoices = new Set(['self','agency','plan manager']);
export function referralLabelKind(label){
  const name=normal(label);
  if(sections.has(name))return 'section';
  return labels.has(name)||extraLabels.has(name)||scopedLabels.has(name)?'field':'';
}
export function isReferralChoice(label,value){
  const question=normal(label),answer=normal(value);
  return question==='ndis funding managed by'&&fundingChoices.has(answer)||
    question==='authority to proceed and payment information to be sent by'&&answer==='email';
}
const singleLineFields = new Set(['client','phone','mobile','birth','contactEmail','referrer','referrerPhone','referrerEmail','ndis','quote','safety','attendance']);
export function referralIdentityField(label){
  const question=normal(label),key=labels.get(question);
  return ['name','full name','date of birth','dob'].includes(question)||
    singleLineFields.has(key)&&!['quote','ndis','safety','attendance'].includes(key);
}
const invalid = message => { throw Object.assign(new Error(message),{status:422}); };
const clean = value => value.replace(/\u00a0/g,' ').replace(/\r/g,'').split('\n').map(line=>line.trim()).filter(line=>line && !/^map it$/i.test(line)).join('\n');
const record = value => value && typeof value === 'object' && !Array.isArray(value);

export function validateWebsiteReferral(value) {
  if(!record(value)||Object.keys(value).length!==2||!record(value.answers)||typeof value.receivedOn!=='string')invalid('Check the website referral and its received date.');
  const day=value.receivedOn;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||day<'1900-01-01'||day>reviewDay()||!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day)invalid('Enter the date the office received the website enquiry, up to today.');
  return {receivedOn:day,answers:validateAnswers(value.answers)};
}

function validateAnswers(input){
  const answers={};
  for(const [key] of fields){
    if(!Object.hasOwn(input,key))continue;
    const text=input[key];
    if(typeof text!=='string'||!text.trim()||text.length>6000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text))invalid('A website answer is empty, too long or contains unsupported characters.');
    answers[key]=text.trim();
  }
  if(!answers.need||!answers.client||Object.keys(answers).length!==Object.keys(input).length)invalid('Use one completed Technical Assistance Project Enquiry notification with a request and client name.');
  if(JSON.stringify(answers).length>35000)invalid('This referral exceeds the intake limit. Enter it manually and retain the original in Project files.');
  return answers;
}

export function referralRows(answers) {
  return fields.filter(([key])=>answers[key]).map(([key,label])=>[label,answers[key]]);
}

export function readReferralRows(rows) {
  const answers={},additional=[],candidates=[];let section='';
  const v2=rows.some(([label])=>['preferred phone number','client ndia number','additional contact information',
    'who should we contact regarding this referral','to whom should we send our invoice'].includes(normal(label)));
  for(const [label,value] of rows){
    const name=normal(label);
    const text=clean(value);
    if(!text){
      if(!referralLabelKind(label)||sections.has(name))section=sections.get(name)??'';
      continue;
    }
    const key=fieldKey(name,section,v2);
    if(!key){
      if(label.trim()){
        additional.push(label.trim()+'\n'+text);
        if(!extraLabels.has(name))candidates.push({id:String(candidates.length),label:label.trim(),value:text});
      }
      continue;
    }
    if(Object.hasOwn(answers,key))invalid('This contains repeated form fields. Select one notification at a time.');
    answers[key]=text;
  }
  // Some form notifications print individual inputs, others print the complete value.
  // Mixing both could represent two submissions; never silently select one.
  function combine(key,components,join){
    if(!components.some(part=>Object.hasOwn(answers,part)))return;
    if(Object.hasOwn(answers,key))invalid('This contains repeated form fields. Select one notification at a time.');
    answers[key]=join(components.map(part=>answers[part]||''));
    for(const part of components)delete answers[part];
  }
  combine('client',['clientFirst','clientLast'],values=>values.filter(Boolean).join(' '));
  combine('contactName',['contactFirst','contactLast'],values=>values.filter(Boolean).join(' '));
  combine('birth',['day','month','year'],([day,month,year])=>/^\d+$/.test(month)?[day,month,year].join('/'):[day,month,year].join(' '));
  combine('address',['street','suburb','state','postcode'],([street,suburb,state,postcode])=>[street,[suburb,state,postcode].filter(Boolean).join(' ')].filter(Boolean).join('\n'));
  if(normal(answers.contactRole||'')==='referrer'){
    for(const [source,target] of [['contactName','referrer'],['preferredPhone','referrerPhone'],['preferredEmail','referrerEmail']]){
      if(!answers[source])continue;
      if(answers[target]&&answers[target]!==answers[source])invalid('The form names different referrers. Check the source before creating the enquiry.');
      answers[target]=answers[source];delete answers[source];
    }
  }
  if(additional.length)answers.additional=additional.join('\n\n');
  const missing=['client','need'].filter(key=>!answers[key]);
  if(missing.length&&candidates.length>=missing.length){
    throw Object.assign(new Error('Choose the website answers for the unrecognised questions.'),{status:422,referralMapping:{answers,candidates,missing}});
  }
  return validateAnswers(answers);
}

export function resolveReferralMapping(mapping,choices){
  const answers={...mapping.answers};
  const selected=new Set();
  for(const key of mapping.missing){
    const candidate=mapping.candidates.find(item=>item.id===choices[key]);
    if(!candidate||selected.has(candidate.id))invalid('Choose a separate answer for each missing question.');
    answers[key]=candidate.value;selected.add(candidate.id);
  }
  // The source label and answer remain visible in the other website answers.
  return validateAnswers(answers);
}

export function readReferralText(source) {
  if(typeof source!=='string'||source.length>1000000)invalid('Choose a single notification under 1 MB.');
  const lines=source.replace(/\r\n?/g,'\n').split('\n').map(line=>line.trim()).filter(Boolean);
  const colonPair=line=>line.match(/^([^:\t]{1,180}):\s+(.+)$/);
  const labelledLines=lines.filter(line=>{const pair=colonPair(line);return pair&&labels.has(normal(pair[1]));}).length>=2;
  function splitPair(line){
    const tab=line.indexOf('\t');
    if(tab>0)return [line.slice(0,tab),line.slice(tab+1).trim()];
    const pair=colonPair(line);
    if(pair&&(labelledLines||labels.has(normal(pair[1]))))return [pair[1],pair[2]];
    return null;
  }
  const recognised=line=>{
    const pair=splitPair(line),name=normal(pair?pair[0]:line);
    return labels.has(name)||sections.has(name)||extraLabels.has(name)||scopedLabels.has(name);
  };
  let first=lines.findIndex(recognised);
  if(first<0)invalid('The website enquiry fields were not found. Copy the form portion or choose its saved HTML email.');
  // A renamed question may precede the first recognised row in a copied table.
  while(first>0&&lines[first-1].includes('\t'))first--;
  const rows=[];let current,finished=false;
  for(const line of lines.slice(first)){
    if(/^This is an automated message sent from\b/i.test(line)){finished=true;continue;}
    if(finished){
      if(labels.get(normal(splitPair(line)?.[0]??line))==='need')invalid('Choose one website notification at a time.');
      continue;
    }
    const pair=splitPair(line);
    if(pair){current=pair;rows.push(current);continue;}
    const name=normal(line);
    const previous=current&&normal(current[0]);
    if(current&&!current[1]&&isReferralChoice(current[0],line)){
      current[1]=line;continue;
    }
    if(recognised(line)){
      current=[line,''];rows.push(current);
    }else if(current){
      if(current[1]&&singleLineFields.has(labels.get(previous)))invalid('The pasted text has unclear field boundaries. Choose the saved HTML email to keep the answers separate.');
      current[1]+=(current[1]?'\n':'')+line;
    }
  }
  return readReferralRows(rows);
}

export function readReferralHtml(source) {
  if(typeof source!=='string'||source.length>1000000)invalid('Choose a single HTML notification under 1 MB.');
  // The detached template is inert. Only copy text, never its elements or links, into the application.
  const template=document.createElement('template');template.innerHTML=source;
  const content=template.content;
  for(const element of content.querySelectorAll('script,style,iframe,object,embed,svg,img,template,noscript'))element.remove();
  for(const link of content.querySelectorAll('a'))if(normal(link.textContent)==='map it')link.remove();
  for(const br of content.querySelectorAll('br'))br.replaceWith('\n');
  // Paragraphs are common when the table has passed through an Office client.
  for(const block of content.querySelectorAll('p,div'))block.append('\n');
  const candidates=[];
  for(const table of content.querySelectorAll('table')){
    const rows=htmlRows(table);
    const known=new Set();let section='';
    for(const [label,value] of rows){
      const name=normal(label);
      if(!value.trim()){section=sections.get(name)??'';continue;}
      const key=fieldKey(name,section);
      if(key)known.add(key);
    }
    if(known.has('need')||known.has('client')||known.size>=2)candidates.push(rows);
  }
  if(!candidates.length)invalid('Choose one original website notification containing the enquiry table.');
  if(candidates.length>1)throw Object.assign(new Error('Choose one website notification at a time.'),{status:422,noPlainFallback:true});
  try{return readReferralRows(candidates[0]);}
  catch(error){error.noPlainFallback=true;throw error;}
}

function htmlRows(table){
  const rows=[];let current;
  for(const tr of table.rows){
    const cells=Array.from(tr.cells);
    if(cells.some(cell=>cell.querySelector('table'))){current=null;continue;}
    if(cells.length===1){
      const text=cells[0].textContent.trim();
      if(!text)continue;
      // Gravity Forms uses a spanning cell for a label, followed by an
      // indented value row. Also accept a semantic header/value pair of rows.
      if(current?.header&&cells[0].tagName==='TD'&&cells[0].colSpan===1){current[1]=text;current=null;continue;}
      current=[text,''];current.header=cells[0].tagName==='TH';rows.push(current);
    }else if(cells.length===2){
      const label=cells[0].textContent.trim();
      if(label)rows.push([label,cells[1].textContent]);
      else if(current)current[1]=cells[1].textContent;
      current=null;
    }
  }
  return rows;
}
