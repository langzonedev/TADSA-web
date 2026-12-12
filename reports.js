import {renderReportBuilder} from './report-builder.js';
import {managementReportCsv} from './management-report.js';
import {adminSections} from './admin-sections.js';
import {adelaideToday} from './credential-expiry.js';
import {node,link,request,notice,action} from './project-care.js';

let selectedMonth, selectedMode = 'builder';
const money = cents => new Intl.NumberFormat('en-AU', {style:'currency', currency:'AUD'}).format(cents / 100);

function metricValue(metric, amount = metric.value) {
  if (amount === null) return 'Not fully recorded';
  if (metric.unit === 'currency') return money(amount);
  return new Intl.NumberFormat('en-AU', {maximumFractionDigits:2}).format(amount) + (metric.unit === 'hours' ? ' hrs' : '');
}

function reportCard(parent, title, style = '') {
  const card = node('section', null, 'panel admin-card ' + style);
  card.append(node('h3', title));
  parent.append(card);
  return card;
}

function recordLinks(parent, items, destination) {
  if (!items.length) return;
  const list = node('ul', null, 'report-record-links');
  for (const item of items) {
    const li = node('li'), a = node('a', [item.reference, item.title].filter(Boolean).join(' · '));
    a.href = '#' + destination + '/' + item.id;
    li.append(a);
    list.append(li);
  }
  parent.append(list);
}

function monthlyMeasures(sections, groups) {
  const summary = sections.panels.get('summary'), details = sections.panels.get('measures');
  summary.classList.add('monthly-summary');
  const select = node('select'), chooser = node('label', null, 'workflow-field report-measure-chooser');
  chooser.append(node('span', 'Measure', 'field-label'), select);
  const card = reportCard(details, 'Measure details');
  card.append(chooser);
  const measures = new Map();
  const show = (key, moveFocus = false) => {
    select.value = key;
    for (const [id, entry] of measures) entry.article.hidden = id !== key;
    if (moveFocus) measures.get(key).heading.focus();
  };
  for (const group of groups) {
    const table = node('table', null, 'management-report-table');
    const head = table.createTHead().insertRow(), body = table.createTBody();
    for (const label of ['Measure', 'Total']) {
      const th = node('th', label);
      th.scope = 'col';
      head.append(th);
    }
    reportCard(summary, group.label, 'management-report-group').append(table);
    const options = node('optgroup');
    options.label = group.label;
    select.append(options);
    for (const metric of group.metrics) {
      const button = node('button', metric.label, 'report-measure');
      button.type = 'button';
      button.onclick = () => { sections.select('measures'); show(metric.key, true); };
      const row = body.insertRow(), name = row.insertCell(), total = row.insertCell();
      name.append(button);
      row.dataset.metric = metric.key;
      total.className = 'management-metric-value';
      total.textContent = metricValue(metric);
      total.dataset.value = metric.value === null ? 'unknown' : String(metric.value);
      const article = node('article', null, 'report-measure-detail'), heading = node('h4', metric.label);
      heading.tabIndex = -1;
      article.append(heading, node('strong', metricValue(metric)), node('p', metric.definition, 'field-help'));
      if (metric.missingCount) article.append(notice(metric.missingCount + ' record(s) need more information. Known portion: ' + metricValue(metric, metric.knownValue) + '.'));
      recordLinks(article, metric.items, metric.key === 'activeTechnicians' ? 'person' : 'project');
      if (!metric.count) article.append(node('p', 'No contributing records.', 'field-help'));
      if (metric.count > metric.items.length) article.append(node('p', 'Showing ' + metric.items.length + ' of ' + metric.count + ' contributing records. The total includes all matching records.', 'field-help'));
      options.append(new Option(metric.label, metric.key));
      measures.set(metric.key, {article, heading, button});
      card.append(article);
    }
  }
  select.onchange = () => show(select.value);
  if (select.options.length) show(select.options[0].value);
  card.append(action('Back to totals', () => {
    sections.select('summary');
    measures.get(select.value)?.button.focus();
  }));
}

