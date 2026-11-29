// Real frontend with a mock API: never writes to the production database.
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {chromium}=require('playwright');
const fs=require('node:fs');
async function main(){
 const server=spawn('python3',['-m','http.server','8124','--bind','127.0.0.1'],{stdio:'ignore'});
 let browser;
 try{
  for(let i=0;i<30;i++){try{if((await fetch('http://127.0.0.1:8124')).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
  browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
  const names=['아주 긴 품목명 블루메모리 대형 특별 주문 제작 상품 옵션 포함 전체 이름 확인','NoSpacesProductNameABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.repeat(3),'짧은 품목'];
  const products=names.map((name,i)=>({id:'p'+i,name,active:true,ownerPrice:200,...(i===0?{imageData:'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCABIAEgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD12iiivRAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooA//9k='}:{})}));
  const entries=products.map((p,i)=>({id:'e'+i,productId:p.id,productName:p.name,date:'2026-11-29',createdAtLabel:'12:00',workerName:'작업자',qty:1,payoutUnit:150,payoutTotal:150,reportTotal:220}));
  const totals={qty:3,ownerTotal:600,workerPayoutTotal:450,reportTotal:660};
  fs.mkdirSync('/tmp/sidejob-qa',{recursive:true});
  for(const width of [320,390,768,1440]){
   const page=await browser.newPage({viewport:{width,height:1000},serviceWorkers:'block'});const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.route('https://script.google.com/**',async route=>{const req=route.request().postDataJSON();const data=req.action==='bootstrap'?{products,workers:[{id:'w1',name:'작업자',role:'worker'}]}:req.action==='getDailyStatus'?{}:{totals,entries,byProduct:entries,byWorker:[],byDate:[]};await route.fulfill({json:{ok:true,data}})});
   await page.addInitScript(()=>localStorage.setItem('sidejobAccessKey','test-only'));
   await page.goto('http://127.0.0.1:8124');await page.waitForSelector('[data-add-product]');
   async function readable(selector){
    const values=await page.locator(selector).evaluateAll(els=>els.map(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);const range=document.createRange();range.selectNodeContents(el);const rects=[...range.getClientRects()];return {text:el.textContent,wrap:s.whiteSpace,overflow:el.scrollWidth>el.clientWidth+1,clipped:rects.some(x=>x.left<r.left-1||x.right>r.right+1||x.bottom>r.bottom+1)}}));
    assert.equal(values.length,3,selector);values.forEach((v,i)=>{assert.equal(v.text,names[i]);assert.equal(v.wrap,'normal');assert.equal(v.overflow,false,selector);assert.equal(v.clipped,false,selector)});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'page horizontal overflow');
   }
   await readable('#productButtons .product-name');
   for(const p of products)await page.click(`[data-add-product="${p.id}"]`);
   await readable('#draftEntries .product-name');
   await page.click('[data-tab="products"]');await readable('#productList .product-name');await page.screenshot({path:`/tmp/sidejob-qa/products-${width}.png`,fullPage:true});
   await page.click('[data-tab="daily"]');await page.evaluate(()=>loadDaily());await readable('#productSummary .product-name');await readable('#dailyDetails .product-name');
   await page.click('[data-edit-entry="e1"]');assert.equal(await page.locator('#entryProductName').textContent(),names[1]);await page.selectOption('#entryProduct','p0');assert.equal(await page.locator('#entryProductName').textContent(),names[0]);await page.click('#closeEntryModal');
   await page.click('[data-tab="monthly"]');await page.evaluate(()=>loadMonthly());await readable('#monthlyDetails .product-name');await page.screenshot({path:`/tmp/sidejob-qa/monthly-${width}.png`,fullPage:true});
   assert.deepEqual(errors,[]);console.log(`PASS ${width}px: buttons, draft, DB, daily summary/details, monthly details, selection preview, no horizontal overflow`);await page.close();
  }
 }finally{if(browser)await browser.close();server.kill()}
}
main().catch(e=>{console.error(e);process.exitCode=1});
