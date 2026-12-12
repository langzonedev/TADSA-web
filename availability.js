import {node, action, link, notice, request, field} from './project-care.js';
import {registerDraftSource, trackDraftForm, refreshDraftReview} from './draft-review.js';
import {availabilityRangeError, maxAvailabilityChanges} from './availability-batch.js';

const statuses = {
  available: ['✓', 'Available'],
  limited: ['◐', 'Limited availability'],
  unavailable: ['×', 'Unavailable'],
  unknown: ['?', 'Not recorded']
};
const shortDate = new Intl.DateTimeFormat('en-AU', {day:'numeric', month:'short', year:'numeric'});
const dateOf = day => new Date(day + 'T12:00:00');
const format = day => shortDate.format(dateOf(day));
const localDay = date => [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-');
function move(day, offset) {
  const date = dateOf(day);
  date.setDate(date.getDate()+offset);
  return localDay(date);
}
const state = {technician:'all', scale:'week', date:localDay(new Date())};
const batch = {changes:[], pending:null, conflict:false};
let selection = null, section = 'calendar', resetOnEntry = false;
export const availabilityHasDrafts = () => batch.changes.length > 0;
registerDraftSource('availability', () => availabilityHasDrafts() ? [{key:'calendar', pending:Boolean(batch.pending)}] : []);
window.addEventListener('hashchange', event => {
  if (new URL(event.oldURL).hash.startsWith('#availability') && !location.hash.startsWith('#availability')) resetOnEntry = true;
});
function period() {
  const d = dateOf(state.date), year = d.getFullYear();
  if (state.scale === 'week') {
    const first = move(state.date, -((d.getDay()+6)%7));
    return [first, move(first,6)];
  }
  if (state.scale === 'month') return [localDay(new Date(year,d.getMonth(),1)),localDay(new Date(year,d.getMonth()+1,0))];
  return [state.date, year+'-12-31'];
}
const covers = (entry, day) => entry.startDate <= day && entry.endDate >= day;
const dateLabel = entry => entry.startDate === entry.endDate ? format(entry.startDate) : format(entry.startDate)+' – '+format(entry.endDate);

// Read the selection as it will look after the ordered batch, including gaps and mixed notes.
function rangeValue(calendar, changes, start, end) {
  const entries = [...calendar.entries, ...changes.filter(change => change.personId === calendar.personId)];
  const boundaries = new Set([start]);
  for (const entry of entries) {
    if (entry.startDate > start && entry.startDate <= end) boundaries.add(entry.startDate);
    if (entry.endDate >= start && entry.endDate < end) boundaries.add(move(entry.endDate,1));
  }
  const types = new Set(), notes = new Set();
  for (const day of boundaries) {
    const entry = entries.findLast(candidate => covers(candidate,day));
    types.add(entry?.status || 'unknown');
    notes.add(entry?.note || '');
  }
  return {status:types.size === 1 ? [...types][0] : '', note:notes.size === 1 ? [...notes][0] : '', mixedNotes:notes.size > 1};
}

export async function renderAvailability(view, personId, isCurrent=()=>true, setSaving=()=>{}) {
  if (personId) state.technician = personId;
  else if (resetOnEntry) state.technician = 'all';
  if (resetOnEntry && section !== 'review') selection = null;
  resetOnEntry = false;
  const technicians = await request('technicians');
  if (!isCurrent()) return;
  const people = [...technicians.items].sort((a,b)=>a.name.localeCompare(b.name,'en-AU'));
  const names = new Map(people.map(person => [person.id,person.name]));
  if (state.technician !== 'all' && !names.has(state.technician)) state.technician = 'all';
  const calendars = new Map(), loading = new Map(), rows = new Map();
  let generation = 0, busy = false, latest = null, pickingRange = false, rangeStart = null, anchor = null;
  const locked = () => busy || Boolean(batch.pending);
  view.classList.add('availability-workspace');
  view.append(node('h1','Calendar availability'));

  const controls = node('div',null,'availability-controls');
  view.append(controls);
  const person = field(controls,'Technician',state,'technician','text',[['all','All technicians'],...people.map(t=>[t.id,t.name])]);
  const all = action('Show all technicians',()=>{ person.value='all'; person.dispatchEvent(new Event('change')); });
  controls.append(all);
  const scale = field(controls,'View',state,'scale','text',[['week','Week'],['month','Month'],['year','Year']]);
  const date = field(controls,'Date',state,'date','date');
  date.min='1900-01-01'; date.max='9998-12-31';
  let lastValidDate=state.date, shownTechnician=state.technician, shownScale=state.scale;
  const periodControls = node('div',null,'actions availability-period-controls');
  function changePeriod(offset) {
    const current = dateOf(lastValidDate);
    let day = localDay(new Date());
    if (offset && state.scale === 'week') day = move(lastValidDate,offset*7);
    if (offset && state.scale === 'month') day = localDay(new Date(current.getFullYear(),current.getMonth()+offset,1));
    if (offset && state.scale === 'year') day = localDay(new Date(current.getFullYear()+offset,0,1));
    if (day < date.min || day > date.max) return;
    date.value = state.date = day;
    navigateCalendar();
  }
  periodControls.append(action('← Previous',()=>changePeriod(-1)), action('Today',()=>changePeriod(0)), action('Next →',()=>changePeriod(1)));
  controls.append(periodControls);
  const rangeButton = action('Select date range',()=>{
    if (locked()) return;
    pickingRange=!pickingRange;
    rangeStart=null;
    syncEditor();
    paintSelection();
  });
  controls.append(rangeButton);

  const edit = node('form',null,'availability-editor');
  edit.onsubmit = e => e.preventDefault();
  const selectionHelp = node('p',null,'availability-selection-help');
  selectionHelp.setAttribute('role','status');
  const statusBar = node('div',null,'availability-status-controls');
  statusBar.setAttribute('role','group'); statusBar.setAttribute('aria-label','Set availability for selected dates');
  const statusButtons = new Map();
  for (const [key,[symbol,label]] of Object.entries(statuses)) {
    const button = action(symbol+' '+label,()=>{
      if (!selection || locked()) return;
      stage(key,key==='unknown' ? '' : note.value);
    });
    button.className='availability-status '+key;
    button.dataset.actionStyle='navigation';
    button.setAttribute('aria-label','Set '+label.toLowerCase());
    statusButtons.set(key,button);
    statusBar.append(button);
  }
  const fields = node('div',null,'availability-detail-fields'), values={};
  const start = field(fields,'Start date',values,'startDate','date');
  const end = field(fields,'End date',values,'endDate','date');
  const note = field(fields,'Availability note',values,'note');
  note.maxLength=500;
  note.placeholder='Optional';
  start.min=end.min=date.min; start.max=end.max=date.max;
  start.required=end.required=true;
  edit.append(selectionHelp,statusBar,fields);
  view.append(edit);
  trackDraftForm(edit,'availability','calendar',{route:'availability',label:'Availability changes',showState:false,restore:()=>{ section='review'; }});

  const toolbar=node('div',null,'availability-batch-bar'), tabs=node('div',null,'availability-sections');
  tabs.setAttribute('role','tablist'); tabs.setAttribute('aria-label','Availability sections');
  const calendarTab = action('Calendar',()=>switchSection('calendar'));
  const datesTab = action('Dates & note',()=>switchSection('dates'));
  const reviewTab = action('Review changes',()=>switchSection('review'));
  const board = node('section',null,'availability-timeline');
  const datesPanel = node('section',null,'availability-dates-panel');
  const review = node('section',null,'availability-review');
  const narrowScreen=matchMedia('(max-width:700px)');
  const sections=[['calendar',calendarTab,board],['dates',datesTab,datesPanel],['review',reviewTab,review]];
  for (const [key,tab,panel] of sections) {
    tab.id='availability-tab-'+key; panel.id='availability-'+key;
    tab.setAttribute('role','tab'); tab.setAttribute('aria-controls',panel.id); tab.dataset.actionStyle='navigation';
    panel.setAttribute('role','tabpanel'); panel.setAttribute('aria-labelledby',tab.id);
    tab.onkeydown=e=>{
      if (!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return;
      e.preventDefault();
      const choices=sections.map(([,button])=>button).filter(button=>!button.hidden);
      const next=e.key==='Home'?choices[0]:e.key==='End'?choices.at(-1):choices[(choices.indexOf(tab)+(e.key==='ArrowLeft'?-1:1)+choices.length)%choices.length];
      next.click(); next.focus({preventScroll:true});
    };
    tabs.append(tab);
  }
  const commit = action('Save changes',saveChanges);
  commit.className='primary'; commit.dataset.actionStyle='primary';
  const feedback=node('p',null,'availability-batch-status');
  feedback.setAttribute('role','status'); feedback.setAttribute('aria-live','polite');
  toolbar.append(tabs,feedback,commit);
  view.append(toolbar,board,datesPanel,review);
  const guide = node('p','Use a day, drag across dates, or use Select date range for two endpoints. Check general allocation before assigning work.','field-help availability-guide');
  view.append(guide);

  function paintRow(personId, updateSaved=false) {
    const cells=rows.get(personId);
    if (!cells) return;
    const calendar=calendars.get(personId), changes=batch.changes.filter(c=>c.personId===personId), personName=names.get(personId);
    let savedIndex=0;
    for (const cell of cells) {
      const day=cell.dataset.day;
      if (updateSaved) {
        while (savedIndex<calendar.entries.length && calendar.entries[savedIndex].endDate<day) savedIndex++;
        const candidate=calendar.entries[savedIndex], saved=candidate && covers(candidate,day) ? candidate : null;
        cell.dataset.savedStatus=saved?.status||'unknown';
        cell.dataset.savedNote=saved?.note||'';
      }
      const staged=changes.findLast(c=>covers(c,day));
      const status=staged?.status||cell.dataset.savedStatus, text=staged?.note??cell.dataset.savedNote;
      const selected=pickingRange && rangeStart ? (personId===rangeStart.personId && day===rangeStart.day) :
        selection && personId===selection.personId && day>=selection.startDate && day<=selection.endDate;
      const cls='availability-cell '+status+(staged?' availability-draft':'')+(selected?' range-selected':'');
      if (cell.className!==cls) cell.className=cls;
      const [symbol,label]=statuses[status];
      if (cell.textContent!==symbol) cell.textContent=symbol;
      const descriptor=personName+', '+cell.dataset.dateLabel+': '+label+(staged?' (unsaved)':'')+(text?' · '+text:'');
      if (cell.title!==descriptor) {cell.title=descriptor;cell.setAttribute('aria-label',descriptor+'. Edit availability');}
      cell.setAttribute('aria-pressed',String(Boolean(selected)));
    }
  }
  function paintSelection() { for(const id of rows.keys()) paintRow(id); }

  function selectDates(personId,startDate,endDate,existing=null) {
    const old=selection?.personId, calendar=calendars.get(personId);
    if (!calendar || locked()) return;
    const exact=batch.changes.findLastIndex(c=>c.personId===personId && c.startDate===startDate && c.endDate===endDate);
    const laterOverlap=exact>=0 && batch.changes.slice(exact+1).some(c=>c.personId===personId && c.startDate<=endDate && c.endDate>=startDate);
    const change=existing || (exact>=0 && !laterOverlap ? batch.changes[exact] : null);
    selection={personId,startDate,endDate,change, ...rangeValue(calendar,batch.changes,startDate,endDate)};
    if (existing) Object.assign(selection,{status:existing.status,note:existing.note,mixedNotes:false});
    start.value=startDate;end.value=endDate;note.value=selection.note;
    end.setCustomValidity('');
    if (old && old!==personId) paintRow(old);
    paintRow(personId);
    syncEditor();
  }
  function switchSection(next) {
    section=next==='dates' && !narrowScreen.matches?'calendar':next;
    guide.hidden=section!=='calendar';
    for(const [key,tab,panel] of sections){
      const selected=section===key;
      panel.hidden=!selected;tab.setAttribute('aria-selected',String(selected));tab.tabIndex=selected?0:-1;
    }
    if (section==='review') showReview();
  }
  function responsiveEditor() {
    datesTab.hidden=!narrowScreen.matches;
    (narrowScreen.matches?datesPanel:edit).append(fields);
    switchSection(section);
  }
  function syncEditor() {
    const current=Boolean(selection), readonly=locked();
    rangeButton.textContent=pickingRange?'Cancel range selection':'Select date range';
    rangeButton.setAttribute('aria-pressed',String(pickingRange));rangeButton.disabled=readonly;
    start.disabled=end.disabled=!current||readonly;
    note.disabled=!current||readonly||!selection.status||selection.status==='unknown';
    note.placeholder=selection?.mixedNotes?'Different notes in this range':'Optional';
    if (!current) start.value=end.value=note.value='';
    for (const [key,button] of statusButtons) {
      button.disabled=!current||readonly;
      button.setAttribute('aria-pressed',String(current && selection.status===key));
    }
    if (pickingRange) selectionHelp.textContent=rangeStart?'Select the last day in the same technician’s row.':'Select the first day of the range.';
    else selectionHelp.textContent=current ? names.get(selection.personId)+' · '+dateLabel(selection) : 'Select a technician’s day or date range.';
  }
  let message='';
  function summary(value='') {
    message=value;
    const n=batch.changes.length;
    const count=n+' unsaved '+(n===1?'change':'changes');
    feedback.textContent=message ? (n ? count+' · ' : '')+message : n ? count : 'No unsaved changes';
    commit.textContent=busy?'Saving…':batch.pending?'Retry save':'Save changes';
    commit.setAttribute('aria-disabled',String(busy||!n||batch.conflict));
    edit.setAttribute('aria-busy',String(busy));
    refreshDraftReview();
    if(section==='review') showReview();
  }
  function stage(status,text) {
    if (!selection || locked() || !validDates()) return;
    const {personId}=selection, startDate=start.value, endDate=end.value, calendar=calendars.get(personId);
    const data={personId,calendarVersion:batch.changes.find(c=>c.personId===personId)?.calendarVersion??calendar.version,startDate,endDate,status,note:text.trim()};
    const problem=availabilityRangeError(data);
    if (problem) {summary(problem);return;}
    const index=batch.changes.indexOf(selection.change);
    // A correction keeps its place so a later single-day exception still applies.
    const preceding=index<0?batch.changes:batch.changes.slice(0,index);
    const before=rangeValue(calendar,preceding,startDate,endDate);
    const unchanged=before.status===status && !before.mixedNotes && before.note===data.note;
    if (!unchanged && index<0 && batch.changes.length>=maxAvailabilityChanges) {summary('Save these changes before adding another range.');return;}
    if(index<0) {if(!unchanged)batch.changes.push(data);}
    else batch.changes.splice(index,1,...(unchanged?[]:[data]));
    Object.assign(selection,{startDate,endDate,status,note:data.note,mixedNotes:false,change:unchanged?null:data});
    if (status==='unknown') note.value='';
    syncEditor();paintRow(personId);summary();
  }
  function validDates(report=true) {
    end.setCustomValidity(start.value && end.value && end.value<start.value?'The end date must be on or after the start date.':'');
    const valid=start.validity.valid&&end.validity.valid;
    if (!valid && report) {
      if(narrowScreen.matches && datesPanel.hidden)switchSection('dates');
      (!start.validity.valid?start:end).reportValidity();
    }
    return valid;
  }
  function changeDates() {
    if (!selection || locked()) return;
    if (!validDates(false)) {summary('Check the selected start and end dates.');return;}
    if (selection.change) stage(selection.status,note.value);
    else {selectDates(selection.personId,start.value,end.value);summary();}
  }
  start.addEventListener('input',()=>{
    if (selection && start.value && selection.startDate===selection.endDate && end.value===selection.endDate) end.value=start.value;
    validDates(false);
  });
  end.addEventListener('input',()=>validDates(false));
  for(const input of [start,end]) input.addEventListener('change',changeDates);
  note.addEventListener('input',()=>{ if (selection?.status) stage(selection.status,note.value); });

  function showReview() {
    const list=node('ul',null,'availability-change-list');
    const content=[node('h2','Review changes')];
    if(!batch.changes.length) content.push(node('p','No unsaved availability changes.'));
    for(const change of batch.changes) {
      const li=node('li'), details=node('div');
      details.append(node('strong',names.get(change.personId)||change.personId),node('span',dateLabel(change)+' · '+statuses[change.status][1]));
      if(change.note) details.append(node('span',change.note));
      const editChange=action('Edit',async()=>{
        if(locked() || (selection && !validDates()))return;
        if (state.technician!=='all' && state.technician!==change.personId) person.value=state.technician='all';
        const [lo,hi]=period();
        if(change.startDate<lo||change.startDate>hi) date.value=state.date=change.startDate;
        lastValidDate=state.date;shownTechnician=state.technician;
        switchSection(narrowScreen.matches?'dates':'calendar'); await draw();
        if(!isCurrent())return;
        selectDates(change.personId,change.startDate,change.endDate,change);
        start.focus({preventScroll:true});
      });
      const remove=action('Remove',()=>{
        if(locked())return;
        batch.changes=batch.changes.filter(c=>c!==change);
        if(selection?.change===change) selectDates(change.personId,change.startDate,change.endDate);
        if(!batch.changes.length) { batch.conflict=false; latest=null; }
        paintRow(change.personId);summary(); reviewTab.focus({preventScroll:true});
      });
      editChange.disabled=remove.disabled=locked();
      details.className='availability-change-description';li.append(details,editChange,remove);list.append(li);
      if(batch.conflict && latest?.has(change.personId)){
        const entries=latest.get(change.personId).entries.filter(e=>e.startDate<=change.endDate && e.endDate>=change.startDate);
        const saved=node('p','Latest saved: '+(entries.map(e=>dateLabel(e)+' · '+statuses[e.status][1]+(e.note?' · '+e.note:'')).join('; ')||'Not recorded'),'field-help');
        details.append(saved);
      }
    }
    if(batch.changes.length) {
      content.push(list);
      if(batch.conflict){
        const resolve=action(latest?'Keep my changes against these calendars':'Load latest calendars',async()=>{
          if(!latest){await loadLatest();return;}
          for(const change of batch.changes) if(latest.has(change.personId)) change.calendarVersion=latest.get(change.personId).version;
          batch.conflict=false;latest=null;summary('Reviewed. Save changes when ready.');commit.focus({preventScroll:true});
        });
        resolve.disabled=busy;content.push(resolve);
      }
      const discard=action('Discard all changes',()=>{
        if(locked())return;
        batch.changes=[];batch.conflict=false;latest=null;
        if(selection)selectDates(selection.personId,selection.startDate,selection.endDate);
        paintSelection();summary('Changes discarded.');reviewTab.focus({preventScroll:true});
      });
      discard.disabled=locked();content.push(discard);
    }
    review.replaceChildren(...content);
  }
  async function loadLatest() {
    latest=null;
    try {
      const ids=[...new Set(batch.changes.map(c=>c.personId))];
      const results=await Promise.all(ids.map(id=>request('availability/'+id)));
      latest=new Map(results.map(calendar=>[calendar.personId,calendar]));
      for(const [id,calendar] of latest){calendars.set(id,calendar);paintRow(id,true);}
      summary('Review the latest calendars before saving.');
    } catch {summary('The latest calendars could not load. Retry from Review changes.');}
  }
  async function saveChanges() {
    if(busy || batch.conflict || !batch.changes.length || (selection && !batch.pending && !validDates())) return;
    busy=true;setSaving(true);
    batch.pending??={requestId:crypto.randomUUID(),changes:batch.changes.map(change=>({...change}))};
    syncEditor();summary('Saving…');
    try {
      const result=await request('availability/batch','POST',batch.pending);
      const updated=result.calendars;
      for(const calendar of updated) calendars.set(calendar.personId,calendar);
      const count=batch.changes.length;
      batch.changes=[];batch.pending=null;batch.conflict=false;
      for(const calendar of updated)paintRow(calendar.personId,true);
      if(selection) {selection.change=null;Object.assign(selection,rangeValue(calendars.get(selection.personId),[],selection.startDate,selection.endDate));note.value=selection.note;}
      summary(count===1?'1 change saved.':count+' changes saved.');
    } catch(error) {
      if(error.status && error.status<500) batch.pending=null;
      if(error.status===409){
        batch.conflict=true;switchSection('review'); await loadLatest();
      } else summary(batch.pending?'Save not confirmed. Retry save to check the same changes.':error.message||'The changes could not be saved.');
    } finally {
      busy=false;setSaving(false);syncEditor();summary(message);
    }
  }
  function finishRange() {
    pickingRange=false;rangeStart=null;
  }
  function chooseRange(first,last) {
    if(selection && !validDates())return;
    if(first.personId!==last.personId) {
      selectionHelp.textContent='Select the last day in the same technician’s row.';
      return;
    }
    const [from,to]=[first.day,last.day].sort();
    finishRange();anchor=first;
    selectDates(first.personId,from,to);
  }
  function handleTable(table) {
    let drag=null, suppressClick=false;
    const point=cell=>({personId:cell.dataset.person,day:cell.dataset.day});
    function focusable(cell) {
      const previous=table.querySelector('button[tabindex="0"]');
      if(previous!==cell) { if(previous)previous.tabIndex=-1;cell.tabIndex=0; }
    }
    table.onpointerdown=e=>{
      const cell=e.target.closest('button[data-day]');
      if (!locked() && cell && e.pointerType==='mouse' && e.button===0 && !pickingRange) {
        drag={first:point(cell),last:cell.dataset.day,moved:false};
        cell.setPointerCapture(e.pointerId);
      }
    };
    table.onpointermove=e=>{
      if(!drag || !(e.buttons&1))return;
      const cell=document.elementFromPoint(e.clientX,e.clientY)?.closest('button[data-day]');
      if(!cell || cell.dataset.person!==drag.first.personId || cell.dataset.day===drag.last)return;
      drag.moved=true;drag.last=cell.dataset.day;e.preventDefault();
      const [lo,hi]=[drag.first.day,drag.last].sort();
      for(const button of rows.get(drag.first.personId)) button.classList.toggle('range-selected',button.dataset.day>=lo && button.dataset.day<=hi);
    };
    table.onpointerup=()=>{
      if(drag?.moved){
        suppressClick=true;setTimeout(()=>{suppressClick=false;},0);
        chooseRange(drag.first,{personId:drag.first.personId,day:drag.last});
      }
      drag=null;
    };
    table.onpointercancel=()=>{drag=null;paintSelection();};
    table.onclick=e=>{
      const cell=e.target.closest('button[data-day]');
      if(!cell || locked() || suppressClick)return;
      if(selection && !validDates())return;
      focusable(cell);
      const target=point(cell);
      if(pickingRange){
        if(rangeStart)chooseRange(rangeStart,target);
        else{rangeStart=target;syncEditor();paintSelection();}
      } else if(e.shiftKey && anchor) chooseRange(anchor,target);
      else{
        anchor=target;
        selectDates(target.personId,target.day,target.day);
      }
    };
    table.onkeydown=e=>{
      const cell=e.target.closest('button[data-day]');
      if(!cell)return;
      const row=cell.closest('tr'), cells=rows.get(cell.dataset.person), i=cells.indexOf(cell);
      let target;
      switch(e.key){
        case 'ArrowLeft':target=cells[Math.max(0,i-1)];break;
        case 'ArrowRight':target=cells[Math.min(cells.length-1,i+1)];break;
        case 'Home':target=cells[0];break;
        case 'End':target=cells.at(-1);break;
        case 'ArrowUp':target=row.previousElementSibling?.querySelectorAll('button[data-day]')[i];break;
        case 'ArrowDown':target=row.nextElementSibling?.querySelectorAll('button[data-day]')[i];break;
      }
      if(target){e.preventDefault();focusable(target);target.focus();}
    };
  }
  async function loadCalendar(id) {
    if(calendars.has(id))return;
    if(!loading.has(id)) {
      loading.set(id,request('availability/'+id).then(calendar=>calendars.set(id,calendar)).finally(()=>loading.delete(id)));
    }
    await loading.get(id);
  }
  async function draw() {
    const ticket=++generation, [from,to]=period(), visible=people.filter(p=>state.technician==='all'||state.technician===p.id);
    const failures=new Set();
    let next=0;
    all.hidden=state.technician==='all';
    board.setAttribute('aria-busy','true');
    const missing=visible.filter(person=>!calendars.has(person.id));
    if(missing.length)await Promise.all(Array.from({length:Math.min(4,missing.length)},async()=>{
      while(next<missing.length && ticket===generation && isCurrent()){
        const id=missing[next++].id;
        try{await loadCalendar(id);}catch{failures.add(id);}
      }
    }));
    if(ticket!==generation || !isCurrent())return;
    const heading=node('h2',format(from)+' – '+format(to));
    const content=[heading];
    rows.clear();
    if(failures.size)content.push(notice('Some calendars could not load. Their availability is not shown.',true),action('Retry calendars',draw));
    if(!visible.length)content.push(notice('No current technicians are listed.'),link('Choose an existing person','people'),link('Add a new person','new-person'));
    if(state.scale==='year')content.push(node('p','Year view shows the selected date to 31 December. Scroll across to later dates.','field-help'));
    const oldScroll=board.querySelector('.availability-scroll');
    const scroll=node('div',null,'availability-scroll');
    scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Technician availability calendar, scroll horizontally for more dates');
    const table=node('table',null,'availability-table '+state.scale);
    table.setAttribute('aria-label',state.scale+' availability, '+format(from)+' to '+format(to));
    const head=node('thead'), header=node('tr'), corner=node('th','Technician');
    corner.scope='col'; header.append(corner); head.append(header); table.append(head);
    const days=[], today=localDay(new Date());
    for(let day=from;day<=to;day=move(day,1)){
      const d=dateOf(day), th=node('th');
      th.scope='col';if(day===today)th.className='today';
      th.append(node('span',d.toLocaleDateString('en-AU',{month:'short'})),node('strong',String(d.getDate())),node('small',d.toLocaleDateString('en-AU',{weekday:'short'})));
      header.append(th);days.push([day,format(day)]);
    }
    const body=node('tbody');
    let first=null, selectedCell=null;
    for(const t of visible){
      const row=node('tr'), name=node('th');name.scope='row';
      name.append(link(t.name,'person/'+t.id),node('small','General allocation: '+(t.availability==='unknown'?'Not recorded':t.availability)));
      row.append(name);body.append(row);
      if(!calendars.has(t.id)){
        const unavailable=node('td','Calendar unavailable');unavailable.colSpan=days.length;row.append(unavailable);continue;
      }
      const cells=[];
      for(const [day,label] of days){
        const td=node('td'), b=node('button');
        b.type='button';b.dataset.day=day;b.dataset.person=t.id;b.dataset.dateLabel=label;b.tabIndex=-1;
        if(!first)first=b;
        if(selection?.personId===t.id && selection.startDate===day)selectedCell=b;
        td.append(b);row.append(td);cells.push(b);
      }
      rows.set(t.id,cells);paintRow(t.id,true);
    }
    table.append(body);scroll.append(table);handleTable(table);
    if(visible.length)content.push(scroll);
    const y=oldScroll?.scrollTop||0, x=oldScroll?.scrollLeft||0;
    board.replaceChildren(...content);board.removeAttribute('aria-busy');
    scroll.scrollTop=y;scroll.scrollLeft=x;
    if(selectedCell||first)(selectedCell||first).tabIndex=0;
    syncEditor();
  }
  function navigateCalendar(){
    if(selection && (!validDates() || locked())){
      date.value=state.date=lastValidDate;
      person.value=state.technician=shownTechnician;
      scale.value=state.scale=shownScale;
      return;
    }
    if(!date.value || !date.validity.valid){date.value=state.date=lastValidDate;return;}
    lastValidDate=state.date=date.value;
    shownTechnician=state.technician;shownScale=state.scale;
    finishRange();selection=null;anchor=null;end.setCustomValidity('');
    switchSection('calendar');
    syncEditor();draw();
  }
  person.addEventListener('change',()=>{
    if(location.hash.startsWith('#availability/'))history.replaceState(null,'','#availability');
    navigateCalendar();
  });
  scale.addEventListener('change',navigateCalendar);
  date.addEventListener('change',navigateCalendar);
  if(selection && state.technician!=='all' && selection.personId!==state.technician)selection=null;
  if(selection){start.value=selection.startDate;end.value=selection.endDate;note.value=selection.note;}
  responsiveEditor();syncEditor();summary(batch.pending?'Save not confirmed. Retry save to check the same changes.':batch.conflict?'Review the latest calendars before saving.':'');
  const resize=new ResizeObserver(()=>{
    if(!view.isConnected){resize.disconnect();return;}
    if(datesTab.hidden===narrowScreen.matches) responsiveEditor();
  });
  resize.observe(view);
  await draw();
}