function monthlyActivity(parent, report) {
  const layout = node('div', null, 'monthly-activity');
  parent.append(layout);
  const projects = reportCard(layout, 'Project activity');
  for (const [label, group] of [['Reopened this month',report.reopened],['Currently open projects',report.currentOpen]]) {
    projects.append(node('h4', label + ' (' + group.count + ')'));
    recordLinks(projects, group.items, 'project');
  }
  projects.append(node('p', report.detailNotice, 'field-help'));
  const work = reportCard(layout, 'Current lead technician workload');
  for (const technician of report.workload) {
    const row = node('div', null, 'report-row');
    let workload = 'Remaining work: Not recorded';
    if (technician.remainingMinutes != null) {
      const missing = technician.remainingWorkUnrecordedCount;
      workload = (technician.remainingMinutes / 60).toFixed(1) + ' hours' + (missing ? ' recorded; ' + missing + (missing === 1 ? ' project' : ' projects') + ' not estimated' : ' remaining');
    }
    row.append(link(technician.name, 'person/' + technician.id), node('span', technician.projectCount + ' projects · ' + workload));
    work.append(row);
  }
  const billing = reportCard(layout, 'Billing and receipts');
  billing.append(node('p', 'Draft invoices dated in this month: ' + money(report.billing.invoicedCents)),
    node('p', 'Receipts dated in this month: ' + money(report.billing.receivedCents)),
    node('p', 'These totals use the billing date. The summary uses whole-project totals. Receipts are not a bank reconciliation.', 'field-help'));
}

function monthlyBasis(parent, coverage) {
  const card = reportCard(parent, 'Data coverage and reporting basis');
  card.append(node('p', 'Months use Adelaide time for timestamped events and the explicitly entered date for sent quotes, final delivery and feedback. Older unknown values are not inferred.'));
  const list = node('ul');
  for (const line of [
    coverage.unknownCreation + ' projects have no recorded creation event.',
    coverage.unknownClosure + ' closed projects have no recorded closure event and cannot be assigned to a month.',
    coverage.missingDelivery + ' completed Freedom Wheels projects have no explicit final delivery date or quantity. Their delivery month is unknown and they are excluded from delivery totals.',
    coverage.unknownProgramme + ' projects have no programme recorded. They remain in all-project figures and are not assumed to be Freedom Wheels.',
    coverage.unclassifiedFeedback + ' feedback entries this month have no completion classification.',
    coverage.legacyProgrammeEvents + ' historical workflow events use the current project programme because their event-time programme is unknown. Corrections can change historical totals.'
  ]) list.append(node('li', line));
  card.append(list);
}

function showMonth(output, report, selectedSection) {
  const management = report.management;
  const title = new Date(report.month + '-01T12:00:00').toLocaleDateString('en-AU', {month:'long', year:'numeric'});
  const header = node('div', null, 'monthly-heading'), exports = node('div', null, 'report-exports');
  exports.append(action('Download summary CSV', () => {
    const url = URL.createObjectURL(new Blob([managementReportCsv(management)], {type:'text/csv;charset=utf-8'}));
    const download = node('a');
    download.href = url;
    download.download = 'tadsa-management-' + report.month + '.csv';
    download.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }), action('Print / save report as PDF', () => window.print()));
  header.append(node('h2', title), exports);
  const views = node('div', null, 'monthly-report-views');
  output.replaceChildren(header, node('p', management.notice, 'field-help'), views);
  const sections = adminSections(views, 'Monthly report sections', [
    ['summary','Summary'], ['measures','Measure details'], ['activity','Activity & workload'], ['basis','Reporting basis']
  ], {selected:selectedSection});
  monthlyMeasures(sections, management.groups);
  monthlyActivity(sections.panels.get('activity'), report);
  monthlyBasis(sections.panels.get('basis'), management.coverage);
  return sections;
}

async function renderMonthlyReports(view) {
  selectedMonth ??= adelaideToday().slice(0,7);
  const toolbar = node('form', null, 'panel admin-card report-toolbar');
  const month = node('input'), label = node('label', null, 'workflow-field');
  month.type = 'month';
  month.value = selectedMonth;
  month.required = true;
  label.append(node('span','Reporting month','field-label'), month);
  const run = node('button', 'Run report', 'primary');
  run.type = 'submit';
  toolbar.append(label, run);
  const output = node('div', null, 'monthly-output');
  view.append(toolbar, output);
  let ticket = 0, sections;
  async function load() {
    const current = ++ticket;
    selectedMonth = month.value;
    const selectedSection = sections?.selected;
    output.setAttribute('aria-busy','true');
    const loading = node('p','Loading report…','loading');
    loading.setAttribute('role','status');
    output.replaceChildren(loading);
    try {
      const report = await request('reports?month=' + encodeURIComponent(selectedMonth));
      if (current === ticket && view.isConnected) sections = showMonth(output, report, selectedSection);
    } catch (error) {
      if (current === ticket) output.replaceChildren(notice(error.message || 'Report unavailable. Try again.', true));
    } finally {
      if (current === ticket) output.removeAttribute('aria-busy');
    }
  }
  toolbar.onsubmit = event => { event.preventDefault(); if (month.reportValidity()) load(); };
  await load();
}

