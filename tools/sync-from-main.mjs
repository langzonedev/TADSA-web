// Explicit export allowlist: never recursively copy the private source repository.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const source=process.argv[2];if(!source)throw Error('Usage: node tools/sync-from-main.mjs <main-repository-path>');
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),main=resolve(source);
const files=['spreadsheet-file.js','assessment-excel.js','freedom-wheels-assessment.js','mail-draft.js','attachment-name.js','website-referral-pdf.js','assets/pdfjs/pdf.min.mjs','assets/pdfjs/pdf.worker.min.mjs','assets/pdfjs/LICENSE','website-referral-matches.js','assessment-pack-model.js','assessment-workspace.js','website-referral.js','assessment-word.js','credential-expiry.js','draft-review.js','customer-feedback.css','availability.css','availability-batch.js','admin-sections.js','project-contacts.js','project-contacts-model.js','action-styles.js','action-styles.css','contact-overview.css','inline-confirmation.js','record-picker.js','organisation-model.js','address-lookup.js','service-regions.js','service-region-data.js','postcode-locations.js','locality-picker.js','postal-localities.js','location-geocode.js','appliance-updates.js','client-address.js','contact-draft.js','record-values.js','management-report.js','invoice-references.js','invoice-references-model.js','finance-status-model.js','profile-details.js','profile-details-model.js','project-details.js','project-details-model.js','project-history.js','project-history-model.js','lifecycle-model.js','lifecycle-validation.js','project-lifecycle.js','technician-returns.js','finance-pack.js','technician-credentials.js','accounts.js','reports.js','report-model.js','report-builder.js','jpeg.js','app.js','settings.js','assessment-templates.js','appearance.js','workflows.js','operations.js','client-details.js','local-login.js','availability.js','technician-location.js','technician-location-model.js','project-care.js','styles.css','boot.js','assets/tadsa-logo.png'];
const manifest={sourceRevision:execFileSync('git',['-C',main,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),note:'Content hashes are authoritative; source working tree may contain the current uncommitted integration.',files:{}};
const hash=b=>createHash('sha256').update(b).digest('hex');
// These public demo files are authored for practice and never copied from the office app.
const sampleForms=JSON.parse(await readFile(resolve(root,'tools/demo-form-hashes.json'),'utf8'));
const publicForms=['assets/fw-assessment-form.docx','assets/assessment-report.xlsx'];
for(const path of publicForms){
  const digest=hash(await readFile(resolve(root,path)));
  if(digest!==sampleForms[path])throw Error('Public demo sample does not match its approved checksum: '+path);
  manifest.files[path]={source:'public demo sample',sha256:digest,transform:'Synthetic form for the public prototype'};
}
for(const path of files){let data;try{data=await readFile(resolve(main,'public',path));}catch(e){if(['availability.js','technician-location.js','project-care.js'].includes(path)&&e.code==='ENOENT')continue;throw e;}await mkdir(dirname(resolve(root,path)),{recursive:true});await writeFile(resolve(root,path),data);manifest.files[path]={source:'public/'+path,sha256:hash(data),transform:null};}
const seed=await readFile(resolve(main,'src/seed.mjs'));await writeFile(resolve(root,'seed.mjs'),seed);manifest.files['seed.mjs']={source:'src/seed.mjs',sha256:hash(seed),transform:'Fictional authored fixture only'};
const enrichmentSource=await readFile(resolve(main,'src/seed-enrichment.mjs'),'utf8');const enrichment=enrichmentSource.replaceAll('../public/','./');await writeFile(resolve(root,'seed-enrichment.mjs'),enrichment);manifest.files['seed-enrichment.mjs']={source:'src/seed-enrichment.mjs',sourceSha256:hash(enrichmentSource),sha256:hash(enrichment),transform:'Use exported shared model paths'};
const indexSource=await readFile(resolve(main,'public/index.html'),'utf8');const index=indexSource.replace('<html lang="en-AU"','<html lang="en-AU" data-sample-forms="true"').replace('<script defer src="./boot.js"></script>','<link rel="manifest" href="./manifest.webmanifest"><meta name="theme-color" content="#2f3e84"><script type="module" src="./pwa-start.mjs"></script>').replace(/This local workspace saves changes to PostgreSQL\.[^<]*/, 'This device demonstration stores fictional records in this browser only. Published organisation and issuer details may be real. Demo credentials simulate sign-in on this device. No server synchronisation or live payment processing. Do not enter real information.');if(index.includes('saves changes to PostgreSQL')||!index.includes('This device demonstration stores fictional records'))throw Error('Device disclosure transformation did not match source HTML.');await writeFile(resolve(root,'index.html'),index);manifest.files['index.html']={source:'public/index.html',sourceSha256:hash(indexSource),sha256:hash(index),transform:'Replace boot entry with device adapter and PWA metadata; truthful device storage disclosure'};
await writeFile(resolve(root,'SHARED_FILES.json'),JSON.stringify(manifest,null,2)+'\n');
const shell=['./','./index.html','./pwa-start.mjs','./device-api.mjs','./device-project-contacts.mjs','./device-invoice-references.mjs','./device-profile-details.mjs','./device-project-details.mjs','./device-model.mjs','./device-directory-queries.mjs','./device-reports.mjs','./device-extensions.mjs','./device-files.mjs','./device-assessment-templates.mjs','./device-tools.mjs','./device-iteration.mjs','./device-business.mjs','./device-backups.mjs','./device-accounts.mjs','./device-credentials.mjs','./device-lifecycle.mjs','./device-lifecycle-validation.mjs','./seed.mjs','./manifest.webmanifest','./icon.svg',...Object.keys(manifest.files).filter(p=>!['index.html','seed.mjs','boot.js'].includes(p)).map(p=>'./'+p)];
const shellHashes=await Promise.all(shell.filter(p=>p!=='./').map(async path=>({path,sha256:hash(await readFile(resolve(root,path)))})));
manifest.shellHash=hash(JSON.stringify(shellHashes));
await writeFile(resolve(root,'SHARED_FILES.json'),JSON.stringify(manifest,null,2)+'\n');
const digests=new Map(shellHashes.map(({path,sha256})=>[path,'sha256-'+Buffer.from(sha256,'hex').toString('base64')]));
const integrity=shell.map(path=>digests.get(path==='./'?'./index.html':path));
await writeFile(resolve(root,'sw.js'),`// Generated by tools/sync-from-main.mjs. Only this application's shell is cached.
const CACHE='tadsa-shell-${manifest.shellHash.slice(0,12)}-verified-v1';
const SHELL=${JSON.stringify(shell)};
const INTEGRITY=${JSON.stringify(integrity)};

async function installShell() {
  // Verify every response before touching the candidate cache. The active version keeps serving until activation.
  const files = await Promise.all(SHELL.map(async (path, index) => {
    const key = new URL(path, self.registration.scope);
    const versioned = new URL(key);
    versioned.searchParams.set('release', CACHE);
    const response = await fetch(versioned, {cache:'no-store', integrity:INTEGRITY[index]});
    if (!response.ok) throw Error('Could not load ' + path);
    return {key, response};
  }));
  const cache = await caches.open(CACHE);
  await Promise.all(files.map(({key, response}) => cache.put(key, response)));
}

self.addEventListener('install', event => event.waitUntil(installShell()));
self.addEventListener('message', event => {
  if (event.data === 'ACTIVATE_UPDATE') self.skipWaiting();
});
self.addEventListener('activate', event => event.waitUntil(
  caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith('tadsa-shell-') && key !== CACHE)
    .map(key => caches.delete(key))))
    .then(() => self.clients.claim())
));
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url), scope = new URL(self.registration.scope);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const allowed = SHELL.some(path => new URL(path, scope).pathname === url.pathname);
  if (!allowed && event.request.mode !== 'navigate') return;
  event.respondWith(caches.open(CACHE).then(async cache =>
    (await cache.match(event.request)) ??
    (event.request.mode === 'navigate' ? await cache.match('./index.html') : null) ??
    fetch(event.request)
  ));
});
`);
console.log('Synchronized '+Object.keys(manifest.files).length+' explicitly allowed files.');
