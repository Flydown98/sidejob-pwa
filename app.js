const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const state={products:[],workers:[],draft:[],dailyData:null,monthlyData:null,accessKey:localStorage.getItem('sidejobAccessKey')||'',installPrompt:null};
const won=n=>`${Math.round(Number(n)||0).toLocaleString('ko-KR')}원`;
const today=()=>new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
const calcPrices=p=>{const owner=Number(String(p.ownerPrice??'').trim().replace(/원$/, '').replace(/,/g,''));return {owner,worker:Math.max(0,owner-50),report:Math.round(owner*1.1)}};
let toastTimer;
function toast(msg){const el=$('#toast');el.textContent=msg;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),2200)}
function setStatus(text,type=''){const el=$('#status');el.textContent=text;el.className=`status ${type}`}
function apiUrl(){return (window.APP_CONFIG?.API_URL||'').trim()}
async function api(action,payload={}){
  if(!apiUrl()||apiUrl().includes('PASTE_')) throw new Error('config.js에 Apps Script URL을 입력하세요.');
  const r=await fetch(apiUrl(),{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action,accessKey:state.accessKey,...payload}),redirect:'follow'});
  const data=await r.json();if(!data.ok)throw new Error(data.error||'요청 실패');return data.data;
}
async function init(){
  $('#workDate').value=today();$('#dailyDate').value=today();$('#monthlyMonth').value=today().slice(0,7);bind();
  if(!state.accessKey){$('#authModal').classList.add('open');return}await refreshAll();await loadWorkDayStatus();
}
async function refreshAll(){
  try{setStatus('동기화 중');const data=await api('bootstrap');const normalizeId=x=>({...x,id:String(x.id)});
    state.products=(data.products||[]).map(normalizeId);state.workers=(data.workers||[]).map(normalizeId);renderAll();setStatus('연결됨','ok');return true}
  catch(e){setStatus('연결 실패','bad');toast(e.message);if(/접속키|인증/.test(e.message))$('#authModal').classList.add('open')}
}
function renderAll(){renderWorkerSelects();renderProductButtons();renderDraft();renderProductList();renderWorkerList()}
function workerOptions(includeAll=false){const active=state.workers.filter(w=>w.active!==false);return (includeAll?'<option value="">전체 작업자</option>':'')+active.map(w=>`<option value="${esc(w.id)}">${esc(w.name)}${w.role==='owner'?' (주인장)':''}</option>`).join('')}
function renderWorkerSelects(){
  const current=$('#workerSelect').value,m=$('#monthlyWorker').value,d=$('#dailyWorker').value;
  $('#workerSelect').innerHTML=workerOptions(false);$('#monthlyWorker').innerHTML=workerOptions(true);$('#dailyWorker').innerHTML=workerOptions(true);
  if(current&&state.workers.some(w=>String(w.id)===String(current)))$('#workerSelect').value=current;if(m&&state.workers.some(w=>String(w.id)===String(m)))$('#monthlyWorker').value=m;if(d&&state.workers.some(w=>String(w.id)===String(d)))$('#dailyWorker').value=d;
}
function filteredProducts(q){q=(q||'').trim().toLowerCase();return state.products.filter(p=>p.active!==false&&(!q||String(p.name).toLowerCase().includes(q)))}
function renderProductButtons(){const items=filteredProducts($('#productSearch').value);$('#productButtons').innerHTML=items.length?items.map(p=>{const c=calcPrices(p);return `<button class="product-btn" data-add-product="${esc(p.id)}">${productPhoto(p,false)}<strong class="product-name">${esc(p.name)}</strong><small>기준 ${won(c.owner)} · 직원 ${won(c.worker)} · 보고 ${won(c.report)}</small></button>`}).join(''):'<div class="empty">검색 결과가 없습니다.</div>'}
function addDraft(productId){const workerId=$('#workerSelect').value,date=$('#workDate').value;if(!workerId||!date)return toast('날짜와 작업자를 선택하세요.');const existing=state.draft.find(x=>x.productId===productId&&x.workerId===workerId&&x.date===date);if(existing)existing.qty++;else state.draft.push({productId,workerId,date,qty:1});renderDraft()}
function draftTotals(){let owner=0,worker=0,report=0;for(const d of state.draft){const p=state.products.find(x=>x.id===d.productId),w=state.workers.find(x=>x.id===d.workerId);if(!p||!w)continue;const c=calcPrices(p),q=Number(d.qty)||0,isOwner=w.role==='owner';owner+=c.owner*q;if(isOwner)report+=c.owner*q;else{worker+=c.worker*q;report+=c.report*q}}return{owner,worker,report}}
function renderDraft(){
  $('#draftEntries').innerHTML=state.draft.length?state.draft.map((d,i)=>{const p=state.products.find(x=>x.id===d.productId),w=state.workers.find(x=>x.id===d.workerId),c=p?calcPrices(p):{owner:0,worker:0},unit=w?.role==='owner'?c.owner:c.worker;return `<div class="entry"><div>${productPhoto(p)}<strong class="product-name">${esc(p?.name||'삭제된 품목')}</strong><div class="meta">${esc(d.date)}</div></div><div class="worker"><span class="pill">${esc(w?.name||'작업자')}</span></div><div class="qty-control"><button data-qty="${i}" data-delta="-1">−</button><input data-qty-input="${i}" type="number" min="1" value="${d.qty||''}"><button data-qty="${i}" data-delta="1">+</button></div><div class="remove"><button class="btn danger small" data-remove="${i}">삭제</button><div class="meta amount">${won(unit*(Number(d.qty)||0))}</div></div></div>`}).join(''):'<div class="empty">품목 버튼을 눌러 작업수량을 추가하세요.</div>';
  renderDraftTotals();
}
function renderDraftTotals(){
  const t=draftTotals();$('#draftOwnerTotal').textContent=won(t.owner);$('#draftWorkerTotal').textContent=won(t.worker);$('#draftReportTotal').textContent=won(t.report);
}
function renderProductList(){const items=filteredProducts($('#dbSearch').value||'');$('#productList').innerHTML=items.length?items.map(p=>{const c=calcPrices(p);return `<div class="entry product-db-entry"><div>${productPhoto(p)}<strong class="product-name">${esc(p.name)}</strong><div class="meta">기준 ${won(c.owner)} · 직원 ${won(c.worker)} · 보고 ${won(c.report)}</div></div><div class="row-actions"><button class="btn soft small" data-edit-product="${esc(p.id)}">수정</button> <button class="btn danger small" data-delete-product="${esc(p.id)}">삭제</button></div></div>`}).join(''):'<div class="empty">등록된 품목이 없습니다.</div>'}
function renderWorkerList(){const items=state.workers.filter(w=>w.active!==false);$('#workerList').innerHTML=items.map(w=>`<div class="entry"><div><strong>${esc(w.name)}</strong><div class="meta">${w.role==='owner'?'주인장 · 이름 변경 가능 · 삭제 불가':'직원 · 기준단가 - 50원 지급 · 보고 기준단가 +10%'}</div></div><div></div><div></div><div class="row-actions"><button class="btn soft small" data-edit-worker="${esc(w.id)}">이름수정</button>${w.role==='owner'?'':`<button class="btn danger small" data-delete-worker="${esc(w.id)}">삭제</button>`}</div></div>`).join('')}

