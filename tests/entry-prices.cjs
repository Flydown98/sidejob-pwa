const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const http=require('node:http');

const schemas={Settings:['key','value','updatedAt'],Products:['id','name','ownerPrice','active','createdAt','updatedAt','imageData'],Workers:['id','name','role','active','createdAt','updatedAt'],Entries:['id','date','workerId','productId','qty','ownerPriceSnapshot','workerPriceSnapshot','reportPriceSnapshot','createdAt','active','deletedAt']};
const seed={Settings:[],Products:[['p1','기존 품목',500,true],['p2','다른 품목',300,true],['gone','삭제 품목',100,false],['free','무료 품목',0,true]],Workers:[['owner-a','주인장','owner',true],['w1','직원','worker',true]],Entries:[['saved','2026-12-10','w1','p1',2,200,150,220,'2026-12-10T03:00:00Z',true,''],['legacy','2026-12-10','w1','p1',3,'','','','2026-12-10T03:00:00Z',true,''],['owner','2026-12-10','owner-a','p1',1,200,150,220,'2026-12-10T03:00:00Z',true,''],['zero','2026-12-10','w1','free',1,0,0,0,'2026-12-10T03:00:00Z',true,'']]};
function fixture(){
 let serial=0;
 const data=Object.fromEntries(Object.keys(seed).map(k=>[k,[schemas[k].slice(),...structuredClone(seed[k])]]));
 const sheet=name=>({appendRow:row=>data[name].push(row.slice()),getLastRow:()=>data[name].length,getLastColumn:()=>data[name][0].length,getDataRange:()=>({getValues:()=>structuredClone(data[name])}),getRange:(r,c,n=1,m=1)=>({getValues:()=>data[name].slice(r-1,r-1+n).map(row=>row.slice(c-1,c-1+m)),setValue:v=>{data[name][r-1][c-1]=v},setValues:values=>values.forEach((row,i)=>row.forEach((v,j)=>{(data[name][r-1+i]??=[])[c-1+j]=v}))})});
 const ctx=vm.createContext({console,PropertiesService:{getScriptProperties:()=>({getProperty:k=>k==='ACCESS_KEY'?'test-only':'db'})},LockService:{getScriptLock:()=>({waitLock:()=>{},releaseLock:()=>{}})},SpreadsheetApp:{flush:()=>{},openById:()=>({getSheetByName:name=>data[name]?sheet(name):null,insertSheet:name=>{data[name]=[];return sheet(name)}})},Utilities:{getUuid:()=> 'generated-'+(++serial),formatDate:(d,tz,fmt)=>fmt==='yyyy-MM-dd'?new Date(d).toISOString().slice(0,10):'12:00:00'},Session:{getScriptTimeZone:()=> 'Asia/Seoul'},ContentService:{createTextOutput:text=>({setMimeType:()=>text}),MimeType:{JSON:'json'}}});
 vm.runInContext(fs.readFileSync('apps-script/Code.gs','utf8'),ctx);
 const api=req=>JSON.parse(ctx.doPost({postData:{contents:JSON.stringify({accessKey:'test-only',...req})}}));
 return {ctx,data,api};
}
function verifyUnpricedCoffee(){
 const {ctx,data,api}=fixture();
 // A product receives its price after the work was recorded with all-zero snapshots.
 data.Products.push(['coffee','커피잔키링',200,true]);
 const raw=['coffee-entry','2026-11-29','w1','coffee',10,0,0,0,'2026-11-29T03:00:00Z',true,''];
 data.Entries.push(raw.slice());
 const before=JSON.stringify(data.Entries);
 const daily=api({action:'dailySummary',date:'2026-11-29'}).data;
 const monthly=api({action:'monthlySummary',month:'2026-11'}).data;
 assert.deepEqual(daily.totals,{ownerTotal:2000,workerPayoutTotal:1500,reportTotal:2200});
 assert.equal(daily.entries[0].payoutUnit,150);
 assert.equal(monthly.entries[0].payoutTotal,1500);
 assert.equal(monthly.totals.reportTotal,2200);
 assert.equal(monthly.byDate[0].reportTotal,2200);
 assert.equal(monthly.byWorker[0].workerPayout,1500);
 assert.equal(JSON.stringify(data.Entries),before,'summary must not rewrite historical snapshots');
 for(const snapshot of [0,'0','0원','',null]){
  const prices=ctx.entryPrices_({ownerPriceSnapshot:snapshot,workerPriceSnapshot:snapshot,reportPriceSnapshot:snapshot},{ownerPrice:200});
  assert.equal(prices.owner,200);assert.equal(prices.worker,150);assert.equal(prices.report,220);
 }
 const low=ctx.entryPrices_({ownerPriceSnapshot:30,workerPriceSnapshot:0,reportPriceSnapshot:33},{ownerPrice:200});
 assert.equal(low.owner,30);assert.equal(low.worker,0);assert.equal(low.report,33);
 assert.equal(api({action:'updateEntry',id:'coffee-entry',date:'2026-11-29',productId:'coffee',qty:12}).ok,true);
 assert.deepEqual(data.Entries.at(-1).slice(5,8),[200,150,220]);
 assert.equal(api({action:'monthlySummary',month:'2026-11'}).data.totals.reportTotal,2640);
 console.log('PASS coffee regression: all-zero snapshots use current prices; daily/month/detail/group sums, no read mutation, real free/low prices, edit persistence');
}
function verifyBackend(){
 {
  const {api,data}=fixture();
  data.Entries[1].splice(6,2,0,'0원');
  const original=structuredClone(data.Entries);
  for(const action of ['dailySummary','monthlySummary']){
   const d=api({action,date:'2026-12-10',month:'2026-12'}).data;
   assert.equal(d.totals.reportTotal,2290);
   assert.equal(d.totals.workerPayoutTotal,1650);
  }
  assert.deepEqual(data.Entries,original);
  assert.equal(api({action:'updateProduct',id:'p1',name:'기존 품목',ownerPrice:''}).ok,false);
  assert.equal(api({action:'updateEntry',id:'saved',date:'2026-12-10',qty:3,productId:'p1'}).ok,true);
  assert.deepEqual(data.Entries[1].slice(5,8),[200,150,220]);
 }
 const {ctx,data,api}=fixture();
 const daily=api({action:'dailySummary',date:'2026-12-10'}).data;
 assert.deepEqual(daily.totals,{ownerTotal:2100,workerPayoutTotal:1650,reportTotal:2290});
 assert.equal(daily.entries.find(x=>x.id==='saved').payoutUnit,150);
 assert.equal(daily.entries.find(x=>x.id==='legacy').payoutUnit,450);
 assert.equal(daily.entries.find(x=>x.id==='zero').payoutUnit,0);
 assert(daily.entries.every(x=>x.date==='2026-12-10'));
 const month=api({action:'monthlySummary',month:'2026-12'}).data;
 for(const k of Object.keys(daily.totals))assert.equal(month.totals[k],daily.totals[k]);
 assert.equal(month.byDate[0].reportTotal,2290);
 assert.equal(month.entries.reduce((s,e)=>s+e.reportTotal,0),month.totals.reportTotal);
 for(const group of ['byWorker','byProduct'])assert.equal(daily[group].reduce((s,e)=>s+e.reportTotal,0),2290);
 assert.deepEqual(JSON.parse(JSON.stringify(ctx.entryPrices_({id:'x',ownerPriceSnapshot:'1,200원',workerPriceSnapshot:'1,150',reportPriceSnapshot:'1,320'},{}))),{owner:1200,worker:1150,report:1320});
 for(const missing of ['',null,undefined,'bad',-1,Infinity])assert.equal(ctx.entryPrices_({ownerPriceSnapshot:missing},{ownerPrice:500}).owner,500);
 assert.throws(()=>ctx.entryPrices_({id:'unknown'},{}),/unknown/);
 assert.equal(api({action:'updateEntry',id:'saved',date:'2026-12-11',productId:'p1',qty:4}).ok,true);
 assert.deepEqual(data.Entries[1].slice(1,8),['2026-12-11','w1','p1',4,200,150,220]);
 assert.equal(api({action:'updateEntry',id:'saved',date:'2026-12-11',productId:'p2',qty:2}).ok,true);
 assert.deepEqual(data.Entries[1].slice(3,8),['p2',2,300,250,330]);
 assert.equal(api({action:'updateEntry',id:'legacy',date:'2026-12-10',productId:'p1',qty:1}).ok,true);
 assert.deepEqual(data.Entries[2].slice(5,8),[500,450,550]);
 const before=JSON.stringify(data);
 for(const patch of [{qty:0},{qty:1.5},{date:'2026-02-30'},{productId:'gone'},{productId:'missing'},{id:'missing'}])assert.equal(api({action:'updateEntry',id:'saved',date:'2026-12-11',productId:'p1',qty:2,...patch}).ok,false);
 assert.equal(JSON.stringify(data),before);
 api({action:'deleteEntry',id:'saved'});assert.equal(api({action:'updateEntry',id:'saved',date:'2026-12-11',productId:'p1',qty:2}).ok,false);
 assert.equal(api({action:'dailySummary',date:'2026-12-10',workerId:'w1'}).data.totals.reportTotal,550);
 verifyUnpricedCoffee();
 console.log('PASS backend: stored/current/formatted/zero prices, owner/staff, detail/group/day/month totals, edit persistence, product switch, invalid/deleted edits');
}
async function verifyBrowser(){
 const {api,data}=fixture();
 const server=http.createServer((req,res)=>{const path=req.url==='/'?'index.html':req.url.split('?')[0].slice(1);try{const text=fs.readFileSync(path);res.setHeader('Content-Type',path.endsWith('.js')?'application/javascript':path.endsWith('.css')?'text/css':'text/html');res.end(text)}catch{res.statusCode=404;res.end()}});
 await new Promise(r=>server.listen(8126,'127.0.0.1',r));
 let browser;
 try{
  const {chromium}=require('playwright');browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});const page=await browser.newPage({viewport:{width:390,height:844}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://script.google.com/**',async route=>{const req=route.request().postDataJSON();await route.fulfill({json:api(req)})});
  await page.addInitScript(()=>localStorage.setItem('sidejobAccessKey','test-only'));
  await page.goto('http://127.0.0.1:8126');await page.waitForSelector('[data-add-product]');
  await page.click('[data-tab="daily"]');await page.fill('#dailyDate','2026-12-10');await page.click('#loadDaily');
  await page.waitForFunction(()=>document.querySelector('#dailyReportTotal').textContent==='2,290원');
  await page.click('[data-edit-entry="saved"]');assert.equal(await page.inputValue('#entryDate'),'2026-12-10');await page.fill('#entryQty','4');await page.click('#saveEntryEdit');
  await page.waitForFunction(()=>!document.querySelector('#entryModal.open'));await page.waitForFunction(()=>document.querySelector('#dailyReportTotal').textContent==='2,730원');assert.equal(data.Entries[1][4],4);assert.equal(data.Entries[1][5],200);
  await page.click('[data-tab="monthly"]');await page.fill('#monthlyMonth','2026-12');await page.click('#loadMonthly');await page.waitForFunction(()=>document.querySelector('#monthlyReportTotal').textContent==='2,730원');
  await page.click('[data-edit-entry="saved"]');await page.fill('#entryDate','2026-12-11');await page.selectOption('#entryProduct','p2');await page.fill('#entryQty','2');await page.click('#saveEntryEdit');await page.waitForFunction(()=>!document.querySelector('#entryModal.open'));await page.waitForFunction(()=>document.querySelector('#monthlyReportTotal').textContent==='2,510원');
  await page.reload();await page.waitForSelector('[data-add-product]');await page.click('[data-tab="monthly"]');await page.fill('#monthlyMonth','2026-12');await page.click('#loadMonthly');await page.waitForFunction(()=>document.querySelector('#monthlyReportTotal').textContent==='2,510원');await page.click('[data-edit-entry="saved"]');assert.equal(await page.inputValue('#entryDate'),'2026-12-11');assert.equal(await page.inputValue('#entryProduct'),'p2');assert.equal(await page.inputValue('#entryQty'),'2');assert.deepEqual(errors,[]);
  await page.click('#closeEntryModal');
  data.Products.push(['coffee','커피잔키링',200,true]);
  data.Entries.push(['coffee-entry','2026-11-29','w1','coffee',10,0,0,0,'2026-11-29T03:00:00Z',true,'']);
  await page.reload();await page.waitForSelector('[data-add-product]');await page.click('[data-tab="monthly"]');await page.fill('#monthlyMonth','2026-11');await page.click('#loadMonthly');
  await page.waitForFunction(()=>document.querySelector('#monthlyReportTotal').textContent==='2,200원');
  const coffee=page.locator('#monthlyDetails tbody tr').filter({hasText:'커피잔키링'});
  assert.match(await coffee.textContent(),/150원/);assert.match(await coffee.textContent(),/1,500원/);assert.match(await coffee.textContent(),/2,200원/);
  await coffee.locator('[data-edit-entry]').click();await page.fill('#entryQty','12');await page.click('#saveEntryEdit');
  await page.waitForFunction(()=>document.querySelector('#monthlyReportTotal').textContent==='2,640원');
  assert.deepEqual(data.Entries.at(-1).slice(5,8),[200,150,220]);
  console.log('PASS browser coffee: monthly detail shows resolved unit/amount, monthly total agrees, edit saves resolved prices');
  console.log('PASS browser: daily/monthly edit buttons, original date, quantity preserves price, product changes price, date move, save and reload persistence, totals, no JS errors');
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
}
if(require.main===module){verifyBackend();if(!process.argv.includes('--backend'))verifyBrowser().catch(e=>{console.error(e);process.exitCode=1})}
module.exports={fixture};
