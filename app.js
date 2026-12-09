'use strict';
// Public data: no credentials. Optional private data: read-only token in memory only.
const $=id=>document.getElementById(id), cfg=window.SOULORB_CONFIG||{};
const POLL_MS=300000, DISCOVER_MS=3600000;
const cacheKey='soulorb-public-files-v1:'+String(cfg.owner)+'/'+String(cfg.repository);
let publicFiles=null, discoverAt=0, discoveryNotice='';
const validFile=n=>typeof n==='string'&&/^[a-f0-9]{32}\.json$/i.test(n);
const cleanFiles=a=>Array.isArray(a)?[...new Set(a.filter(validFile))].slice(0,100):[];
function loadDiscovery(){try{const c=JSON.parse(localStorage.getItem(cacheKey)||'null');if(c&&(c.files===null||Array.isArray(c.files))&&Number.isFinite(c.next)){publicFiles=c.files===null?null:cleanFiles(c.files);discoverAt=Math.min(c.next,Date.now()+86400000);}}catch(_){}}
function saveDiscovery(){try{localStorage.setItem(cacheKey,JSON.stringify({files:publicFiles,next:discoverAt}));}catch(_){}}
function discoveryDelay(e){return e.status===403||e.status===429?Math.max(3600,Math.min(86400,e.retry||0))*1000:300000;}
async function discoverPublic(g){
 const configured=cleanFiles(cfg.snapshotFiles);if(configured.length){publicFiles=configured;discoveryNotice='';return;}
 if(publicFiles===null)loadDiscovery();
 if(Date.now()<discoverAt){if(publicFiles===null){const e=new Error('Discovery paused');e.status=429;e.retry=Math.max(0,(discoverAt-Date.now())/1000);throw e;}return;}
 try{
  const files=await request(base()+'/contents/data?ref=monitor-data');
  if(g!==generation)return;
  if(!Array.isArray(files))throw new Error('Invalid data directory');
  publicFiles=cleanFiles(files.filter(f=>f.type==='file'&&f.size<=262144).map(f=>f.name));
  discoverAt=Date.now()+DISCOVER_MS;discoveryNotice='';saveDiscovery();
 }catch(e){if(g!==generation)return;discoverAt=Date.now()+discoveryDelay(e);saveDiscovery();if(publicFiles===null){if(e.status===403||e.status===429)e.retry=Math.max(e.retry||0,(discoverAt-Date.now())/1000);throw e;}discoveryNotice='Machine discovery delayed; reading known snapshots directly.';}
}
async function readPublic(g){
 await discoverPublic(g);if(g!==generation)return {};
 if(!discoveryNotice.startsWith('Machine discovery'))discoveryNotice='';const next={};let failures=0;
 for(let i=0;i<publicFiles.length;i+=4){if(g!==generation)return {};await Promise.all(publicFiles.slice(i,i+4).map(async name=>{
  try{const item=await request('https://raw.githubusercontent.com/'+encodeURIComponent(cfg.owner)+'/'+encodeURIComponent(cfg.repository)+'/monitor-data/data/'+name,false);
   if(!item||item.schema!==1||typeof item.name!=='string')throw new Error('Invalid snapshot');next[name]=item;
  }catch(e){failures++;if(data[name])next[name]={...data[name],_readFailed:true};}
 }));}
 if(failures){discoveryNotice=`${failures} snapshot(s) unavailable; affected machines are marked stale.`;if(failures===publicFiles.length)throw new Error('All snapshots unavailable');}
 return next;
}
let active=false, token=null, data={}, timer=null, clock=null, busy=false, generation=0, mode='all', lastRead=0, networkError=false,errorMessage='',nextRead=0;
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;};
const validConfig=()=>/^[A-Za-z0-9_.-]{1,100}$/.test(cfg.owner||'')&&/^[A-Za-z0-9_.-]{1,100}$/.test(cfg.repository||'')&&!['.','..','YOUR_GITHUB_USERNAME'].includes(cfg.owner)&&!['.','..'].includes(cfg.repository);
const base=()=>`https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repository)}`;
async function request(url,api=true){const ctrl=new AbortController(),timeout=setTimeout(()=>ctrl.abort(),15000);try{const headers={};if(api){headers.Accept='application/vnd.github+json';headers['X-GitHub-Api-Version']='2022-11-28';if(token)headers.Authorization='Bearer '+token;}const r=await fetch(url,{headers,signal:ctrl.signal,cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'});if(!r.ok){const e=new Error(`HTTP ${r.status}`);e.status=r.status;e.retry=Number(r.headers.get('Retry-After')||0);if(r.headers.get('X-RateLimit-Remaining')==='0')e.retry=Math.max(e.retry,Number(r.headers.get('X-RateLimit-Reset')||0)-Date.now()/1000);throw e;}return await r.json();}finally{clearTimeout(timeout);}}
function stop(){generation++;active=false;token=null;data={};lastRead=0;networkError=false;busy=false;nextRead=0;publicFiles=null;discoverAt=0;discoveryNotice='';clearInterval(timer);clearInterval(clock);}
function start(t){stop();active=true;token=t;const g=generation;$('login').hidden=true;$('dashboard').hidden=false;$('logout').hidden=!t;$('public-note').hidden=!!t;$('status').textContent='Loading snapshots';refresh(g);timer=setInterval(()=>refresh(g),POLL_MS);clock=setInterval(render,15000);}
$('login-form').addEventListener('submit',e=>{e.preventDefault();if(!validConfig())return;const t=$('read-token').value.trim();if(!/^github_pat_[A-Za-z0-9_]{20,250}$/.test(t)){$('login-error').textContent='Enter a fine-grained GitHub read-only token.';return;}$('read-token').value='';start(t);});
async function refresh(g=generation){if(!active||busy||g!==generation||Date.now()<nextRead)return;busy=true;nextRead=Date.now()+15000;$('refresh').disabled=true;try{
 if(!token){const next=await readPublic(g);if(g!==generation)return;data=next;lastRead=Date.now();networkError=false;errorMessage='';render();return;}
 const ref=await request(base()+'/git/ref/heads/monitor-data');const sha=ref?.object?.sha;if(!/^[a-f0-9]{40,64}$/i.test(sha||''))throw new Error('Invalid branch');
 if(g!==generation)return;let files;try{files=await request(base()+'/contents/data?ref='+sha);}catch(e){if(e.status===404&&!token){files=[];}else throw e;}
 if(g!==generation)return;if(!Array.isArray(files))throw new Error('Invalid data directory');
 const selected=files.filter(f=>f.type==='file'&&/^[a-f0-9]{32}\.json$/i.test(f.name)&&f.size<=262144);if(selected.length>100)throw new Error('Too many snapshots');
 const next={};for(let i=0;i<selected.length;i+=4){if(g!==generation)return;await Promise.all(selected.slice(i,i+4).map(async f=>{
  let item;if(token){const file=await request(base()+'/contents/data/'+f.name+'?ref='+sha);if(file.encoding!=='base64')throw new Error('Invalid file encoding');item=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(file.content.replace(/\s/g,'')),c=>c.charCodeAt(0))));}
  else{item=await request('https://raw.githubusercontent.com/'+encodeURIComponent(cfg.owner)+'/'+encodeURIComponent(cfg.repository)+'/'+sha+'/data/'+f.name,false);}
  if(item&&item.schema===1&&typeof item.name==='string')next[f.name]=item;
 }));}
 if(g!==generation)return;data=next;lastRead=Date.now();networkError=false;errorMessage='';render();
 }catch(e){if(g!==generation)return;networkError=true;errorMessage=e.status===404?'Repository or monitor-data branch not found. Check config.js and branch setup.':e.status===401?'Token invalid or expired. Lock the dashboard and enter a new read-only token.':e.status===403||e.status===429?`GitHub HTTP ${e.status}: access denied or rate limited. Retry after ${new Date(Date.now()+Math.max(300,Math.min(86400,e.retry||0))*1000).toLocaleTimeString()}.`:'Could not refresh snapshots. Check internet connection or repository data.';if(e.status===403||e.status===429)nextRead=Date.now()+Math.max(300,Math.min(86400,e.retry||0))*1000;render();}finally{if(g===generation){busy=false;$('refresh').disabled=false;}}}
const age=t=>Number.isFinite(Number(t))&&Number(t)>0?Math.max(0,Date.now()-Number(t)):Infinity;
const fmtTime=t=>Number(t)>0?new Date(Number(t)).toLocaleString():'Never';
const ageText=t=>{const a=age(t);if(!Number.isFinite(a))return 'Never';return a<60000?'Less than 1 min ago':Math.floor(a/60000)+' min ago';};
const arr=o=>o&&typeof o==='object'?Object.values(o).filter(v=>v&&typeof v==='object'):[];
const modes=(s,m)=>s.mode===m||s.mode==='Both';
const amount=s=>typeof s.amount==='string'&&/^\d{1,19}$/.test(s.amount)?BigInt(s.amount):null;
const machineLimit=m=>Math.max(15*60000,Math.min(60*60*1000,Number(m.syncSeconds||300)*1000)*3);
const freshMachine=m=>!m._readFailed&&!networkError&&age(lastRead)<POLL_MS*3&&age(m.updatedAt)<machineLimit(m);
const freshSlot=(m,s)=>freshMachine(m)&&age(s.scanAt)<Math.max(machineLimit(m),(Number(m.intervalSeconds)||60)*3000);
// Status help is local, accessible on touch and keyboard, with no extra network requests.
const helpText=Object.freeze({
 'Monitoring':['Monitoring','เปิด Timer ตรวจอัตโนมัติอยู่ ไม่ได้ยืนยันว่าทุก Slot ตรวจสำเร็จ','ดู Last scan และสถานะของแต่ละ Slot'],
 'Stopped':['Stopped','Timer ไม่ได้ทำงาน อาจยังใช้ Test Now ได้','เปิด Start ในโปรแกรมถ้าต้องการตรวจอัตโนมัติ'],
 'Captured':['Captured','จับภาพหน้าต่างสำเร็จ ไม่ได้หมายความว่า Orb หรือยอดขายผ่านการยืนยัน','ดูผล Orb หรือ Shop ต่อ'],
 'OCR not installed':['OCR not installed','ยังไม่มี Tesseract OCR บนเครื่องเกม แต่แจ้งเตือนภาพเปลี่ยนได้','ติดตั้ง Tesseract 5 พร้อม English ใน Program Files'],
 'Recognition uncertain':['Recognition uncertain','อ่านตัวเลขไม่ผ่านการตรวจสอบสองวิธี ระบบไม่บันทึกยอดที่คาดเดา','ตรวจภาพ Preview และตำแหน่งร้าน'],
 'OCR unavailable':['OCR unavailable','ระบบ OCR ไม่พร้อมหรือตอบช้า ยังสามารถแจ้งเตือนภาพเปลี่ยนได้','ตรวจ OCR บนเครื่องเกม'],
 'Shop closed - unconfirmed':['Shop closed - unconfirmed','ไม่พบหัวร้านต่อเนื่อง ยังไม่ยืนยันว่าขายหมด','ตรวจภาพหรือสถานะเกมก่อนยืนยันยอด'],
 'Shop not verified':['Shop not verified','จับภาพได้ แต่ Shop Marker ไม่ตรงกับภาพอ้างอิงเดิม จึงไม่อ่านยอดเงิน','ตรวจว่าร้านเปิดอยู่และตำแหน่ง Marker ตรงกัน หลัง Rebind ให้ลอง Test Now ก่อนตั้ง Marker ใหม่'],
 'Train all 0-9':['Train all 0-9','ตรวจพบ Marker แล้ว แต่ยังสอนตัวเลขไม่ครบ 0–9 จึงไม่สามารถยืนยันยอดเงิน','Train ตัวเลขที่ขาดใน Personal Shop; การแจ้งภาพเปลี่ยนใช้ได้ถ้าเปิดไว้และภาพผ่านเงื่อนไข'],
 'Needs training':['Needs training','ตัวเลขที่พบไม่ตรงกับ Template อย่างมั่นใจ หรือใกล้เคียงหลายตัว','ตรวจ Money Area และเพิ่มตัวอย่างตัวเลขจริง'],
 'Not configured':['Not configured','ยังไม่มี Shop Marker หรือ Money Area อยู่นอกภาพ/ไม่ถูกต้อง','ตรวจการตั้งค่าใน Personal Shop'],
 'Unreadable':['Unreadable','Marker ผ่านแล้ว แต่ไม่พบกลุ่มตัวเลขที่แยกจากภาพได้','ตรวจ Money Area และความคมชัดของตัวเลข'],
 'Invalid number':['Invalid number','ผลอ่านไม่ใช่รูปแบบจำนวนเงินที่ยอมรับได้','ตรวจ Template ตัวเลขและ comma'],
 'Confirming':['Confirming','พบยอดเงินใหม่ รอผลอ่านซ้ำเพื่อยืนยัน','รอ Scan รอบถัดไปที่อ่านยอดเดียวกัน'],
 'Baseline':['Baseline','ตั้งยอดเงินอ้างอิงเริ่มต้นแล้ว ยังไม่ถือเป็นยอดขายเพิ่ม','รอยอดเงินเพิ่มและได้รับการยืนยัน'],
 'Selling':['Selling','อ่านยอดเงินที่ยืนยันได้ตามปกติ ไม่ได้หมายความว่ามีรายการขายใหม่เสมอ','ดู Recent alerts สำหรับ Event ขายสินค้า'],
 'Sale detected':['Sale detected','ยืนยันยอดเงินเพิ่มขึ้นจาก Baseline และบันทึก Event แล้ว','ตรวจ Recent alerts; ไม่ใช่หลักฐานว่า Discord ส่งถึงปลายทางแล้ว'],
 'Reset':['Reset','ยอดเงินที่ยืนยันใหม่ต่ำกว่าเดิม ระบบตั้ง Baseline ใหม่','ตรวจว่าร้านหรือยอดเงินถูก Reset หรือไม่'],
 'Confirm image':['Confirm image','รอยืนยันภาพยอดเงินใหม่ซ้ำ ก่อนบันทึกการเปลี่ยนแปลง','รอ Scan รอบถัดไป'],
 'Image baseline':['Image baseline','บันทึกภาพยอดเงินเป็นภาพอ้างอิง ยังไม่ยืนยันตัวเลข','Train ตัวเลขหากต้องการทราบจำนวนเงิน'],
 'Image changed':['Image changed','ตรวจพบภาพยอดเงินเปลี่ยนและบันทึก Event แต่ยังไม่ยืนยันจำนวนเงิน','ตรวจภาพแจ้งเตือนจาก Discord หากเปิดไว้'],
 'Full':['Full','ผลเปรียบเทียบภาพเข้าเงื่อนไข Orb เต็ม','ตรวจภาพอ้างอิงและ Event'],
 'Not full':['Not full','ผลเปรียบเทียบภาพเข้าเงื่อนไข Orb ยังไม่เต็ม','รอตรวจรอบถัดไป'],
 'Unknown':['Unknown','ยังยืนยันสถานะไม่ได้','ตรวจ Orb Reference และตำแหน่งภาพ'],
 'Offline':['Offline','ไม่พบ Process เกมที่ตรงกับ Binding เดิม','เปิดเกมใหม่และ Bind หาก PID เปลี่ยน'],
 'Unbound':['Unbound','Slot ยังไม่ได้ผูกกับ Process เกม','เลือกเกมแล้ว Bind to Slot'],
 'Disabled':['Disabled','ปิดการตรวจ Slot นี้อยู่','Enable เมื่อต้องการตรวจ หรือ Archive หากเลิกใช้'],
 'Disconnected':['Disconnected','ตรวจพบภาพ Popup หลุดจาก Server','ตรวจเกมและ Rebind หาก Process เปลี่ยน'],
 'Capture failed':['Capture failed','ไม่สามารถรับภาพที่ผ่านการตรวจสอบได้','ดู WGC / Capture Error ใน Log ของเครื่อง'],
 'Switch failed':['Switch failed','ระบบเดิมไม่สามารถสลับหน้าต่างได้','ตรวจเวอร์ชันและ Log; WGC รอบอัตโนมัติไม่ควรต้องสลับจอ'],
 'Stale data':['Stale data','ข้อมูลเก่าหรืออ่าน Snapshot ไม่ได้ จึงไม่ใช้เป็นผลล่าสุด','ตรวจเวลา Sync และการเชื่อมต่อ GitHub'],
 'Stale / unreachable':['Stale / unreachable','เครื่องไม่ได้ส่งข้อมูลล่าสุด หรือหน้าเว็บอ่านข้อมูลไม่ได้','ตรวจ GitHub Sync และเวลา Snapshot'],
 'Awaiting fresh scan':['Awaiting fresh scan','ยังไม่มีผลตรวจใหม่ที่ใช้ได้','รอ Timer หรือกด Test Now'],
 'Awaiting scan / unknown':['Awaiting scan / unknown','ยังไม่ยืนยันผลตรวจในรอบล่าสุด','ตรวจ Binding และกด Test Now'],
 'Config error':['Config error','อ่านการตั้งค่าไม่สำเร็จ หรือ Monitoring Mode ไม่ถูกต้อง','ตรวจ Local Log และ Settings'],
 'Invalid':['Invalid','Monitoring Mode ไม่ถูกต้อง','เลือก Orb Only, Shop Only หรือ Both ใหม่'],
 '-':['No result','ไม่มีข้อมูลในรอบนี้ หรือไม่ได้เปิดโหมดนี้','ตรวจ Mode และเวลา Scan'],
 '—':['No result','ไม่มีข้อมูลในรอบนี้ หรือไม่ได้เปิดโหมดนี้','ตรวจ Mode และเวลา Scan']
});
function showHelp(key){const info=helpText[key]||[key,'สถานะจากโปรแกรม Monitor','ตรวจ Local Log หากไม่แน่ใจ'];$('help-title').textContent=info[0];$('help-body').textContent=info[1];$('help-action').textContent=info[2];const d=$('status-help');if(!d.open)d.showModal();}
function statusLabel(key,prefix='',color=''){const b=el('button',prefix+key,'status-label '+color);b.type='button';b.setAttribute('aria-label',prefix+key+' — ดูคำอธิบาย');b.title=(helpText[key]||[key,key])[1];const i=el('span','ⓘ','status-icon');i.setAttribute('aria-hidden','true');b.append(i);b.addEventListener('click',()=>showHelp(key));return b;}
const shopVerified=s=>s.connection==='Captured'&&['Selling','Sale detected','Baseline','Reset','Image baseline','Image changed','Train all 0-9','Needs training','Unreadable','Invalid number','Confirming','Confirm image','OCR not installed','OCR unavailable','Recognition uncertain'].includes(s.shop);
$('help-close').addEventListener('click',()=>$('status-help').close());
const glossary=$('status-glossary');for(const [k,info] of Object.entries(helpText)){if(k==='-'||k==='—')continue;const b=el('button',k,'glossary-button');b.type='button';b.addEventListener('click',()=>showHelp(k));glossary.append(b);}
function tone(s){return ['Full','Disconnected','Offline','Capture failed','Switch failed'].includes(s)?'bad':['Captured','Not full','Selling','Sale detected','Baseline'].includes(s)?'good':'warn';}
// All sales values are decimal integer strings, never JS Number.
function salesKeys(now=new Date()){
 const local=new Date(now.getTime()+7*3600000),day=local.toISOString().slice(0,10);
 const shift=new Date(local.getTime()-7*3600000);shift.setUTCHours(0,0,0,0);shift.setUTCDate(shift.getUTCDate()-((shift.getUTCDay()+3)%7));
 return {day,week:shift.toISOString().slice(0,10),month:day.slice(0,7)};
}
function salesInteger(v){return typeof v==='string'&&/^[0-9]{1,29}$/.test(v)?BigInt(v):null;}
function salesAmount(o,k){if(!o||typeof o!=='object')return null;if(!Object.prototype.hasOwnProperty.call(o,k))return 0n;return salesInteger(o[k]);}
function salesSum(entries,period,keys){let total=0n,valid=0;for(const [,m] of entries){const a=m.salesV2;if(!a||typeof a!=='object')continue;let v=period==='lifetime'?salesInteger(a.lifetime):period==='reconciled'?salesInteger(a.reconciled):salesAmount(a[({day:'daily',week:'weekly',month:'monthly'})[period]],keys[period]);if(v!==null){total+=v;valid++;}}return {total,valid};}
function salesHistory(entries,period){const rows=new Map();for(const [,m] of entries){const data=m.salesV2&&m.salesV2[period];if(!data||typeof data!=='object')continue;for(const [key,value] of Object.entries(data)){if(!/^\d{4}-\d{2}(-\d{2})?$/.test(key))continue;const v=salesInteger(value);if(v===null)continue;rows.set(key,(rows.get(key)||0n)+v);}}return [...rows].sort((a,b)=>b[0].localeCompare(a[0]));}
function renderSales(shown){const box=$('sales-v2');box.replaceChildren();box.hidden=mode==='Orb';if(box.hidden)return;const entries=shown.filter(([,m])=>m.salesV2&&typeof m.salesV2==='object');box.append(el('h2','Sales Analytics'));if(!entries.length){box.append(el('p','No v2 history published. Enable Publish sales history and inventory on desktop.'));return;}const keys=salesKeys();const stale=entries.filter(([,m])=>!freshMachine(m)).length;box.append(el('p',`${entries.length}/${shown.length} machines with history · ${stale} stale · as of last published snapshot. Missing machines are not counted.`));const grid=el('div',undefined,'metrics');for(const [period,label] of [['day',"Today's sales"],['week','Weekly sales'],['month','Monthly sales'],['lifetime','Lifetime sales'],['reconciled','Inventory-derived adjustments (lifetime)']]){const r=salesSum(entries,period,keys),c=el('article',undefined,'panel metric');c.append(el('p',label),el('strong',r.valid?r.total.toLocaleString('en-US'):'—','good'));grid.append(c);}box.append(grid,el('p',`Week starts ${keys.week} 07:00 ICT · Thursday maintenance · includes confirmed adjustments; excludes unresolved closures.`));
 const by=el('details');by.append(el('summary','Sales by machine / slot (latest snapshot)'));for(const [,m] of entries){const a=m.salesV2;by.append(el('h3',m.name||'Gaming PC'));for(const [id,s] of Object.entries(a.slots||{})){if(!/^\d+$/.test(id)||!s||typeof s!=='object')continue;const live=arr(m.slots).find(x=>String(x.id)===id);const name=live&&typeof live.name==='string'?live.name:`Slot ${id}`;const w=a.weekKey===keys.week?salesInteger(s.week):null;const l=salesInteger(s.lifetime);by.append(el('p',`${name} · Week ${w===null?'—':w.toLocaleString('en-US')} · Lifetime ${l===null?'—':l.toLocaleString('en-US')}`));}}box.append(by);
 const history=el('details');history.open=true;history.append(el('summary','Weekly history'));const rows=salesHistory(entries,'weekly');const max=rows.slice(0,12).reduce((n,[,v])=>v>n?v:n,0n);for(const [k,v] of rows.slice(0,12)){const line=el('div',undefined,'sales-history-line');line.append(el('span',k),el('strong',v.toLocaleString('en-US')));const bar=el('div',undefined,'sales-bar');const fill=el('div');fill.style.width=(max?Number(v*10000n/max)/100:0)+'%';bar.append(fill);line.append(bar);history.append(line);}if(!rows.length)history.append(el('p','No confirmed sales yet.'));box.append(history);
 const csv=el('button','Export summary CSV','primary');csv.type='button';csv.addEventListener('click',()=>{const lines=['Period,Start ICT,Amount'];for(const type of ['daily','weekly','monthly'])for(const [key,v] of salesHistory(entries,type))lines.push(`${type},${key},${v}`);const url=URL.createObjectURL(new Blob([lines.join('\r\n')],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='soulorb-sales-summary.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});box.append(csv);
}

function render(){if(!active)return;const list=Object.entries(data).filter(([,m])=>m&&m.schema===1);const select=$('machine'),old=select.value;select.replaceChildren(new Option('All machines','all'));for(const [id,m] of list)select.append(new Option(m.name||'Gaming PC',id));select.value=list.some(([id])=>id===old)?old:'all';const shown=list.filter(([id])=>select.value==='all'||id===select.value);const pairs=shown.flatMap(([,m])=>arr(m.slots).map(s=>({m,s})));const fresh=pairs.filter(({m,s})=>freshSlot(m,s));const count=(pred)=>fresh.filter(({s})=>pred(s)).length;
$('status').textContent=networkError?'Refresh failed':lastRead?'Last refresh '+new Date(lastRead).toLocaleTimeString():'Connecting';$('notice').hidden=!networkError&&!discoveryNotice;$('notice').textContent=networkError?(errorMessage||'Refresh failed. Cached data is not treated as fresh.'):discoveryNotice;
const metrics=$('metrics');metrics.replaceChildren();for(const [title,value,color] of [['Machines reporting',shown.filter(([,m])=>freshMachine(m)).length,'good'],['Captured slots',count(s=>s.connection==='Captured'),''],['Orb full',count(s=>modes(s,'Orb')&&s.orb==='Full'),'warn'],['Shop detected',count(s=>modes(s,'Shop')&&shopVerified(s)),'good'],['Disconnected',count(s=>s.connection==='Disconnected'),'bad']]){const card=el('article',undefined,'panel metric');card.append(el('p',title),el('strong',value,color));metrics.append(card);}
const money=fresh.filter(({s})=>modes(s,'Shop')&&amount(s)!==null&&s.connection==='Captured');$('money-summary').hidden=mode==='Orb';$('total-money').textContent=money.length?money.reduce((sum,{s})=>sum+amount(s),0n).toLocaleString('en-US'):'—';$('money-note').textContent=`${money.length} slots with confirmed recent readings. Current accumulated amounts, not lifetime sales.`;
renderSales(shown);
const container=$('machines');container.replaceChildren();for(const [,m] of shown){const slots=arr(m.slots).filter(s=>mode==='all'||modes(s,mode)).sort((a,b)=>Number(a.id)-Number(b.id));if(mode!=='all'&&!slots.length)continue;const live=freshMachine(m);const card=el('article',undefined,'panel');const head=el('div',undefined,'machine-head'),title=el('div');title.append(el('h3',m.name||'Gaming PC'),el('p',`v${m.version||'—'} · ${ageText(m.updatedAt)} · Last scan ${ageText(m.lastScanAt)}`));head.append(title,statusLabel(!live?'Stale / unreachable':m.monitoring?'Monitoring':'Stopped','',`pill ${live&&m.monitoring?'good':'warn'}`));card.append(head);if(!slots.length)card.append(el('p','No configured slots.'));for(const s of slots){const row=el('div',undefined,'slot'),info=el('div',undefined,'slot-info'),values=el('div',undefined,'slot-values');const f=freshSlot(m,s);info.append(el('div',typeof s.name==='string'&&s.name.trim()?s.name:`Slot ${s.id}`,'slot-name'),el('p',`Slot ${s.id} · ${s.mode} · ${ageText(s.scanAt)}`));const connection=!live?'Stale data':!f?(['Unbound','Disabled','Offline'].includes(s.connection)?s.connection:'Awaiting fresh scan'):s.connection;values.append(statusLabel(connection,'',tone(connection)));if(modes(s,'Orb')&&mode!=='Shop')values.append(statusLabel(f?(s.orb||'—'):'—','Orb: ',f?tone(s.orb):''));if(modes(s,'Shop')&&mode!=='Orb'){values.append(statusLabel(f?(s.shop||'—'):'—','Shop: ',f?tone(s.shop):''));const a=amount(s);if(f&&a!==null)values.append(el('strong',a.toLocaleString('en-US'),'good'));if(f&&s.inventoryStatus)values.append(el('p',s.inventoryStatus));const iv=salesInteger(s.inventoryValue);if(f&&iv!==null)values.append(el('p','Stock: '+iv.toLocaleString('en-US')));}row.append(info,values);card.append(row);}container.append(card);}if(!container.children.length)container.append(el('p','No snapshots yet. Enable GitHub Monitor on the desktop and save settings.'));
const events=shown.flatMap(([,m])=>arr(m.events).map(e=>({m,e}))).filter(({e})=>mode==='all'||(mode==='Orb'?String(e.message).startsWith('Soul Orb'):String(e.message).startsWith('Shop'))||String(e.message).includes('disconnected')).sort((a,b)=>Number(b.e.time)-Number(a.e.time)).slice(0,60);$('events').replaceChildren();for(const {m,e} of events){const row=el('div',undefined,'event'),txt=el('div');txt.append(el('div',e.message||'Alert'),el('p',`${m.name} · Slot ${e.slot}${e.name&&e.name!==`Slot ${e.slot}`&&e.name!==`Slot-${e.slot}`?' · '+e.name:''}`));row.append(txt,el('time',fmtTime(e.time)));$('events').append(row);}if(!events.length)$('events').append(el('p','No recent alerts.'));}
$('logout').addEventListener('click',()=>{stop();$('login').hidden=false;$('dashboard').hidden=true;$('logout').hidden=true;$('read-token').value='';$('status').textContent='Locked';$('machines').replaceChildren();$('events').replaceChildren();$('metrics').replaceChildren();$('total-money').textContent='—';$('sales-v2').replaceChildren();$('machine').replaceChildren(new Option('All machines','all'));});$('refresh').addEventListener('click',()=>refresh());$('machine').addEventListener('change',render);document.querySelectorAll('[data-mode]').forEach(b=>b.addEventListener('click',()=>{mode=b.dataset.mode;document.querySelectorAll('[data-mode]').forEach(x=>x.classList.toggle('selected',x===b));render();}));
if(!validConfig()){$('login').hidden=false;$('login-error').textContent='Setup required: edit config.js before deploying.';}else if(cfg.privateData===true){$('login').hidden=false;}else{start(null);}
