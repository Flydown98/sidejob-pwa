const SHEETS={PRODUCTS:'Products',WORKERS:'Workers',ENTRIES:'Entries',SETTINGS:'Settings'};

/**
 * 최초 1회 실행: DB 스프레드시트/백업 폴더/주인장 A/샘플 품목을 생성합니다.
 * 실행 후 로그에 출력되는 WEB_APP_ACCESS_KEY를 안전하게 보관하세요.
 */
function setupSystem(){
  const props=PropertiesService.getScriptProperties();
  let ssId=props.getProperty('DB_SPREADSHEET_ID');
  let folderId=props.getProperty('BACKUP_FOLDER_ID');
  let ss;
  if(!ssId){
    ss=SpreadsheetApp.create('부업_작업정산_DB');
    ssId=ss.getId();props.setProperty('DB_SPREADSHEET_ID',ssId);
    ss.getSheets()[0].setName(SHEETS.PRODUCTS);
  }else{
    ss=SpreadsheetApp.openById(ssId);
  }
  ensureSheet_(ss,SHEETS.PRODUCTS,['id','name','ownerPrice','active','createdAt','updatedAt','imageData']);
  ensureSheet_(ss,SHEETS.WORKERS,['id','name','role','active','createdAt','updatedAt']);
  ensureSheet_(ss,SHEETS.ENTRIES,['id','date','workerId','productId','qty','ownerPriceSnapshot','workerPriceSnapshot','reportPriceSnapshot','createdAt','active','deletedAt']);
  ensureSheet_(ss,SHEETS.SETTINGS,['key','value','updatedAt']);
  const workers=readObjects_(SHEETS.WORKERS,true);
  if(!workers.some(x=>String(x.id)==='owner-a')){
    appendObject_(ss.getSheetByName(SHEETS.WORKERS),['id','name','role','active','createdAt','updatedAt'],{id:'owner-a',name:'A',role:'owner',active:true,createdAt:new Date(),updatedAt:new Date()});
  }
  if(readObjects_(SHEETS.PRODUCTS).length===0){
    appendObject_(ss.getSheetByName(SHEETS.PRODUCTS),['id','name','ownerPrice','active','createdAt','updatedAt','imageData'],{id:Utilities.getUuid(),name:'블루메모리',ownerPrice:200,active:true,createdAt:new Date(),updatedAt:new Date()});
  }
  if(!folderId){const f=DriveApp.createFolder('부업_작업정산_자동백업');folderId=f.getId();props.setProperty('BACKUP_FOLDER_ID',folderId)}
  if(!props.getProperty('ACCESS_KEY'))props.setProperty('ACCESS_KEY',makeAccessKey_());
  installDailyBackupTrigger();
  Logger.log('DB Spreadsheet: https://docs.google.com/spreadsheets/d/'+ssId);
  Logger.log('Backup Folder ID: '+folderId);
  Logger.log('WEB_APP_ACCESS_KEY: '+props.getProperty('ACCESS_KEY'));
  return {spreadsheetId:ssId,backupFolderId:folderId,accessKey:props.getProperty('ACCESS_KEY')};
}

function doGet(){return json_({ok:true,data:{service:'sidejob-settlement-api',status:'ready',version:'v18'}})}
function doPost(e){
  try{
    const req=JSON.parse(e.postData?.contents||'{}');
    verifyAccess_(req.accessKey);
    // Serialize sheet mutations, including last-row selection and snapshot writes.
    const writes=['addEntries','updateEntry','deleteEntry','addProduct','updateProduct','deleteProduct','addWorker','updateWorker','deleteWorker'];
    const lock=writes.includes(req.action)?LockService.getScriptLock():null;
    if(lock)lock.waitLock(30000);
    let data;
    try{
      data=route_(req.action,req);
      if(lock)SpreadsheetApp.flush();
    }finally{if(lock)lock.releaseLock()}
    return json_({ok:true,data});
  }catch(err){return json_({ok:false,error:String(err&&err.message?err.message:err)})}
}

