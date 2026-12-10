import {wordDocumentFile} from './assessment-word.js';
import {profileContactPhone} from './profile-details-model.js';

// An ordinary contact or referrer may have a different relationship. Only fill a
// role block when exactly one identified person holds that role on this project.
export async function freedomWheelsPeople(project,client,read){
 const linked=project.relationships.filter(r=>r.type==='person');
 const unique=roles=>{
  const people=new Map(linked.filter(r=>roles.includes(r.role)).map(r=>[r.id,r]));
  return people.size===1?[...people.values()][0]:null;
 };
 async function contact(link){
  if(!link)return {};
  const [person,profile]=await Promise.all([read('people/'+link.id),read('people/'+link.id+'/profile-details')]);
  const details=profile.contact;
  const organisation=details.organisationId?await read('organisations/'+details.organisationId):null;
  return {name:person.name,phone:profileContactPhone(person.phone,details).number,email:person.email,
   address:[details.addressLine1,details.addressLine2,details.suburb,details.state,details.postcode].filter(Boolean).join(', '),organisation:organisation?.name};
 }
 const [profile,carer,health]=await Promise.all([read('people/'+client.personId+'/profile-details'),
  contact(unique(['Carer'])),contact(unique(['OT','Occupational therapist','Allied-health contact']))]);
 return {dateOfBirth:profile.contact.dateOfBirth,disability:profile.contact.disability,carer,health};
}

