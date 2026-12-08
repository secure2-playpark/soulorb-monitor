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
function tone(s){return ['Full','Disconnected','Offline','Capture failed','Switch failed'].includes(s)?'bad':['Captured','Not full','Selling','Sale detected','Baseline'].includes(s)?'good':'warn';}
function render(){if(!active)return;const list=Object.entries(data).filter(([,m])=>m&&m.schema===1);const select=$('machine'),old=select.value;select.replaceChildren(new Option('All machines','all'));for(const [id,m] of list)select.append(new Option(m.name||'Gaming PC',id));select.value=list.some(([id])=>id===old)?old:'all';const shown=list.filter(([id])=>select.value==='all'||id===select.value);const pairs=shown.flatMap(([,m])=>arr(m.slots).map(s=>({m,s})));const fresh=pairs.filter(({m,s})=>freshSlot(m,s));const count=(pred)=>fresh.filter(({s})=>pred(s)).length;
$('status').textContent=networkError?'Refresh failed':lastRead?'Last refresh '+new Date(lastRead).toLocaleTimeString():'Connecting';$('notice').hidden=!networkError&&!discoveryNotice;$('notice').textContent=networkError?(errorMessage||'Refresh failed. Cached data is not treated as fresh.'):discoveryNotice;
const metrics=$('metrics');metrics.replaceChildren();for(const [title,value,color] of [['Machines reporting',shown.filter(([,m])=>freshMachine(m)).length,'good'],['Captured slots',count(s=>s.connection==='Captured'),''],['Orb full',count(s=>modes(s,'Orb')&&s.orb==='Full'),'warn'],['Shop detected',count(s=>modes(s,'Shop')&&['Selling','Sale detected','Baseline','Reset','Image baseline','Image changed'].includes(s.shop)),'good'],['Disconnected',count(s=>s.connection==='Disconnected'),'bad']]){const card=el('article',undefined,'panel metric');card.append(el('p',title),el('strong',value,color));metrics.append(card);}
const money=fresh.filter(({s})=>modes(s,'Shop')&&amount(s)!==null&&s.connection==='Captured');$('money-summary').hidden=mode==='Orb';$('total-money').textContent=money.length?money.reduce((sum,{s})=>sum+amount(s),0n).toLocaleString('en-US'):'—';$('money-note').textContent=`${money.length} slots with confirmed recent readings. Current accumulated amounts, not lifetime sales.`;
const container=$('machines');container.replaceChildren();for(const [,m] of shown){const slots=arr(m.slots).filter(s=>mode==='all'||modes(s,mode)).sort((a,b)=>Number(a.id)-Number(b.id));if(mode!=='all'&&!slots.length)continue;const live=freshMachine(m);const card=el('article',undefined,'panel');const head=el('div',undefined,'machine-head'),title=el('div');title.append(el('h3',m.name||'Gaming PC'),el('p',`v${m.version||'—'} · ${ageText(m.updatedAt)} · Last scan ${ageText(m.lastScanAt)}`));head.append(title,el('span',!live?'Stale / unreachable':m.monitoring?'Monitoring':'Stopped',`pill ${live&&m.monitoring?'good':'warn'}`));card.append(head);if(!slots.length)card.append(el('p','No configured slots.'));for(const s of slots){const row=el('div',undefined,'slot'),info=el('div',undefined,'slot-info'),values=el('div',undefined,'slot-values');const f=freshSlot(m,s);info.append(el('div',s.name||`Slot ${s.id}`,'slot-name'),el('p',`Slot ${s.id} · ${s.mode} · ${ageText(s.scanAt)}`));values.append(el('span',!live?'Stale data':!f?(s.connection==='Unbound'||s.connection==='Disabled'?s.connection:'Awaiting fresh scan'):s.connection,f?tone(s.connection):'warn'));if(modes(s,'Orb')&&mode!=='Shop')values.append(el('span','Orb: '+(f?s.orb:'—'),f?tone(s.orb):''));if(modes(s,'Shop')&&mode!=='Orb'){values.append(el('span','Shop: '+(f?s.shop:'—'),f?tone(s.shop):''));const a=amount(s);if(f&&a!==null)values.append(el('strong',a.toLocaleString('en-US'),'good'));}row.append(info,values);card.append(row);}container.append(card);}if(!container.children.length)container.append(el('p','No snapshots yet. Enable GitHub Monitor on the desktop and save settings.'));
const events=shown.flatMap(([,m])=>arr(m.events).map(e=>({m,e}))).filter(({e})=>mode==='all'||(mode==='Orb'?String(e.message).startsWith('Soul Orb'):String(e.message).startsWith('Shop'))||String(e.message).includes('disconnected')).sort((a,b)=>Number(b.e.time)-Number(a.e.time)).slice(0,60);$('events').replaceChildren();for(const {m,e} of events){const row=el('div',undefined,'event'),txt=el('div');txt.append(el('div',e.message||'Alert'),el('p',`${m.name} · Slot ${e.slot} ${e.name||''}`));row.append(txt,el('time',fmtTime(e.time)));$('events').append(row);}if(!events.length)$('events').append(el('p','No recent alerts.'));}
$('logout').addEventListener('click',()=>{stop();$('login').hidden=false;$('dashboard').hidden=true;$('logout').hidden=true;$('read-token').value='';$('status').textContent='Locked';$('machines').replaceChildren();$('events').replaceChildren();$('metrics').replaceChildren();$('total-money').textContent='—';$('machine').replaceChildren(new Option('All machines','all'));});$('refresh').addEventListener('click',()=>refresh());$('machine').addEventListener('change',render);document.querySelectorAll('[data-mode]').forEach(b=>b.addEventListener('click',()=>{mode=b.dataset.mode;document.querySelectorAll('[data-mode]').forEach(x=>x.classList.toggle('selected',x===b));render();}));
if(!validConfig()){$('login').hidden=false;$('login-error').textContent='Setup required: edit config.js before deploying.';}else if(cfg.privateData===true){$('login').hidden=false;}else{start(null);}