function route_(action,r){
  switch(action){
    case 'bootstrap': return bootstrap_();
    case 'addProduct': return saveProduct_(null,r.name,r.ownerPrice,r.imageData);
    case 'updateProduct': return saveProduct_(r.id,r.name,r.ownerPrice,r.imageData);
    case 'deleteProduct': return softDelete_(SHEETS.PRODUCTS,r.id);
    case 'addWorker': return addWorker_(r.name);
    case 'updateWorker': return updateWorker_(r.id,r.name);
    case 'deleteWorker': return deleteWorker_(r.id);
    case 'addEntries': return addEntries_(r.entries||[]);
    case 'deleteEntry': return deleteEntry_(r.id);
    case 'updateEntry': return updateEntry_(r.id,r.date,r.productId,r.qty);
    case 'getDailyStatus': return getDailyStatus_(r.date);
    case 'saveDailyStatus': return saveDailyStatus_(r.date,r.delivery,r.visit);
    case 'dailySummary': return dailySummary_(r.date,r.workerId);
    case 'monthlySummary': return monthlySummary_(r.month,r.workerId);
    case 'backupNow': return backupDatabase_();
    default: throw new Error('알 수 없는 action입니다: '+action);
  }
}

function bootstrap_(){return {products:readObjects_(SHEETS.PRODUCTS).filter(x=>bool_(x.active)),workers:readObjects_(SHEETS.WORKERS).filter(x=>bool_(x.active))}}
function saveProduct_(id,name,ownerPrice,imageData){
  if(imageData!==undefined&&(typeof imageData!=='string'||imageData.length>45000||(imageData&&!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(imageData))))throw new Error('사진 형식 또는 크기가 올바르지 않습니다. 사진을 다시 선택하세요.');
  name=String(name||'').trim();ownerPrice=priceValue_(ownerPrice);
  if(!name)throw new Error('품목명이 필요합니다.');if(!Number.isFinite(ownerPrice)||ownerPrice<0)throw new Error('기준단가가 올바르지 않습니다.');
  const ss=db_(),sh=ss.getSheetByName(SHEETS.PRODUCTS),rows=readObjects_(SHEETS.PRODUCTS,true);const now=new Date();
  const headers=sh.getRange(1,1,1,sh.getLastColumn()).getValues()[0];if(!headers.includes('imageData'))sh.getRange(1,headers.length+1).setValue('imageData');
  const dup=rows.find(x=>bool_(x.active)&&String(x.name).trim().toLowerCase()===name.toLowerCase()&&String(x.id)!==String(id));if(dup)throw new Error('같은 품목명이 이미 있습니다.');
  if(id){const row=rows.find(x=>String(x.id)===String(id));if(!row)throw new Error('품목을 찾을 수 없습니다.');updateRow_(sh,row._row,{name,ownerPrice,updatedAt:now,...(imageData===undefined?{}:{imageData})});return {id};}
  id=Utilities.getUuid();appendObject_(sh,['id','name','ownerPrice','active','createdAt','updatedAt','imageData'],{id,name,ownerPrice,active:true,createdAt:now,updatedAt:now,imageData:imageData||''});return {id};
}
function addWorker_(name){name=String(name||'').trim();if(!name)throw new Error('작업자 이름이 필요합니다.');const rows=readObjects_(SHEETS.WORKERS,true);if(rows.some(x=>bool_(x.active)&&String(x.name).toLowerCase()===name.toLowerCase()))throw new Error('같은 작업자 이름이 이미 있습니다.');const id=Utilities.getUuid(),now=new Date();appendObject_(db_().getSheetByName(SHEETS.WORKERS),['id','name','role','active','createdAt','updatedAt'],{id,name,role:'worker',active:true,createdAt:now,updatedAt:now});return{id};}
function updateWorker_(id,name){
  id=String(id||'').trim();name=String(name||'').trim();
  if(!name)throw new Error('작업자 이름이 필요합니다.');
  const rows=readObjects_(SHEETS.WORKERS,true),row=rows.find(x=>String(x.id)===id&&bool_(x.active));
  if(!row)throw new Error('작업자를 찾을 수 없습니다.');
  if(rows.some(x=>bool_(x.active)&&String(x.id)!==id&&String(x.name).trim().toLowerCase()===name.toLowerCase()))throw new Error('같은 작업자 이름이 이미 있습니다.');
  updateRow_(db_().getSheetByName(SHEETS.WORKERS),row._row,{name,updatedAt:new Date()});return{id};
}
function deleteWorker_(id){if(id==='owner-a')throw new Error('주인장 A는 삭제할 수 없습니다.');return softDelete_(SHEETS.WORKERS,id)}
function softDelete_(sheetName,id){const sh=db_().getSheetByName(sheetName),rows=readObjects_(sheetName,true),row=rows.find(x=>String(x.id)===String(id));if(!row)throw new Error('대상을 찾을 수 없습니다.');updateRow_(sh,row._row,{active:false,updatedAt:new Date()});return{id}}
function addEntries_(entries){if(!Array.isArray(entries)||!entries.length)throw new Error('저장할 작업내역이 없습니다.');const ss=db_(),sh=ss.getSheetByName(SHEETS.ENTRIES),products=indexBy_(readObjects_(SHEETS.PRODUCTS),'id'),workers=indexBy_(readObjects_(SHEETS.WORKERS),'id'),now=new Date();const rows=[];
  for(const e of entries){const p=products[e.productId],w=workers[e.workerId],q=Number(e.qty);if(!p||!bool_(p.active))throw new Error('유효하지 않은 품목이 포함되어 있습니다.');if(!w||!bool_(w.active))throw new Error('유효하지 않은 작업자가 포함되어 있습니다.');if(!validWorkDate_(e.date))throw new Error('날짜 형식이 올바르지 않습니다.');if(!Number.isSafeInteger(q)||q<=0)throw new Error('수량은 1 이상이어야 합니다.');const owner=priceValue_(p.ownerPrice);if(owner===null)throw new Error('품목 기준단가가 올바르지 않습니다.');const worker=Math.max(0,owner-50),report=Math.round(owner*1.1);rows.push({id:Utilities.getUuid(),date:e.date,workerId:w.id,productId:p.id,qty:q,ownerPriceSnapshot:owner,workerPriceSnapshot:worker,reportPriceSnapshot:report,createdAt:now,active:true,deletedAt:''});}
  const headers=sh.getRange(1,1,1,sh.getLastColumn()).getValues()[0].map(String);
  for(const key of Object.keys(rows[0]))if(!headers.includes(key)){headers.push(key);sh.getRange(1,headers.length).setValue(key)}
  sh.getRange(sh.getLastRow()+1,1,rows.length,headers.length).setValues(rows.map(row=>headers.map(key=>row[key]??'')));return{count:rows.length};
}
function deleteEntry_(id){
  id=String(id||'').trim();if(!id)throw new Error('삭제할 작업내역 ID가 없습니다.');
  const sh=db_().getSheetByName(SHEETS.ENTRIES),rows=readObjects_(SHEETS.ENTRIES,true),row=rows.find(x=>String(x.id)===id);
  if(!row)throw new Error('작업내역을 찾을 수 없습니다.');
  if(!entryIsActive_(row))throw new Error('이미 삭제된 작업내역입니다.');
  updateRow_(sh,row._row,{active:false,deletedAt:new Date()});return{id};
}
// Parse zero separately from blank/invalid cells; resolve unpriced snapshot sets below.
function priceValue_(value){
  if(typeof value!=='number'&&typeof value!=='string')return null;
  if(typeof value==='string'){
    value=value.trim().replace(/원$/, '').trim();
    if(!/^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(value))return null;
    value=value.replace(/,/g,'');
  }
  const n=Number(value);return Number.isFinite(n)&&n>=0?n:null;
}
function entryPrices_(entry,product){
  const savedOwner=priceValue_(entry.ownerPriceSnapshot),savedWorker=priceValue_(entry.workerPriceSnapshot),savedReport=priceValue_(entry.reportPriceSnapshot),currentOwner=priceValue_(product.ownerPrice);
  // A zero placeholder in just one column must not suppress a valid rate.
  const owner=savedOwner>0?savedOwner:(currentOwner??savedOwner);
  if(owner===null)throw new Error('작업내역 '+entry.id+'의 저장 단가와 현재 품목 단가를 확인하세요.');
  return {owner,worker:savedWorker||Math.max(0,owner-50),report:savedReport||Math.round(owner*1.1)};
}
function updateEntry_(id,date,productId,qty){
  id=String(id||'').trim();productId=String(productId||'').trim();qty=Number(qty);
  if(!id)throw new Error('수정할 작업내역 ID가 없습니다.');
  if(!validWorkDate_(date))throw new Error('날짜 형식이 올바르지 않습니다.');
  if(!Number.isSafeInteger(qty)||qty<1)throw new Error('수량은 1 이상의 정수여야 합니다.');
  const sh=db_().getSheetByName(SHEETS.ENTRIES),row=readObjects_(SHEETS.ENTRIES,true).find(x=>String(x.id)===id);
  if(!row)throw new Error('작업내역을 찾을 수 없습니다.');
  if(!entryIsActive_(row))throw new Error('이미 삭제된 작업내역입니다.');
  const product=readObjects_(SHEETS.PRODUCTS).find(x=>String(x.id)===productId),changed=String(row.productId)!==productId;
  if(!productId||(changed&&(!product||!bool_(product.active))))throw new Error('유효하지 않은 품목입니다.');
  const prices=entryPrices_(changed?{id}:row,product||{});
  const headers=sh.getRange(1,1,1,sh.getLastColumn()).getValues()[0].map(String);
  for(const key of ['ownerPriceSnapshot','workerPriceSnapshot','reportPriceSnapshot'])if(!headers.includes(key)){headers.push(key);sh.getRange(1,headers.length).setValue(key)}
  updateRow_(sh,row._row,{date,productId,qty,ownerPriceSnapshot:prices.owner,workerPriceSnapshot:prices.worker,reportPriceSnapshot:prices.report});
  return{id};
}
function validWorkDate_(date){return typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&!isNaN(new Date(date))&&new Date(date).toISOString().slice(0,10)===date}
function requireStatusDate_(date){
  if(!validWorkDate_(date))throw new Error('일자 표시 날짜가 올바르지 않습니다.');
}
function dailyStatuses_(month){
  const statuses={};
  for(const row of readObjects_(SHEETS.SETTINGS)){
    const key=String(row.key||'');if(!key.startsWith('dailyStatus:'))continue;
    const date=key.slice('dailyStatus:'.length);if(month&&date.slice(0,7)!==month)continue;
    requireStatusDate_(date);
    let value;try{value=JSON.parse(row.value)}catch(e){throw new Error(date+' 일자 표시 데이터를 확인하세요.')}
    statuses[date]={date,delivery:bool_(value.delivery),visit:bool_(value.visit)};
  }
  return statuses;
}
function getDailyStatus_(date){
  requireStatusDate_(date);return dailyStatuses_(date.slice(0,7))[date]||{date,delivery:false,visit:false};
}
function saveDailyStatus_(date,delivery,visit){
  requireStatusDate_(date);
  if(typeof delivery!=='boolean'||typeof visit!=='boolean')throw new Error('택배·방문 표시 값이 올바르지 않습니다.');
  const status={date,delivery,visit},key='dailyStatus:'+date,lock=LockService.getScriptLock();
  lock.waitLock(30000);
  try{
    const ss=db_();let sh=ss.getSheetByName(SHEETS.SETTINGS);
    if(!sh)sh=ss.insertSheet(SHEETS.SETTINGS);
    if(sh.getLastRow()===0)sh.appendRow(['key','value','updatedAt']);
    const row=readObjects_(SHEETS.SETTINGS,true).find(x=>String(x.key)===key),patch={key,value:JSON.stringify({delivery,visit}),updatedAt:new Date()};
    if(row)updateRow_(sh,row._row,patch);else appendObject_(sh,sh.getRange(1,1,1,sh.getLastColumn()).getValues()[0].map(String),patch);
    SpreadsheetApp.flush();return status;
  }finally{lock.releaseLock()}
}
function dailySummary_(date,workerId){
  if(!validWorkDate_(date))throw new Error('조회 날짜가 필요합니다.');
  const products=indexBy_(readObjects_(SHEETS.PRODUCTS),'id'),workers=indexBy_(readObjects_(SHEETS.WORKERS),'id');
  const entries=readObjects_(SHEETS.ENTRIES).filter(x=>entryIsActive_(x)&&normalizeDate_(x.date)===date&&(!workerId||String(x.workerId)===String(workerId)));
  let ownerTotal=0,workerPayoutTotal=0,reportTotal=0;const bw={},bp={},detail=[];
  for(const e of entries){
    const p=products[e.productId]||{name:'삭제된 품목'},w=workers[e.workerId]||{id:e.workerId,name:'삭제된 작업자',role:'worker'},q=Number(e.qty)||0;
    const {owner:op,worker:wp,report:rp}=entryPrices_(e,p),isOwner=w.role==='owner';
    const ownerAmt=op*q,workerAmt=isOwner?0:wp*q,reportAmt=(isOwner?op:rp)*q,payoutUnit=isOwner?op:wp,payoutTotal=payoutUnit*q;
    ownerTotal+=ownerAmt;workerPayoutTotal+=workerAmt;reportTotal+=reportAmt;
    if(!bw[w.id])bw[w.id]={workerId:w.id,workerName:w.name,role:w.role,qty:0,ownerTotal:0,workerPayout:0,reportTotal:0};
    bw[w.id].qty+=q;bw[w.id].ownerTotal+=ownerAmt;bw[w.id].workerPayout+=workerAmt;bw[w.id].reportTotal+=reportAmt;
    const pk=e.productId+'|'+op+'|'+wp+'|'+rp;
    if(!bp[pk])bp[pk]={productId:e.productId,productName:p.name,imageData:p.imageData||'',qty:0,ownerPrice:op,workerPrice:wp,reportPrice:rp,ownerTotal:0,workerPayout:0,reportTotal:0};
    bp[pk].qty+=q;bp[pk].ownerTotal+=ownerAmt;bp[pk].workerPayout+=workerAmt;bp[pk].reportTotal+=reportAmt;
    detail.push({id:e.id,workerId:e.workerId,ownerPrice:op,workerPrice:wp,reportPrice:rp,currentOwnerPrice:priceValue_(p.ownerPrice),date:normalizeDate_(e.date),createdAtLabel:formatDateTime_(e.createdAt),workerName:w.name,role:w.role,productName:p.name,productId:e.productId,imageData:p.imageData||'',qty:q,payoutUnit,payoutTotal,reportTotal:reportAmt});
  }
  return{date,status:getDailyStatus_(date),workerId:workerId||'',totals:{ownerTotal,workerPayoutTotal,reportTotal},byWorker:Object.values(bw),byProduct:Object.values(bp),entries:detail};
}