export async function renderReports(view) {
  view.classList.add('admin-workspace','reports-workspace');
  view.append(node('h1','Reports'));
  let cancelBuilder, expiryFilter = 'attention';
  const sections = adminSections(view, 'Reports sections', [
    ['builder','Build a report'], ['monthly','Monthly overview'], ['credentials','Technician expiry']
  ], {selected:location.hash === '#reports/credentials' ? 'credentials' : selectedMode, onSelect:open});
  async function open(mode) {
    selectedMode = mode;
    if (mode !== 'builder') cancelBuilder?.();
    // Recheck access and dates when returning to the restricted credential list.
    if (mode !== 'credentials') sections.panels.get('credentials').replaceChildren();
    const panel = sections.panels.get(mode);
    if (panel.childElementCount) return;
    let surface = panel;
    try {
      if (mode === 'builder') cancelBuilder = renderReportBuilder(panel);
      else if (mode === 'monthly') await renderMonthlyReports(panel);
      else {
        surface = node('div', null, 'panel admin-card');
        panel.append(surface);
        await renderCredentialExpiry(surface, expiryFilter, filter => { expiryFilter = filter; });
      }
    } catch (error) {
      if (!surface.isConnected) return;
      panel.replaceChildren(notice(error.message || 'Report unavailable.', true), action('Try again', () => {
        panel.replaceChildren();
        open(mode);
      }));
    }
  }
  await open(sections.selected);
}

async function renderCredentialExpiry(view, selectedFilter, onFilter){
 view.append(node('h2','Technician credential expiry'),node('p','Current technicians with recorded qualifications, safety training and clearances. Expired entries and dates in the next 30 days are flagged. Missing dates need review; this report does not verify credentials or send reminders.','field-help'));
 const report=await request('technician-expiry');if(!view.isConnected)return;
 view.append(node('p',`As at ${report.today} (Adelaide) · ${report.technicianCount} technicians`,'field-help'));
 const label=node('label','Show','workflow-field report-expiry-filter'),filter=node('select');filter.setAttribute('aria-label','Credential expiry filter');for(const [value,text]of [['attention','Expired, due within 30 days or missing dates'],['due','Expired or due within 30 days'],['all','All recorded credentials']]){const option=node('option',text);option.value=value;filter.append(option);}filter.value=selectedFilter;label.append(filter);view.append(label);
 const output=node('div',null,'table-wrap credential-expiry-scroll');output.tabIndex=0;output.setAttribute('role','region');output.setAttribute('aria-label','Technician expiry results');view.append(node('p','On a narrow screen, scroll across the table to see all details.','field-help credential-expiry-scroll-help'),output);let shown=[];
 function draw(){shown=report.rows.filter(row=>filter.value==='all'||filter.value==='due'?filter.value==='all'||['expired','due'].includes(row.status):row.status!=='current');output.replaceChildren();if(!shown.length){output.append(node('p','No credentials match this filter.'));return;}
  const table=node('table',null,'credential-expiry-table'),head=node('thead'),header=node('tr'),body=node('tbody');for(const title of ['Technician','Type','Credential','Expiry date','Status']){const th=node('th',title);th.scope='col';header.append(th);}head.append(header);table.append(head,body);
  for(const row of shown){const tr=node('tr'),name=node('td'),person=link(row.name,'person/'+row.personId+'/qualifications');person.className='row-title';name.append(person);tr.append(name,...[row.category,row.title,row.expiresOn||'Not recorded',row.label].map(text=>node('td',text)));body.append(tr);}output.append(table);
 }
 filter.onchange=()=>{onFilter(filter.value);draw();};draw();
 const actions=node('div',null,'actions');actions.append(action('Download expiry CSV',()=>{
  const csvCell=value=>'"'+String(value??'').replace(/^[\s]*[=+@-]/,match=>"'"+match).replaceAll('"','""')+'"';
  const csv=[['Technician','Type','Credential','Expiry date','Status','Report date (Adelaide)'],...shown.map(row=>[row.name,row.category,row.title,row.expiresOn,row.label,report.today])].map(row=>row.map(csvCell).join(',')).join('\r\n');
  const url=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'})),a=node('a');a.href=url;a.download='tadsa-technician-expiry-'+report.today+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }),action('Print / save expiry report as PDF',()=>window.print()));view.append(actions);
}
