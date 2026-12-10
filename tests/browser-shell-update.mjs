import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {extname} from 'node:path';
import {DEMO_PASSWORD} from '../device-accounts.mjs';

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const root=new URL('../',import.meta.url);
const worker=await readFile(new URL('sw.js',root),'utf8');
const shell=JSON.parse(worker.match(/^const SHELL=(.*);$/m)[1]);
const currentCache=worker.match(/^const CACHE='([^']+)';$/m)[1];
const oldCache='tadsa-shell-previous-test';
const previousWorker=`
  const shell=${JSON.stringify(shell)}, name=${JSON.stringify(oldCache)};
  self.addEventListener('install',e=>e.waitUntil(caches.open(name).then(cache=>cache.addAll(shell))));
  self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
  self.addEventListener('fetch',e=>e.respondWith(caches.open(name).then(async cache=>(await cache.match(e.request))||fetch(e.request))));
`;
const assets=new Map(await Promise.all(shell.map(async path=>[
  path,await readFile(new URL(path==='./'?'./index.html':path,root))
])));
const staleFinance=Buffer.concat([assets.get('./finance-pack.js'),Buffer.from('\n// Earlier synthetic build')]);
let phase='previous',staleResponses=0;
const server=createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost'),prefix='/TADSA-web/';
  if(!url.pathname.startsWith(prefix)){res.writeHead(404).end();return;}
  const path='./'+url.pathname.slice(prefix.length);
  if(path==='./sw.js'){
    res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'}).end(phase==='previous'?previousWorker:worker);
    return;
  }
  let bytes=assets.get(path);
  if(!bytes){res.writeHead(404).end();return;}
  if(path==='./finance-pack.js'&&phase!=='recovered'){
    bytes=staleFinance;
    if(phase==='stale'&&url.searchParams.has('release'))staleResponses++;
  }
  const type={'.mjs':'text/javascript','.js':'text/javascript','.html':'text/html','.svg':'image/svg+xml','.css':'text/css','.webmanifest':'application/manifest+json'};
  res.writeHead(200,{'Content-Type':type[extname(path)]||(path==='./'?'text/html':'application/octet-stream'),
    'Cache-Control':'public, max-age=3600, immutable'}).end(bytes);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try{
  browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE_PATH});
  const context=await browser.newContext(),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const base='http://127.0.0.1:'+server.address().port+'/TADSA-web/';
  await page.goto(base);
  await page.getByLabel('Username',{exact:true}).fill('demo-admin');
  await page.getByLabel('Password',{exact:true}).fill(DEMO_PASSWORD);
  await page.getByRole('button',{name:'Login',exact:true}).click();
  await page.getByRole('heading',{name:'Projects',exact:true}).waitFor();
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  const title='Synthetic saved project across a rejected update';
  assert.equal(await page.evaluate(async title=>{
    const p=await(await fetch('/api/projects/project-1')).json();
    const body={title,version:p.version,status:p.status,feedbackRequired:p.feedbackRequired,invoiceRequired:p.invoiceRequired};
    return (await fetch('/api/projects/project-1',{method:'PATCH',body:JSON.stringify(body)})).status;
  },title),200);

  phase='stale';
  await page.evaluate(async()=>{
    const reg=await navigator.serviceWorker.ready;
    const rejected=new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(Error('The invalid update was not rejected')),25000);
      reg.addEventListener('updatefound',()=>{
        const next=reg.installing;
        next.addEventListener('statechange',()=>{
          if(next.state==='redundant'){clearTimeout(timeout);resolve();}
        });
      },{once:true});
    });
    await reg.update();
    await rejected;
  });
  assert.equal(staleResponses,1);
  assert.deepEqual(await page.evaluate(()=>caches.keys()),[oldCache]);
  assert.equal(await page.locator('#apply-update').count(),0);
  await context.setOffline(true);
  await page.goto(base+'#project/project-1');
  await page.reload();
  await page.getByRole('heading',{name:title,exact:true}).waitFor();
  console.log('PASS A stale HTTP 200 response failed verification. The previous app and saved record remained available offline.');

  phase='recovered';
  await context.setOffline(false);
  await page.evaluate(async()=>{await(await navigator.serviceWorker.ready).update();});
  await page.locator('#apply-update').waitFor({state:'attached'});
  await page.getByLabel('Development information',{exact:true}).click();
  await page.getByRole('button',{name:/Update ready/}).click();
  await page.waitForFunction(async expected=>{
    const keys=await caches.keys();return keys.length===1&&keys[0]===expected;
  },currentCache);
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('heading',{name:title,exact:true}).waitFor();
  const hashes=await page.evaluate(async({name,shell})=>{
    const cache=await caches.open(name);
    return Promise.all(shell.map(async path=>{
      const res=await cache.match(new URL(path,location.href));
      const digest=await crypto.subtle.digest('SHA-256',await res.arrayBuffer());
      return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
    }));
  },{name:currentCache,shell});
  for(const [i,path] of shell.entries())assert.equal(hashes[i],createHash('sha256').update(assets.get(path)).digest('hex'),path);
  assert.deepEqual(errors,[]);
  console.log('PASS The next update installed only verified bytes, kept the saved record and worked offline.');
}finally{
  await browser?.close();
  await new Promise(r=>server.close(r));
}