function monthlySummary_(month,workerId){
  if(!validWorkDate_(month+'-01'))throw new Error('조회 월이 필요합니다.');
  const products=indexBy_(readObjects_(SHEETS.PRODUCTS),'id'),workers=indexBy_(readObjects_(SHEETS.WORKERS),'id');
  const entries=readObjects_(SHEETS.ENTRIES).filter(x=>entryIsActive_(x)&&normalizeDate_(x.date).slice(0,7)===month&&(!workerId||String(x.workerId)===String(workerId)));
  let qty=0,ownerTotal=0,workerPayoutTotal=0,reportTotal=0;const byDate={},byWorker={},detail=[];
  for(const e of entries){
    const p=products[e.productId]||{name:'삭제된 품목'},w=workers[e.workerId]||{id:e.workerId,name:'삭제된 작업자',role:'worker'},q=Number(e.qty)||0;
    const {owner:op,worker:wp,report:rp}=entryPrices_(e,p),isOwner=w.role==='owner';
    const ownerAmt=op*q,workerAmt=isOwner?0:wp*q,reportAmt=(isOwner?op:rp)*q,payoutUnit=isOwner?op:wp,payoutTotal=payoutUnit*q;
    qty+=q;ownerTotal+=ownerAmt;workerPayoutTotal+=workerAmt;reportTotal+=reportAmt;
    const d=normalizeDate_(e.date);if(!byDate[d])byDate[d]={date:d,qty:0,ownerTotal:0,workerPayoutTotal:0,reportTotal:0};
    byDate[d].qty+=q;byDate[d].ownerTotal+=ownerAmt;byDate[d].workerPayoutTotal+=workerAmt;byDate[d].reportTotal+=reportAmt;
    if(!byWorker[w.id])byWorker[w.id]={workerId:w.id,workerName:w.name,role:w.role,qty:0,ownerTotal:0,workerPayout:0,reportTotal:0};
    byWorker[w.id].qty+=q;byWorker[w.id].ownerTotal+=ownerAmt;byWorker[w.id].workerPayout+=workerAmt;byWorker[w.id].reportTotal+=reportAmt;
    detail.push({id:e.id,workerId:e.workerId,ownerPrice:op,workerPrice:wp,reportPrice:rp,currentOwnerPrice:priceValue_(p.ownerPrice),date:d,workerName:w.name,role:w.role,productName:p.name,productId:e.productId,imageData:p.imageData||'',qty:q,payoutUnit,payoutTotal,reportTotal:reportAmt});
  }
  return{month,statuses:dailyStatuses_(month),workerId:workerId||'',totals:{qty,ownerTotal,workerPayoutTotal,reportTotal},byDate:Object.values(byDate).sort((a,b)=>a.date.localeCompare(b.date)),byWorker:Object.values(byWorker).sort((a,b)=>String(a.workerName).localeCompare(String(b.workerName),'ko')),entries:detail.sort((a,b)=>a.date.localeCompare(b.date))};
}