const xml=value=>String(value??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const join=(...values)=>values.filter(Boolean).join('   ·   ');
const blank='_________________';
const width=9600;

function text(value,size=21,bold=false,colour='1C3547'){
 const lines=String(value??'').split(/\r\n|\r|\n/);
 return '<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>'+(bold?'<w:b/>':'')+'<w:color w:val="'+colour+'"/><w:sz w:val="'+size+'"/></w:rPr>'+
  lines.map((line,i)=>(i?'<w:br/>':'')+'<w:t xml:space="preserve">'+xml(line)+'</w:t>').join('')+'</w:r>';
}
function paragraph(runs,properties='',before=0){
 return '<w:p><w:pPr>'+properties+'<w:spacing w:before="'+before+'" w:after="25"/></w:pPr>'+runs+'</w:p>';
}
function heading(label){
 return paragraph(text(label,23,true,'22566C'),'<w:keepNext/>',90);
}
function table(rows,widths=[2860,width-2860]){
 const borders=['top','left','bottom','right','insideH','insideV'].map(edge=>'<w:'+edge+' w:val="single" w:sz="4" w:color="AEBEC5"/>').join('');
 const cols=widths.map(w=>'<w:gridCol w:w="'+w+'"/>').join('');
 const body=rows.map(cells=>'<w:tr><w:trPr><w:cantSplit/></w:trPr>'+cells.map((value,i)=>'<w:tc><w:tcPr><w:tcW w:w="'+widths[i]+'" w:type="dxa"/>'+(i===0?'<w:shd w:fill="EEF3F4"/>':'')+'</w:tcPr>'+paragraph(text(value||' ',20,i===0))+'</w:tc>').join('')+'</w:tr>').join('');
 return '<w:tbl><w:tblPr><w:tblW w:w="'+width+'" w:type="dxa"/><w:tblBorders>'+borders+'</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:left w:w="95" w:type="dxa"/><w:right w:w="95" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>'+cols+'</w:tblGrid>'+body+'</w:tbl>';
}
function contactTable(person,carer=false){
 return table([[carer?'Name / relationship':'Name / organisation',carer?join(person.name||blank,'Relationship: '+blank):join(person.name,person.organisation)],
  ['Address / suburb / postcode',person.address],['Phone / email',join(person.phone,person.email)]]);
}
function dateLabel(value){
 return value?value.split('-').reverse().join('/'):'';
}

export function freedomWheelsAssessmentFile(name,project,client,specs,people){
 const clientName=client.person?.name||project.clientName||'';
 const projectLabel='Project '+project.reference+'   ·   '+clientName;
 const page1=[
  paragraph(text('Freedom Wheels assessment form',34,true)),paragraph(text('Technology for Ageing & Disability SA   ·   '+projectLabel,20)),
  heading('Client and clinic'),table([['Clinic date',''],['Client name',clientName],['Date of birth / age at clinic',join(dateLabel(people.dateOfBirth)||blank,'Age: '+blank)],
   ['Disability',people.disability],['NDIS participant number',client.ndis?.number]]),
  heading('Carer'),contactTable(people.carer,true),heading('Allied health practitioner'),contactTable(people.health),
  heading('Send the quote to'),contactTable({}),
  heading('Funding'),table([['Who is expected to pay?','[ ] NDIS agency managed     [ ] Self-managed or client/carer\n[ ] Plan manager or other third party'],
   ['Plan dates','Start: '+blank+'     Finish: '+blank],['Plan manager / business',''],['Bike/trike included in plan?','[ ] Yes     [ ] No']])
 ];
 const recorded=[['Bike / trike',specs.cycleType],['Make / size',join(specs.bikeMake,specs.bikeSize)],['Pedal clips',specs.pedalClips],['Linked pedals',specs.linkedPedals],
  ['Rear steering',specs.rearSteering],['Handlebar',specs.handlebars],['Back support',specs.backSupport],['Seat',specs.seat],['Fitting notes',specs.notes]].filter(([,value])=>value);
 if(recorded.length)page1.push(heading('Fitting details already recorded for this project'),table(recorded));
 const choices=(...items)=>items.map(item=>'[ ] '+item).join('     ');
 const page2=[
  paragraph(text('Bike and trike fitting options',32,true),'<w:pageBreakBefore/>'),paragraph(text(projectLabel,20)),
  paragraph(text('Mark the applicable options in Word or on paper after the fitting.',20)),
  table([['Inside leg measurement (cm)',specs.insideLegCm],['Preferred bike colour',specs.colour]]),
  heading('Bike'),table([['Rear wheel / size','16 inch','20 inch','24 inch'],['Back pedal coaster','[ ]','[ ]','[ ]'],['Fixed','[ ]','[ ]','[ ]'],['Free wheel','[ ]','[ ]','[ ]']],[3600,2000,2000,2000]),
  paragraph(text('If the requested colour is unavailable, confirm an alternative with the client.',18)),
  heading('Trike'),table([['Model',choices('Edge','Gomier (or equivalent)','Other: __________')],['Size (inches)',choices('12','16','20','24','26')],
   ['Colour',choices('Red','Blue','Purple')+'   (Gomier: red or blue)'],['Drive',choices('Free wheel crank with lock pin (Edge only)')]]),
  heading('Fitting and accessories'),table([
   ['Seat',choices('5 in','8 in','10 in','12 in')+'\nPommel: '+choices('Medium','Large')+'     [ ] Seat belt'],
   ['Handlebar',choices('Standard (BMX)','Adjustable','Solid mount','Custom')],
   ['Pedal / foot supports',choices('Toe clips','Velcro heel straps','Toe leveller','Heel plate')+'\nFoot cups: '+choices('Small','Large')],
   ['Body support',choices('Shoulder harness','Back rest & belt','Back rest insert pad')+'\n'+choices('Chest/stomach pad','Backrest pole pad')+'\nPole height (top of seat to underarm): __________ cm'],
   ['Carer assist',choices('Front pull handle','Rear push handle','Rear steer','Carer handbrake')],
   ['Tyres',choices('Thorn resistant tubes','Slime sealant','Solid tubes')],
   ['Comments / other','\n\n'],['Assessment conducted by','TADSA volunteer: '+blank+'     Allied health: '+blank]
  ]),paragraph(text('Accessory reference: https://www.bodycyclesaustralia.com.au/accessories/',17))
 ];
 const report=[
  paragraph(text('Assessment findings and estimates',32,true),'<w:pageBreakBefore/>'),paragraph(text(projectLabel,20)),
  paragraph(text('Complete this section for the project manager and return it with the fitting worksheet.',21)),
  heading('Work requested'),paragraph(text(project.summary)),
  heading('Findings'),table([['Client requirements and observations','\n\n'],['Feasibility, engineering and safety considerations','\n\n'],
   ['Recommended work / next steps','\n\n']]),
  heading('Estimated costs and time'),table([['Parts and materials','List items: \n\nEstimated cost ($): '],
   ['Work time','Hours: '],['Return travel time','Hours: '],['Return travel distance','Kilometres: '],['Consumables and other costs','Description / estimated cost ($): \n']])
 ];
 return wordDocumentFile(name,[...page1,...page2,...report].join(''));
}
