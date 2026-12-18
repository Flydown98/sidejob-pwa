const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const {execFileSync}=require('node:child_process');
const {fixture}=require('./entry-prices.cjs');
let failures=0;
async function check(name,fn){try{await fn();console.log('PASS '+name)}catch(e){failures++;console.error('FAIL '+name+': '+e.message)}}
function ok(api,req){const r=api(req);assert.equal(r.ok,true,r.error);return r.data}
async function backend(){
 await check('CRUD: product/worker create, duplicate validation, rename, work batch, delete, historical totals',()=>{
  const {api}=fixture();
  const p=ok(api,{action:'addProduct',name:'새 품목',ownerPrice:250});
  assert.equal(api({action:'addProduct',name:'새 품목',ownerPrice:300}).ok,false);
  const w=ok(api,{action:'addWorker',name:'새 직원'});
  assert.equal(api({action:'addWorker',name:'새 직원'}).ok,false);
  ok(api,{action:'addEntries',entries:[{productId:p.id,workerId:w.id,date:'2026-12-12',qty:3},{productId:p.id,workerId:'owner-a',date:'2026-12-12',qty:2}]});
  let d=ok(api,{action:'dailySummary',date:'2026-12-12'});assert.deepEqual(d.totals,{ownerTotal:1250,workerPayoutTotal:600,reportTotal:1325});
  ok(api,{action:'updateWorker',id:w.id,name:'이름 변경'});ok(api,{action:'updateProduct',id:p.id,name:'품목 변경',ownerPrice:400});
  d=ok(api,{action:'dailySummary',date:'2026-12-12'});assert.equal(d.entries.find(e=>e.role==='worker').workerName,'이름 변경');assert.equal(d.totals.reportTotal,1325);
  ok(api,{action:'deleteProduct',id:p.id});ok(api,{action:'deleteWorker',id:w.id});
  assert.equal(ok(api,{action:'dailySummary',date:'2026-12-12'}).totals.reportTotal,1325);
  assert.equal(api({action:'addEntries',entries:[{productId:p.id,workerId:w.id,date:'2026-12-12',qty:1}]}).ok,false);
  assert.equal(api({action:'deleteWorker',id:'owner-a'}).ok,false);
  ok(api,{action:'deleteEntry',id:d.entries.find(e=>e.role==='worker').id});
  assert.equal(ok(api,{action:'dailySummary',date:'2026-12-12'}).totals.reportTotal,500);
 });
 await check('New work rejects impossible dates, fractional quantities and invalid stored product rates without writing',()=>{
  for(const patch of [{date:'2026-02-30'},{qty:1.5},{qty:0},{qty:-1},{qty:Infinity}]){
   const {api,data}=fixture();const before=JSON.stringify(data.Entries);
   assert.equal(api({action:'addEntries',entries:[{productId:'p1',workerId:'w1',date:'2026-12-12',qty:2,...patch}]}).ok,false,JSON.stringify(patch));assert.equal(JSON.stringify(data.Entries),before);
  }
  const {api,data}=fixture();data.Products[1][2]='invalid';
  assert.equal(api({action:'addEntries',entries:[{productId:'p1',workerId:'w1',date:'2026-12-12',qty:2}]}).ok,false);
 });
 await check('Work batch validates every entry before writing; formatted product rate is normalized',()=>{
  const {api,data}=fixture();const before=JSON.stringify(data.Entries);
  assert.equal(api({action:'addEntries',entries:[{productId:'p1',workerId:'w1',date:'2026-12-12',qty:2},{productId:'missing',workerId:'w1',date:'2026-12-12',qty:2}]}).ok,false);assert.equal(JSON.stringify(data.Entries),before);
  data.Products[1][2]='1,200원';ok(api,{action:'addEntries',entries:[{productId:'p1',workerId:'w1',date:'2026-12-12',qty:2}]});
  assert.deepEqual(data.Entries.at(-1).slice(5,8),[1200,1150,1320]);
 });
 await check('New entries honor existing column order and restore missing snapshot columns',()=>{
  for(const missing of [false,true]){
   const {api,data}=fixture();
   data.Entries=data.Entries.map(row=>missing?row.filter((v,i)=>![5,6,7].includes(i)):[...row.slice(0,5),...row.slice(8),...row.slice(5,8)]);
   ok(api,{action:'addEntries',entries:[{productId:'p1',workerId:'w1',date:'2026-12-12',qty:2}]});
   const d=ok(api,{action:'dailySummary',date:'2026-12-12'});assert.equal(d.entries.length,1);assert.equal(d.entries[0].payoutUnit,450);assert.equal(d.totals.reportTotal,1100);
  }
 });
 await check('Backup contains photos, inactive history and daily status settings',()=>{
  const {api,ctx}=fixture();let snapshot;
  ctx.PropertiesService={getScriptProperties:()=>({getProperty:k=>({DB_SPREADSHEET_ID:'db',ACCESS_KEY:'test-only',BACKUP_FOLDER_ID:'folder'})[k]})};
  ctx.MimeType={PLAIN_TEXT:'text/plain'};ctx.DriveApp={getFolderById:id=>{assert.equal(id,'folder');return {createFile:(name,text)=>{snapshot=JSON.parse(text);return {getName:()=>name,getId:()=> 'backup-id'}}}}};
  ok(api,{action:'saveDailyStatus',date:'2026-12-12',delivery:true,visit:false});
  assert.equal(ok(api,{action:'backupNow'}).fileId,'backup-id');assert.equal(snapshot.entries.length,4);assert(snapshot.products.some(p=>p.active===false));assert(snapshot.settings.some(s=>s.key==='dailyStatus:2026-12-12'));
 });
}
async function browserTests(){
 const {chromium}=require('playwright');const server=http.createServer((req,res)=>{const path=req.url==='/'?'index.html':req.url.split('?')[0].slice(1);try{res.setHeader('Content-Type',path.endsWith('.js')?'application/javascript':path.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(path))}catch{res.statusCode=404;res.end()}});
 await new Promise(r=>server.listen(8128,'127.0.0.1',r));const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
 async function pageFor(f,delay=false){const page=await browser.newPage({viewport:{width:390,height:844}});const errors=[];page.on('pageerror',e=>errors.push(e.message));let saves=0;
  await page.route('https://script.google.com/**',async route=>{const req=route.request().postDataJSON();if(req.action==='addEntries'){saves++;if(delay)await new Promise(r=>setTimeout(r,150))}await route.fulfill({json:f.api(req)})});
  await page.addInitScript(()=>{localStorage.setItem('sidejobAccessKey','test-only');window.print=()=>{window.printCalled=true}});
  await page.goto('http://127.0.0.1:8128');await page.waitForSelector('[data-add-product]');return {page,errors,saves:()=>saves};
 }
 try{
  await check('Both print buttons include current-rate owner/staff details and matching final totals',async()=>{
   const f=fixture(),{page,errors}=await pageFor(f);try{
    await page.click('[data-tab="monthly"]');await page.fill('#monthlyMonth','2026-12');
    for(const full of [false,true]){
     await page.click(full?'#printMonthlyFull':'#printMonthly');await page.waitForFunction(()=>window.printCalled);
     const person=page.locator('#printArea .print-page').filter({hasText:'주인장 · 주인장'}).first();
     assert.match(await person.textContent(),/기존 품목/,'owner print details must exist');
     const worker=page.locator('#printArea .print-page').filter({hasText:'직원 · 직원'}).first();
     assert.match(await worker.textContent(),full?/2,500원/:/2,250원/);
     assert.match(await page.locator('#printArea .print-total-page').textContent(),/3,250원/);
     fs.mkdirSync('/tmp/sidejob-qa',{recursive:true});const pdf='/tmp/sidejob-qa/monthly-'+(full?'full':'staff')+'-v17.pdf';await page.pdf({path:pdf,format:'A4',printBackground:true});assert.match(execFileSync('pdftotext',[pdf,'-'],{encoding:'utf8'}),/3,250/);
     await page.evaluate(()=>{document.body.classList.remove('printing');window.printCalled=false});
    }
    f.data.Products.find(row=>row[0]==='p1')[3]=false;f.data.Workers.find(row=>row[0]==='w1')[3]=false;
    await page.click('#printMonthly');await page.waitForFunction(()=>window.printCalled);
    assert.match(await page.locator('#printArea').textContent(),/기존 품목/);assert.match(await page.locator('#printArea').textContent(),/직원 · 직원/);assert.match(await page.locator('#printArea .print-total-page').textContent(),/3,250원/);
    assert.deepEqual(errors,[]);
   }finally{await page.close()}
  });
  await check('Product edits and directly typed quantities refresh both open reports',async()=>{
   const f=fixture(),{page}=await pageFor(f);
   try{
    const waitTotal=(period,amount)=>page.waitForFunction(([key,value])=>
     document.getElementById(key+'ReportTotal').textContent===value,[period,amount]);
    await page.click('[data-tab="monthly"]');
    await page.fill('#monthlyMonth','2026-12');
    await page.click('#loadMonthly');
    await waitTotal('monthly','2,290원');
    await page.click('[data-tab="daily"]');
    await page.fill('#dailyDate','2026-12-10');
    await page.click('#loadDaily');
    await waitTotal('daily','2,290원');
    await page.click('[data-tab="products"]');
    await page.click('[data-edit-product="free"]');
    assert.equal(await page.inputValue('#ownerPrice'),'0');
    await page.fill('#ownerPrice','200');
    await page.click('#saveProduct');
    for(const key of ['monthly','daily'])await waitTotal(key,'2,510원');
    assert.deepEqual(f.data.Entries.at(-1).slice(5,8),[0,0,0]);
    await page.click('[data-tab="work"]');
    await page.fill('#workDate','2026-12-10');
    await page.selectOption('#workerSelect','w1');
    await page.click('[data-add-product="free"]');
    await page.fill('[data-qty-input]','2.5');
    await page.click('#saveEntries');
    assert.equal(f.data.Entries.length,5);
    await page.fill('[data-qty-input]','3');
    await page.click('#saveEntries');
    for(const key of ['monthly','daily'])await waitTotal(key,'3,170원');
    assert.equal(f.data.Entries.at(-1)[4],3);
   }finally{await page.close()}
  });
  await check('Rapid save sends a single work batch',async()=>{
   const f=fixture(),{page,saves}=await pageFor(f,true);try{
    await page.click('[data-add-product="p1"]');
    await page.evaluate(()=>{document.querySelector('#saveEntries').click();document.querySelector('#saveEntries').click()});
    await page.waitForFunction(()=>document.querySelector('#draftEntries .empty'));
    assert.equal(saves(),1,'duplicate requests create duplicate work records');assert.equal(f.data.Entries.length,6);
   }finally{await page.close()}
  });
  await check('Failed work save preserves draft and re-enables retry; formatted rate displays correctly',async()=>{
   const f=fixture(),base=f.api;let fail=true;
   f.data.Products[1][2]='1,200원';
   f.api=req=>req.action==='addEntries'&&fail?(fail=false,{ok:false,error:'test temporary failure'}):base(req);
   const {page}=await pageFor(f);try{
    assert.match(await page.locator('[data-add-product="p1"]').textContent(),/1,200원/);
    await page.click('[data-add-product="p1"]');await page.click('#saveEntries');await page.waitForFunction(()=>document.querySelector('#toast').textContent==='test temporary failure');
    assert.equal(await page.locator('#draftEntries .entry').count(),1);assert.equal(await page.locator('#saveEntries').isDisabled(),false);
    await page.click('#saveEntries');await page.waitForFunction(()=>document.querySelector('#draftEntries .empty'));assert.equal(f.data.Entries.at(-1)[5],1200);
   }finally{await page.close()}
  });
  await check('Deleting daily work updates already loaded monthly totals',async()=>{
   const f=fixture(),{page}=await pageFor(f);try{
    await page.click('[data-tab="monthly"]');await page.fill('#monthlyMonth','2026-12');await page.click('#loadMonthly');await page.waitForFunction(()=>document.querySelector('#monthlyReportTotal').textContent==='2,290원');
    await page.click('[data-tab="daily"]');await page.fill('#dailyDate','2026-12-10');await page.click('#loadDaily');await page.waitForSelector('#dailyDetails [data-delete-entry="saved"]');
    page.once('dialog',d=>d.accept());await page.click('#dailyDetails [data-delete-entry="saved"]');await page.waitForFunction(()=>document.querySelector('#dailyReportTotal').textContent==='1,850원');
    await page.click('[data-tab="monthly"]');assert.equal(await page.textContent('#monthlyReportTotal'),'1,850원');
   }finally{await page.close()}
  });
 }finally{await browser.close();await new Promise(r=>server.close(r))}
}
(async()=>{await backend();if(!process.argv.includes('--backend'))await browserTests();if(failures)process.exitCode=1})().catch(e=>{console.error(e);process.exitCode=1});