function installDailyBackupTrigger(){ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='scheduledBackup').forEach(t=>ScriptApp.deleteTrigger(t));ScriptApp.newTrigger('scheduledBackup').timeBased().everyDays(1).atHour(3).create()}
function scheduledBackup(){backupDatabase_()}
function backupDatabase_(){const props=PropertiesService.getScriptProperties(),ss=db_(),folderId=props.getProperty('BACKUP_FOLDER_ID');if(!folderId)throw new Error('백업 폴더가 설정되지 않았습니다. setupSystem()을 먼저 실행하세요.');const folder=DriveApp.getFolderById(folderId),stamp=Utilities.formatDate(new Date(),Session.getScriptTimeZone()||'Asia/Seoul','yyyyMMdd_HHmmss');const snapshot={version:1,createdAt:new Date().toISOString(),products:readObjects_(SHEETS.PRODUCTS),workers:readObjects_(SHEETS.WORKERS),entries:readObjects_(SHEETS.ENTRIES),settings:readObjects_(SHEETS.SETTINGS)};const file=folder.createFile(`부업정산_backup_${stamp}.json`,JSON.stringify(snapshot,null,2),MimeType.PLAIN_TEXT);return{fileName:file.getName(),fileId:file.getId()}}

function db_(){const id=PropertiesService.getScriptProperties().getProperty('DB_SPREADSHEET_ID');if(!id)throw new Error('DB가 없습니다. Apps Script에서 setupSystem()을 먼저 실행하세요.');return SpreadsheetApp.openById(id)}
function ensureSheet_(ss,name,headers){let sh=ss.getSheetByName(name);if(!sh)sh=ss.insertSheet(name);if(sh.getLastRow()===0)sh.appendRow(headers);else sh.getRange(1,1,1,headers.length).setValues([headers]);sh.setFrozenRows(1);return sh}
function readObjects_(sheetName,withRow){const sh=db_().getSheetByName(sheetName);if(!sh||sh.getLastRow()<2)return[];const values=sh.getDataRange().getValues(),h=values[0].map(String);return values.slice(1).map((r,i)=>{const o={};h.forEach((k,j)=>o[k]=r[j]);if(withRow)o._row=i+2;return o})}
function appendObject_(sh,headers,obj){sh.appendRow(headers.map(h=>obj[h]??''))}
function updateRow_(sh,rowNum,patch){const h=sh.getRange(1,1,1,sh.getLastColumn()).getValues()[0].map(String);Object.entries(patch).forEach(([k,v])=>{const idx=h.indexOf(k);if(idx>=0)sh.getRange(rowNum,idx+1).setValue(v)})}
function indexBy_(arr,key){return arr.reduce((m,x)=>(m[x[key]]=x,m),{})}
function bool_(v){return v===true||String(v).toLowerCase()==='true'||v===1||v==='1'}
function entryIsActive_(x){return !x.deletedAt&&!['false','0'].includes(String(x.active).trim().toLowerCase())}
function verifyAccess_(key){const expected=PropertiesService.getScriptProperties().getProperty('ACCESS_KEY');if(!expected)throw new Error('접속키가 없습니다. setupSystem()을 실행하세요.');if(String(key||'')!==expected)throw new Error('접속키 인증에 실패했습니다.')}
function makeAccessKey_(){return Utilities.getUuid().replace(/-/g,'')+Utilities.getUuid().replace(/-/g,'').slice(0,12)}

function normalizeDate_(v){
  if(v instanceof Date && !isNaN(v)){
    return Utilities.formatDate(v,Session.getScriptTimeZone()||'Asia/Seoul','yyyy-MM-dd');
  }
  const s=String(v||'').trim();
  if(/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d=new Date(v);
  if(!isNaN(d)) return Utilities.formatDate(d,Session.getScriptTimeZone()||'Asia/Seoul','yyyy-MM-dd');
  return s;
}

function formatDateTime_(v){try{return Utilities.formatDate(new Date(v),Session.getScriptTimeZone()||'Asia/Seoul','HH:mm:ss')}catch(e){return''}}
function json_(obj){return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON)}