async function loadWorkDayStatus(){
  const date=$('#workDate').value;if(!date)return;
  try{const d=await api('getDailyStatus',{date});if(date!==$('#workDate').value)return;$('#workDelivery').checked=!!d.delivery;$('#workVisit').checked=!!d.visit}catch(e){toast(e.message)}
}
async function saveWorkDayStatus(){
  const date=$('#workDate').value;if(!date)return;
  try{const d=await api('saveDailyStatus',{date,delivery:$('#workDelivery').checked,visit:$('#workVisit').checked});syncStatusControls(d);toast('일자 표시 저장');if(state.monthlyData&&date.startsWith($('#monthlyMonth').value))loadMonthly()}catch(e){toast(e.message)}
}
function syncStatusControls(d){
  if($('#workDate').value===d.date){$('#workDelivery').checked=!!d.delivery;$('#workVisit').checked=!!d.visit}
  if($('#dailyDate').value===d.date){$('#dailyDelivery').checked=!!d.delivery;$('#dailyVisit').checked=!!d.visit}
}
async function saveDailyViewStatus(){
  const date=$('#dailyDate').value;if(!date)return;
  try{const d=await api('saveDailyStatus',{date,delivery:$('#dailyDelivery').checked,visit:$('#dailyVisit').checked});syncStatusControls(d);toast('일자 표시 저장');if(state.monthlyData&&date.slice(0,7)===$('#monthlyMonth').value)loadMonthly()}catch(e){toast(e.message)}
}
const requests={daily:0,monthly:0};
async function refreshReports(message){
  const results=await Promise.all([
    requests.daily?loadDaily():true,
    requests.monthly?loadMonthly():true
  ]);
  toast(results.includes(false)?message+' · 정산을 다시 조회해 주세요.':message);
}
async function loadDaily(){
  const request=++requests.daily;
  $('#dailyDelivery').disabled=$('#dailyVisit').disabled=true;
  const panel=$('#daily');
  panel.setAttribute('aria-busy','true');
  panel.classList.remove('query-error');
  try{
    const date=$('#dailyDate').value,workerId=$('#dailyWorker').value,d=await api('dailySummary',{date,workerId});
    if(request!==requests.daily)return;
    state.dailyData=d;$('#dailyDelivery').checked=!!d.status?.delivery;$('#dailyVisit').checked=!!d.status?.visit;
    $('#dailyOwnerTotal').textContent=won(d.totals.ownerTotal);$('#dailyWorkerTotal').textContent=won(d.totals.workerPayoutTotal);$('#dailyReportTotal').textContent=won(d.totals.reportTotal);
    $('#workerSummary').innerHTML=table(['작업자','구분','수량','기준','직원지급','보고'],d.byWorker.map(x=>[esc(x.workerName),x.role==='owner'?'주인장':'직원',num(x.qty),won(x.ownerTotal),won(x.workerPayout),won(x.reportTotal)]),'worker-summary');
    $('#productSummary').innerHTML=table(['품목','수량','기준단가','직원단가','보고단가','기준금액','직원지급','보고'],d.byProduct.map(x=>[productLabel(x),num(x.qty),won(x.ownerPrice),won(x.workerPrice),won(x.reportPrice),won(x.ownerTotal),won(x.workerPayout),won(x.reportTotal)]),'product-summary');
    $('#dailyDetails').innerHTML=table(['시간','작업자','품목','수량','지급단가','지급금액','보고','관리'],d.entries.map(x=>[esc(x.createdAtLabel),esc(x.workerName),productLabel(x),num(x.qty),won(x.payoutUnit),won(x.payoutTotal),won(x.reportTotal),entryActions(x.id,'daily')]),'daily-detail');toast(`${date} 조회 완료`);
    return true;
  }catch(e){
    if(request!==requests.daily)return;
    panel.classList.add('query-error');
    state.dailyData=null;
    toast(e.message);return false;
  }finally{
    if(request===requests.daily){
      panel.setAttribute('aria-busy','false');
      $('#dailyDelivery').disabled=$('#dailyVisit').disabled=!state.dailyData;
    }
  }
}
async function loadMonthly(){
  const request=++requests.monthly;
  const panel=$('#monthly');
  panel.setAttribute('aria-busy','true');
  panel.classList.remove('query-error');
  try{
    const month=$('#monthlyMonth').value,workerId=$('#monthlyWorker').value,d=await api('monthlySummary',{month,workerId});
    if(request!==requests.monthly)return;
    state.monthlyData=d;
    $('#monthlyQty').textContent=`${num(d.totals.qty)}개`;$('#monthlyOwnerTotal').textContent=won(d.totals.ownerTotal);$('#monthlyWorkerTotal').textContent=won(d.totals.workerPayoutTotal);$('#monthlyReportTotal').textContent=won(d.totals.reportTotal);
    renderCalendar(month,d.byDate||[],d.statuses||{});renderMonthlyPeople(d.byWorker||[],workerId);
    $('#monthlyByDate').innerHTML=table(['날짜','수량','기준금액','직원지급','보고'],(d.byDate||[]).map(x=>[esc(x.date),`${num(x.qty)}개`,won(x.ownerTotal),won(x.workerPayoutTotal),won(x.reportTotal)]),'monthly-date');
    $('#monthlyDetails').innerHTML=table(['날짜','작업자','품목','수량','지급단가','지급금액','보고','관리'],(d.entries||[]).map(x=>[esc(x.date),esc(x.workerName),productLabel(x),num(x.qty),won(x.payoutUnit),won(x.payoutTotal),won(x.reportTotal),entryActions(x.id,'monthly')]),'monthly-detail');
    const selected=state.workers.find(w=>String(w.id)===String(workerId));$('#calendarTitle').textContent=`${month.replace('-','년 ')}월 ${selected?`· ${selected.name}`:'· 전체'}`;toast(`${month} 조회 완료`);
    return true;
  }catch(e){
    if(request!==requests.monthly)return;
    panel.classList.add('query-error');
    state.monthlyData=null;
    toast(e.message);return false;
  }finally{if(request===requests.monthly)panel.setAttribute('aria-busy','false')}
}
function entryActions(id,context){return `<div class="row-actions"><button class="btn soft small" data-edit-entry="${esc(id)}" data-entry-context="${context}">수정</button><button class="btn danger small" data-delete-entry="${esc(id)}" data-delete-context="${context}">삭제</button></div>`}
function renderCalendar(month,byDate,statuses={}){
  const [y,m]=month.split('-').map(Number),first=new Date(y,m-1,1),lastDay=new Date(y,m,0).getDate(),start=first.getDay(),map=Object.fromEntries(byDate.map(x=>[x.date,x]));let html='';
  for(let i=0;i<start;i++)html+='<div class="calendar-day empty-day"></div>';
  for(let day=1;day<=lastDay;day++){const date=`${y}-${String(m).padStart(2,'0')}-${String(day).padStart(2,'0')}`,x=map[date],st=statuses[date]||{},hasStatus=st.delivery||st.visit;html+=`<button class="calendar-day ${x?'has-data':''} ${hasStatus?'has-status':''}" data-calendar-date="${date}"><div class="day-num">${day}</div>${hasStatus?`<div class="day-status-badges">${st.delivery?'<span>택배</span>':''}${st.visit?'<span>방문</span>':''}</div>`:''}${x?`<div class="cal-line cal-qty"><strong>${num(x.qty)}개</strong></div><div class="cal-line cal-owner">기준 ${won(x.ownerTotal)}</div><div class="cal-line cal-worker">지급 ${won(x.workerPayoutTotal)}</div><div class="cal-line cal-report">보고 ${won(x.reportTotal)}</div>`:'<div class="cal-line cal-empty">-</div>'}</button>`}$('#monthlyCalendar').innerHTML=html;
}
function renderMonthlyPeople(items,activeId){
  if(!items.length){$('#monthlyByWorker').innerHTML='<div class="empty">내역이 없습니다.</div>';return}
  $('#monthlyByWorker').innerHTML=items.map(x=>{const receive=x.role==='owner'?x.ownerTotal:x.workerPayout;return `<button class="person-card ${String(activeId)===String(x.workerId)?'active':''}" data-month-worker="${esc(x.workerId)}"><div class="person-head"><span class="person-name">${esc(x.workerName)}</span><span class="pill">${x.role==='owner'?'주인장':'직원'}</span></div><div class="person-stat">${num(x.qty)}개 · 기준 ${won(x.ownerTotal)}</div><div class="person-money">받을 금액 ${won(receive)}</div><div class="person-stat">보고 ${won(x.reportTotal)}</div></button>`}).join('');
}
function table(headers,rows,cls=''){if(!rows.length)return '<div class="empty">내역이 없습니다.</div>';return `<table class="table ${cls}"><thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map((v,i)=>`<td data-label="${esc(headers[i])}">${v}</td>`).join('')}</tr>`).join('')}</tbody></table>`}

function openEntryEdit(id,context){
  const source=context==='daily'?state.dailyData:state.monthlyData,entry=source?.entries?.find(x=>String(x.id)===String(id));if(!entry)return toast('수정할 내역을 찾을 수 없습니다. 다시 조회해주세요.');
  $('#entryId').value=entry.id;$('#entryContext').value=context;$('#entryWorkerName').value=entry.workerName;$('#entryDate').value=entry.date||(context==='daily'?$('#dailyDate').value:'');$('#entryQty').value=entry.qty;
  const active=state.products.filter(p=>p.active!==false);let options=active.map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');if(!active.some(p=>String(p.id)===String(entry.productId)))options=`<option value="${esc(entry.productId)}">${esc(entry.productName)} (기존)</option>`+options;$('#entryProduct').innerHTML=options;$('#entryProduct').value=entry.productId;renderEntryPhoto();$('#entryModal').classList.add('open');
}
async function saveEntryEdit(){
  const id=$('#entryId').value,date=$('#entryDate').value,productId=$('#entryProduct').value,qty=Number($('#entryQty').value),context=$('#entryContext').value;if(!date||!productId||!Number.isSafeInteger(qty)||qty<1)return toast('날짜·품목·수량을 확인하세요.');
  const button=$('#saveEntryEdit');if(button.disabled)return;button.disabled=true;$('#closeEntryModal').disabled=true;
  try{await api('updateEntry',{id,date,productId,qty});$('#entryModal').classList.remove('open');await refreshReports('작업내역 수정 완료')}catch(e){toast(e.message)}finally{button.disabled=false;$('#closeEntryModal').disabled=false}
}

let productImageData='',photoRevision=0;
function openProduct(p){photoRevision++;productImageData=p?.imageData||'';$('#productPhoto').value='';$('#saveProduct').disabled=false;$('#productId').value=p?.id||'';$('#productName').value=p?.name||'';$('#ownerPrice').value=p&&String(p.ownerPrice??'').trim()?calcPrices(p).owner:'';$('#productModalTitle').textContent=p?'품목 수정':'품목 추가';updatePricePreview();renderPhotoPreview();$('#productModal').classList.add('open')}
function updatePricePreview(){const v=Number($('#ownerPrice').value)||0;$('#pricePreview').textContent=v?`주인장 ${won(v)} (수수료 없음) / 직원 지급 ${won(Math.max(0,v-50))} / 직원 보고 ${won(Math.round(v*1.1))}`:''}
function switchTab(id){$$('.tab').forEach(x=>x.classList.toggle('active',x.dataset.tab===id));$$('.panel').forEach(x=>x.classList.toggle('active',x.id===id));window.scrollTo({top:0,behavior:'smooth'})}

function preparePrintData(data,products){
  const productMap=new Map(products.map(p=>[String(p.id),p])),summary=new Map();
  const entries=(data.entries||[]).map(x=>{
    const p=productMap.get(String(x.productId)),raw=x.currentOwnerPrice??p?.ownerPrice??x.ownerPrice;
    const owner=Number(String(raw).trim().replace(/원$/, '').replace(/,/g,'')),valid=raw!==null&&raw!==undefined&&raw!==''&&Number.isFinite(owner)&&owner>=0;
    const c=valid?{owner,worker:Math.max(0,owner-50),report:Math.round(owner*1.1)}:{owner:Number(x.ownerPrice),worker:Number(x.workerPrice),report:Number(x.reportPrice)};
    const q=Number(x.qty)||0,isOwner=x.role==='owner',id=String(x.workerId);
    if(!summary.has(id))summary.set(id,{workerId:x.workerId,workerName:x.workerName,role:x.role,qty:0,ownerTotal:0,workerPayout:0,reportTotal:0});
    const sum=summary.get(id);sum.qty+=q;sum.ownerTotal+=c.owner*q;sum.workerPayout+=isOwner?0:c.worker*q;sum.reportTotal+=(isOwner?c.owner:c.report)*q;
    return {...x,ownerPrice:c.owner,workerPrice:c.worker,reportPrice:c.report};
  });
  return {entries,byWorker:[...summary.values()]};
}
function groupPrintEntries(entries, role, fullRate=false){
  const map=new Map();
  for(const x of entries){
    const unit=role==='owner'||fullRate?Number(x.ownerPrice||0):Number(x.workerPrice||0);
    const k=[x.date,x.productId,unit].join('|');
    if(!map.has(k))map.set(k,{date:x.date,productName:x.productName,qty:0,unit,total:0});
    const g=map.get(k);g.qty+=Number(x.qty)||0;g.total+=unit*(Number(x.qty)||0);
  }
  return [...map.values()].sort((a,b)=>a.date.localeCompare(b.date)||String(a.productName).localeCompare(String(b.productName),'ko'));
}
async function printMonthly(fullRate=false){
  const month=$('#monthlyMonth').value;if(!month)return toast('인쇄할 월을 선택하세요.');
  try{
    toast(fullRate?'원단가 인쇄자료 준비 중':'직원단가 인쇄자료 준비 중');
    const [source,bootstrap]=await Promise.all([api('monthlySummary',{month,workerId:''}),api('bootstrap')]);
    const data=preparePrintData(source,bootstrap.products||[]);
    const workerMap=new Map((bootstrap.workers||[]).map(w=>[String(w.id),w]));
    for(const x of data.byWorker)if(!workerMap.has(String(x.workerId)))workerMap.set(String(x.workerId),{id:x.workerId,name:x.workerName,role:x.role});
    const workers=[...workerMap.values()].sort((a,b)=>(a.role==='owner'?-1:b.role==='owner'?1:String(a.name).localeCompare(String(b.name),'ko')));
    const summaryMap=Object.fromEntries((data.byWorker||[]).map(x=>[String(x.workerId),x]));
    let pages='';

    // 개인별 페이지: 주인장은 현재 주인장 단가, 직원은 현재 직원단가(주인장단가-50원)만 표시한다.
    // 수수료/보고단가/주인장 기준 총액 등은 개인 페이지에서 노출하지 않는다.
    for(const w of workers){
      const entries=(data.entries||[]).filter(x=>String(x.workerId)===String(w.id));
      const sum=summaryMap[String(w.id)]||{qty:0,ownerTotal:0,workerPayout:0,reportTotal:0};
      const grouped=groupPrintEntries(entries,w.role,fullRate);
      const receive=grouped.reduce((s,x)=>s+Number(x.total||0),0);
      const rateLabel=w.role==='owner'?'적용단가':(fullRate?'원단가':'부업단가');
      const badgeLabel=fullRate?'원단가 정산':'개인 정산';
      const note=w.role==='owner'?'':(fullRate?'<div class="print-note">※ 차감 없이 현재 품목DB의 주인장 단가를 그대로 적용한 인쇄본입니다.</div>':'<div class="print-note">※ 직원 정산표는 현재 품목DB 단가에서 50원을 뺀 직원단가만 적용합니다.</div>');
      pages+=`<section class="print-page"><div class="print-title"><div><h1>${esc(month.replace('-','년 '))}월 작업 정산</h1><p>${esc(w.name)} · ${w.role==='owner'?'주인장':'직원'}</p></div><div class="print-badge">${badgeLabel}</div></div><div class="print-metrics print-metrics-simple"><div><span>총 작업수량</span><b>${num(sum.qty)}개</b></div><div><span>월 합계</span><b>${won(receive)}</b></div></div><table class="print-table"><thead><tr><th>날짜</th><th>품목</th><th>수량</th><th>${rateLabel}</th><th>금액</th></tr></thead><tbody>${grouped.length?grouped.map(x=>`<tr><td>${esc(x.date)}</td><td>${esc(x.productName)}</td><td>${num(x.qty)}개</td><td>${won(x.unit)}</td><td>${won(x.total)}</td></tr>`).join(''):'<tr><td colspan="5" class="print-empty">이 달의 작업내역이 없습니다.</td></tr>'}</tbody><tfoot><tr><td colspan="2">합계</td><td>${num(sum.qty)}개</td><td></td><td>${won(receive)}</td></tr></tfoot></table>${note}</section>`;
    }

    // 마지막 전체 총계: 주인장 + 직원별 수수료 포함 금액을 각각 표시한다.
    const ownerRows=(data.byWorker||[]).filter(x=>x.role==='owner');
    const staffRows=(data.byWorker||[]).filter(x=>x.role!=='owner').sort((a,b)=>String(a.workerName).localeCompare(String(b.workerName),'ko'));
    const ownerSum=ownerRows.reduce((s,x)=>s+Number(x.ownerTotal||0),0);
    const ownerQty=ownerRows.reduce((s,x)=>s+Number(x.qty||0),0);
    const staffReport=staffRows.reduce((s,x)=>s+Number(x.reportTotal||0),0);
    const staffQty=staffRows.reduce((s,x)=>s+Number(x.qty||0),0);
    const grand=ownerSum+staffReport;
    const ownerName=ownerRows[0]?.workerName||state.workers.find(w=>w.role==='owner')?.name||'주인장';
    const detailRows=[
      `<tr><td>${esc(ownerName)} <small>(주인장)</small></td><td>${num(ownerQty)}개</td><td>-</td><td>${won(ownerSum)}</td></tr>`,
      ...staffRows.map(x=>`<tr><td>${esc(x.workerName)}</td><td>${num(x.qty)}개</td><td>수수료 포함(10%)</td><td>${won(x.reportTotal)}</td></tr>`)
    ].join('');
    pages+=`<section class="print-page print-total-page"><div class="print-title"><div><h1>${esc(month.replace('-','년 '))}월 전체 총계</h1><p>최종 보고용 정산 · 직원별 합계 포함</p></div><div class="print-badge total">전체 총계</div></div><div class="print-metrics print-final-metrics"><div><span>1. 주인장 총금액</span><b>${won(ownerSum)}</b><small>주인장 작업 ${num(ownerQty)}개 · 수수료 없음</small></div><div><span>2. 직원들 총금액</span><b>${won(staffReport)}</b><small>직원 작업 ${num(staffQty)}개 · 현재 주인장단가 × 1.1</small></div><div class="grand"><span>3. 전체 최종 합계</span><b>${won(grand)}</b><small>주인장 총금액 + 직원별 수수료 포함 총금액</small></div></div><table class="print-table print-final-table"><thead><tr><th>작업자</th><th>수량</th><th>계산 기준</th><th>금액</th></tr></thead><tbody>${detailRows}</tbody><tfoot><tr><td>직원 합계</td><td>${num(staffQty)}개</td><td>직원 전체</td><td>${won(staffReport)}</td></tr><tr><td>최종 합계</td><td>${num(ownerQty+staffQty)}개</td><td>주인장 + 직원 전체</td><td>${won(grand)}</td></tr></tfoot></table></section>`;
    $('#printArea').innerHTML=pages;document.body.classList.add('printing');setTimeout(()=>window.print(),100);
  }catch(e){toast(e.message)}
}

function bind(){
  $('#productPhoto').onchange=selectProductPhoto;
  $('#removeProductPhoto').onclick=()=>{photoRevision++;$('#saveProduct').disabled=false;productImageData='';$('#productPhoto').value='';renderPhotoPreview()};
  $('#entryProduct').onchange=renderEntryPhoto;
  $('#closePhotoViewer').onclick=()=>$('#photoViewer').close();

  $$('.tab').forEach(b=>b.onclick=()=>{
    const tab=b.dataset.tab;
    switchTab(tab);
    if(tab==='daily'&&!state.dailyData)loadDaily();
    if(tab==='monthly'&&!state.monthlyData)loadMonthly();
  });$('#productSearch').oninput=renderProductButtons;$('#dbSearch').oninput=renderProductList;$('#ownerPrice').oninput=updatePricePreview;
  document.addEventListener('click',async e=>{
    const photo=e.target.closest('[data-photo]');if(photo){const img=photo.tagName==='IMG'?photo:photo.querySelector('img');$('#largeProductPhoto').src=img.src;$('#largeProductPhoto').alt=img.alt;$('#photoViewer').showModal();return}
    const a=e.target.closest('[data-add-product]');if(a)return addDraft(a.dataset.addProduct);
    const q=e.target.closest('[data-qty]');if(q){const i=Number(q.dataset.qty);state.draft[i].qty=Math.max(1,(Number(state.draft[i].qty)||1)+Number(q.dataset.delta));return renderDraft()}
    const r=e.target.closest('[data-remove]');if(r){state.draft.splice(Number(r.dataset.remove),1);return renderDraft()}
    const cd=e.target.closest('[data-calendar-date]');if(cd){$('#dailyDate').value=cd.dataset.calendarDate;$('#dailyWorker').value=$('#monthlyWorker').value;switchTab('daily');return loadDaily()}
    const mw=e.target.closest('[data-month-worker]');if(mw){$('#monthlyWorker').value=mw.dataset.monthWorker;return loadMonthly()}
    const ee=e.target.closest('[data-edit-entry]');if(ee)return openEntryEdit(ee.dataset.editEntry,ee.dataset.entryContext);
    const de=e.target.closest('[data-delete-entry]');if(de){if(!confirm('이 작업내역을 삭제할까요? 합계에서도 제외됩니다.'))return;try{await api('deleteEntry',{id:de.dataset.deleteEntry});await refreshReports('삭제 완료')}catch(err){toast(err.message)}return}
    const ep=e.target.closest('[data-edit-product]');if(ep)return openProduct(state.products.find(x=>String(x.id)===String(ep.dataset.editProduct)));
    const dp=e.target.closest('[data-delete-product]');if(dp&&confirm('이 품목을 삭제(비활성화)할까요? 기존 작업내역은 유지됩니다.')){try{await api('deleteProduct',{id:dp.dataset.deleteProduct});await refreshAll();toast('품목 삭제 완료')}catch(err){toast(err.message)}return}
    const ew=e.target.closest('[data-edit-worker]');if(ew){const w=state.workers.find(x=>String(x.id)===String(ew.dataset.editWorker));if(!w)return toast('작업자를 찾을 수 없습니다.');const name=prompt(`${w.role==='owner'?'주인장':'작업자'} 이름을 변경하세요.`,w.name);if(name===null)return;const trimmed=name.trim();if(!trimmed)return toast('이름을 입력하세요.');try{await api('updateWorker',{id:w.id,name:trimmed});await refreshAll();await refreshReports('이름 수정 완료')}catch(err){toast(err.message)}return}
    const dw=e.target.closest('[data-delete-worker]');if(dw&&confirm('이 작업자를 삭제(비활성화)할까요? 기존 작업내역은 유지됩니다.')){try{await api('deleteWorker',{id:dw.dataset.deleteWorker});await refreshAll();await refreshReports('작업자 삭제 완료')}catch(err){toast(err.message)}return}
  });
  // Keep the focused control in place so blur cannot swallow a save or +/- click.
  $('#draftEntries').oninput=e=>{
    if(!e.target.matches('[data-qty-input]'))return;
    const d=state.draft[Number(e.target.dataset.qtyInput)];
    const qty=Number(e.target.value);
    d.qty=Number.isSafeInteger(qty)&&qty>0?qty:0;
    const p=state.products.find(x=>x.id===d.productId);
    const w=state.workers.find(x=>x.id===d.workerId);
    const prices=p&&calcPrices(p);
    e.target.closest('.entry').querySelector('.amount').textContent=
      prices?won((w?.role==='owner'?prices.owner:prices.worker)*d.qty):'—';
    renderDraftTotals();
  };
  $('#saveEntries').onclick=async()=>{
    if($('#saveEntries').disabled)return;if(!state.draft.length)return toast('저장할 작업이 없습니다.');
    if(state.draft.some(d=>!Number.isSafeInteger(d.qty)||d.qty<1))return toast('수량은 1 이상의 정수로 입력하세요.');
    const controls=$$('#work button,#work input,#work select'),disabled=controls.map(x=>x.disabled),entries=state.draft.map(x=>({...x}));controls.forEach(x=>x.disabled=true);
    try{await api('addEntries',{entries});state.draft=[];renderDraft();await refreshReports(`${entries.length}건 저장 완료`)}catch(e){toast(e.message)}finally{controls.forEach((x,i)=>x.disabled=disabled[i])}
  };
  $('#clearDraft').onclick=()=>{if(state.draft.length&&confirm('입력 중인 내용을 모두 비울까요?')){state.draft=[];renderDraft()}};
  $('#workDate').onchange=loadWorkDayStatus;$('#workDelivery').onchange=saveWorkDayStatus;$('#workVisit').onchange=saveWorkDayStatus;$('#dailyDate').onchange=loadDaily;$('#dailyDelivery').onchange=saveDailyViewStatus;$('#dailyVisit').onchange=saveDailyViewStatus;
  $('#loadDaily').onclick=loadDaily;$('#loadMonthly').onclick=loadMonthly;$('#monthlyMonth').onchange=loadMonthly;$('#monthlyWorker').onchange=loadMonthly;$('#dailyWorker').onchange=loadDaily;$('#printMonthly').onclick=()=>printMonthly(false);$('#printMonthlyFull').onclick=()=>printMonthly(true);
  $('#newProduct').onclick=()=>openProduct(null);$('#closeProductModal').onclick=()=>$('#productModal').classList.remove('open');$('#closeEntryModal').onclick=()=>$('#entryModal').classList.remove('open');$('#saveEntryEdit').onclick=saveEntryEdit;
  $('#saveProduct').onclick=async()=>{
    const id=$('#productId').value,name=$('#productName').value.trim(),input=$('#ownerPrice');
    if(!name||!input.value||!input.validity.valid)return toast('품목명과 기준단가를 확인하세요.');
    const save=$('#saveProduct'),close=$('#closeProductModal');
    if(save.disabled)return;
    const fields=$$('#productModal input,#productModal textarea,#removeProductPhoto');
    fields.forEach(field=>field.disabled=true);
    save.disabled=close.disabled=true;
    try{
      await api(id?'updateProduct':'addProduct',{id,name,ownerPrice:Number(input.value),imageData:productImageData});
      const synced=await refreshAll();
      $('#productModal').classList.remove('open');
      await refreshReports(synced?'품목 저장 완료':'품목 저장 완료 · 목록을 다시 불러와 주세요.');
    }catch(e){toast(e.message)}finally{fields.forEach(field=>field.disabled=false);save.disabled=close.disabled=false}
  };
  $('#addWorker').onclick=async()=>{const name=$('#newWorkerName').value.trim();if(!name)return toast('작업자 이름을 입력하세요.');try{await api('addWorker',{name});$('#newWorkerName').value='';await refreshAll();toast('작업자 추가 완료')}catch(e){toast(e.message)}};
  $('#backupNow').onclick=async()=>{try{const d=await api('backupNow');toast(`백업 완료: ${d.fileName}`)}catch(e){toast(e.message)}};
  $('#saveAccessKey').onclick=async()=>{const key=$('#accessKey').value.trim();if(!key)return toast('접속키를 입력하세요.');state.accessKey=key;localStorage.setItem('sidejobAccessKey',key);$('#authModal').classList.remove('open');await refreshAll();await loadWorkDayStatus()};
  $('#installApp').onclick=async()=>{if(state.installPrompt){state.installPrompt.prompt();const result=await state.installPrompt.userChoice;state.installPrompt=null;$('#installApp').hidden=true;if(result.outcome==='accepted')toast('앱 설치를 시작합니다.')}else toast(/iPhone|iPad|iPod/.test(navigator.userAgent)?'Safari 공유 → 홈 화면에 추가를 눌러주세요.':'브라우저 메뉴에서 앱 설치 또는 홈 화면에 추가를 선택해주세요.')};
}
function num(v){return Math.round(Number(v)||0).toLocaleString('ko-KR')}
function esc(v){return String(v??'').replace(/[&<>'"]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[m]))}
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();state.installPrompt=e;$('#installApp').hidden=false});window.addEventListener('appinstalled',()=>{$('#installApp').hidden=true;state.installPrompt=null;toast('앱 설치 완료')});window.addEventListener('afterprint',()=>{document.body.classList.remove('printing');$('#printArea').innerHTML=''});
if(/iPhone|iPad|iPod/.test(navigator.userAgent)&&!window.navigator.standalone)$('#installApp').hidden=false;if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));

function safePhoto(value){return typeof value==='string'&&value.length<=45000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)?value:''}
function productPhoto(p,zoom=true){const src=safePhoto(p?.imageData);return src?`<img class="product-photo" src="${src}" alt="${esc(p?.name||'품목')} 사진" ${zoom?'data-photo tabindex="0" role="button" aria-label="사진 크게 보기"':''} loading="lazy">`:''}
function productLabel(x){const p=state.products.find(p=>String(p.id)===String(x.productId));return productPhoto({name:x.productName,imageData:x.imageData||p?.imageData})+`<span class="product-name">${esc(x.productName)}</span>`}
function renderPhotoPreview(){$('#productPhotoPreview').innerHTML=productPhoto({name:$('#productName').value,imageData:productImageData});$('#removeProductPhoto').hidden=!productImageData}
function renderEntryPhoto(){const select=$('#entryProduct');$('#entryProductName').textContent=select.selectedOptions[0]?.textContent||'';$('#entryPhotoPreview').innerHTML=productPhoto(state.products.find(p=>String(p.id)===select.value))}
async function selectProductPhoto(){
  const file=$('#productPhoto').files[0],revision=++photoRevision;if(!file)return;
  if(!/^image\/(jpeg|png|webp)$/.test(file.type)||file.size>20*1024*1024){$('#productPhoto').value='';return toast('20MB 이하 JPG, PNG, WebP 사진을 선택하세요.')}
  $('#saveProduct').disabled=true;
  try{
    const bitmap=await createImageBitmap(file);const canvas=document.createElement('canvas');let result='';
    for(const size of [640,480,320,240,160]){const scale=Math.min(1,size/Math.max(bitmap.width,bitmap.height));canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);result=canvas.toDataURL('image/jpeg',0.75);if(result.length<=45000)break}
    bitmap.close();if(!safePhoto(result))throw new Error('사진을 줄일 수 없습니다. 다른 사진을 선택하세요.');
    if(revision===photoRevision){productImageData=result;renderPhotoPreview()}
  }catch(e){toast(e.message||'사진을 읽을 수 없습니다.')}
  finally{if(revision===photoRevision)$('#saveProduct').disabled=false}
}
document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches('[data-photo]')){e.preventDefault();e.target.click()}});

init();
