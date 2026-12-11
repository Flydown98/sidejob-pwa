const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const {fixture}=require('./entry-prices.cjs');
function backend(){
 const {api,data}=fixture();const date='2026-12-10';
 const defaultStatus={date,delivery:false,visit:false};
 assert.deepEqual(api({action:'getDailyStatus',date}),{ok:true,data:defaultStatus});
 data.Settings.push(['unrelated-setting','keep me','old']);
 const beforeEntries=JSON.stringify(data.Entries);
 assert.equal(api({action:'saveDailyStatus',date,delivery:true,visit:false}).ok,true);
 assert.deepEqual(api({action:'getDailyStatus',date}).data,{date,delivery:true,visit:false});
 assert.equal(api({action:'saveDailyStatus',date,delivery:true,visit:true}).ok,true);
 assert.equal(data.Settings.length,3,'repeated save updates the same day');
 assert.deepEqual(data.Settings[1],['unrelated-setting','keep me','old']);
 assert.equal(api({action:'dailySummary',date,workerId:'w1'}).data.status.visit,true);
 assert.equal(api({action:'monthlySummary',month:'2026-12',workerId:'owner-a'}).data.statuses[date].delivery,true);
 assert.deepEqual(api({action:'monthlySummary',month:'2026-11'}).data.statuses,{});
 const noEntries='2026-12-15';api({action:'saveDailyStatus',date:noEntries,delivery:false,visit:true});
 assert.equal(api({action:'monthlySummary',month:'2026-12'}).data.statuses[noEntries].visit,true);
 assert.equal(api({action:'saveDailyStatus',date,delivery:false,visit:false}).ok,true);
 assert.deepEqual(api({action:'getDailyStatus',date}).data,defaultStatus);
 const settingsBefore=JSON.stringify(data.Settings);
 for(const invalid of ['2026-02-30','2026-13-01','2026-1-01','',null]){
  assert.equal(api({action:'getDailyStatus',date:invalid}).ok,false);
  assert.equal(api({action:'saveDailyStatus',date:invalid,delivery:true,visit:true}).ok,false);
 }
 assert.equal(api({action:'saveDailyStatus',date,delivery:'false',visit:true}).ok,false);
 assert.equal(api({action:'saveDailyStatus',date,delivery:true,visit:true,accessKey:'wrong'}).ok,false);
 assert.equal(JSON.stringify(data.Settings),settingsBefore);assert.equal(JSON.stringify(data.Entries),beforeEntries);
 delete data.Settings;
 assert.equal(api({action:'saveDailyStatus',date,delivery:true,visit:false}).ok,true,'create missing settings sheet without setupSystem');
 assert.equal(api({action:'getDailyStatus',date}).data.delivery,true);
 assert.equal(api({action:'updateWorker',id:'owner-a',name:'새 주인장'}).ok,true);
 assert.equal(api({action:'bootstrap'}).data.workers.find(w=>w.id==='owner-a').name,'새 주인장');
 assert.equal(api({action:'updateWorker',id:'w1',name:'새 주인장'}).ok,false);
 assert.equal(api({action:'updateWorker',id:'missing',name:'다른 이름'}).ok,false);
 assert.equal(api({action:'updateWorker',id:'w1',name:' '}).ok,false);
 const handlers=[...fs.readFileSync('apps-script/Code.gs','utf8').matchAll(/case '([^']+)'/g)].map(m=>m[1]);
 const requests=[...fs.readFileSync('app.js','utf8').matchAll(/api\('([^']+)'/g)].map(m=>m[1]);
 for(const action of [...requests,'addProduct','updateProduct'])assert(handlers.includes(action),`UI action ${action} has no server handler`);
 console.log('PASS daily-status backend: defaults, save/update/clear, per-day/month/worker results, no-entry days, persistence, validation/auth, missing sheet, unrelated data preserved; worker rename; all UI actions have routes');
}
async function browserTest(){
 const {api}=fixture();const failures=[];
 const server=http.createServer((req,res)=>{const path=req.url==='/'?'index.html':req.url.split('?')[0].slice(1);try{const content=fs.readFileSync(path);res.setHeader('Content-Type',path.endsWith('.js')?'application/javascript':path.endsWith('.css')?'text/css':'text/html');res.end(content)}catch{res.statusCode=404;res.end()}});
 await new Promise(r=>server.listen(8127,'127.0.0.1',r));let browser;
 try{
  const {chromium}=require('playwright');browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
  const page=await browser.newPage({viewport:{width:390,height:844}});page.on('pageerror',e=>failures.push(e.message));
  await page.route('https://script.google.com/**',async route=>{const req=route.request().postDataJSON();const json=api(req);if(!json.ok)failures.push(json.error);await route.fulfill({json})});
  await page.addInitScript(()=>localStorage.setItem('sidejobAccessKey','test-only'));
  await page.goto('http://127.0.0.1:8127');await page.waitForSelector('[data-add-product]');
  const date=await page.inputValue('#workDate');
  const save=page.waitForResponse(r=>r.request().postDataJSON()?.action==='saveDailyStatus');await page.check('#workDelivery');await save;
  await page.reload();await page.waitForFunction(()=>document.querySelector('#workDelivery').checked);
  await page.click('[data-tab="daily"]');await page.click('#loadDaily');await page.waitForFunction(()=>document.querySelector('#dailyDelivery').checked);
  const saveVisit=page.waitForResponse(r=>r.request().postDataJSON()?.action==='saveDailyStatus');await page.check('#dailyVisit');await saveVisit;
  await page.click('[data-tab="monthly"]');await page.click('#loadMonthly');await page.locator(`[data-calendar-date="${date}"] .day-status-badges`).waitFor();
  const badges=page.locator(`[data-calendar-date="${date}"] .day-status-badges`);assert.equal(await badges.textContent(),'택배방문');
  await page.selectOption('#monthlyWorker','w1');await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('조회 완료'));
  assert.equal(await badges.textContent(),'택배방문');
  await page.click('[data-tab="daily"]');const clear=page.waitForResponse(r=>r.request().postDataJSON()?.action==='saveDailyStatus');await page.uncheck('#dailyDelivery');await clear;
  await page.reload();await page.waitForSelector('[data-add-product]');await page.waitForFunction(()=>document.querySelector('#workVisit').checked);assert.equal(await page.isChecked('#workDelivery'),false);
  const login=await browser.newPage();
  await login.route('https://script.google.com/**',async route=>{await route.fulfill({json:api(route.request().postDataJSON())})});
  await login.goto('http://127.0.0.1:8127');await login.locator('#authModal.open').waitFor();await login.fill('#accessKey','test-only');await login.click('#saveAccessKey');
  await login.waitForFunction(()=>document.querySelector('#workVisit').checked);await login.close();
  assert.deepEqual(failures,[]);
  console.log('PASS daily-status browser: actual API routes on startup, work checkbox save/reload, daily checkbox synchronization, monthly calendar badges and worker filter, clearing persists, no unknown-action/JS errors');
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
}
backend();if(!process.argv.includes('--backend'))browserTest().catch(e=>{console.error(e);process.exitCode=1});
