'use strict';
/* Pure schema-1 projections. Desktop v2.0.8 is not modified. */
(function(root){
const MIN=60000, DAY=86400000, STABLE='2.1.3', FUTURE=120000;
const defaults=Object.freeze({pollMinutes:1,staleCycles:3,expireDays:7,hideExpired:true,compact:false});
const pick=(v,allowed,d)=>allowed.includes(Number(v))?Number(v):d;
function settings(o={}){return {pollMinutes:pick(o.pollMinutes,[1,5,10,15,30,60],1),staleCycles:pick(o.staleCycles,[2,3,4,5],3),expireDays:pick(o.expireDays,[1,3,7,14,30,90],7),hideExpired:typeof o.hideExpired==='boolean'?o.hideExpired:true,compact:o.compact===true};}
const object=o=>!!o&&typeof o==='object'&&!Array.isArray(o);
const arr=o=>o&&typeof o==='object'?Object.values(o).filter(object):[];
const validFile=n=>typeof n==='string'&&/^[a-f0-9]{32}\.json$/i.test(n);
function validSnapshot(o){return object(o)&&o.schema===1&&typeof o.name==='string';}
function ts(v){return typeof v==='number'&&Number.isFinite(v)&&v>0&&v<=8640000000000000?v:null;}
function age(v,now=Date.now()){const t=ts(v);return t===null||t>now+FUTURE?Infinity:Math.max(0,now-t);}
const future=(v,now)=>ts(v)!==null&&v>now+FUTURE;
const clamp=(v,min,max,d)=>Number.isFinite(Number(v))&&Number(v)>0?Math.max(min,Math.min(max,Number(v))):d;
const syncMinutes=m=>clamp(m.syncSeconds,300,3600,300)/60;
const intervalMinutes=m=>clamp(m.intervalSeconds,1,86400,60)/60;
function limits(m,p=defaults){const stale=Math.max(15,syncMinutes(m)*p.staleCycles)*MIN;return {stale,offline:Math.max(60*MIN,stale*2),expired:p.expireDays*DAY,scan:Math.max(stale,intervalMinutes(m)*MIN*3)};}
function machineState(m,ctx){const {now,prefs,lastRead,networkError}=ctx;const l=limits(m,prefs);
 if(m._readFailed||networkError||!ts(lastRead)||age(lastRead,now)>=prefs.pollMinutes*MIN*3)return 'Data unavailable';
 if(future(m.updatedAt,now)||future(m.lastScanAt,now))return 'Clock mismatch';
 const a=age(m.updatedAt,now);if(!Number.isFinite(a))return 'Data unavailable';
 if(a>=l.expired)return 'Expired';if(a>=l.offline)return 'Offline';if(a>=l.stale)return 'Stale';
 if(m.monitoring===false)return 'Stopped';if(m.monitoring!==true)return 'Data unavailable';
 if(age(m.lastScanAt,now)>=l.scan)return 'Scan overdue';return 'Monitoring';
}
const online=state=>['Monitoring','Stopped','Scan overdue'].includes(state);
function freshSlot(m,s,ctx,state=machineState(m,ctx)){return online(state)&&age(s.scanAt,ctx.now)<limits(m,ctx.prefs).scan&&!future(s.scanAt,ctx.now);}
const modes=(s,m)=>m==='all'||s.mode===m||s.mode==='Both';
const inactive=s=>['Disabled','Unbound','Offline'].includes(s.connection);
function connection(m,s,ctx,state=machineState(m,ctx)){if(!online(state))return 'Stale data';if(inactive(s))return s.connection;if(!freshSlot(m,s,ctx,state))return 'Awaiting fresh scan';return s.connection||'Unknown';}
const amount=s=>typeof s.amount==='string'&&/^\d{1,19}$/.test(s.amount)?BigInt(s.amount):null;
const salesInteger=v=>typeof v==='string'&&/^\d{1,29}$/.test(v)?BigInt(v):null;
const shopVerified=s=>s.connection==='Captured'&&['Selling','Sale detected','Baseline','Reset','Image baseline','Image changed','Train all 0-9','Needs training','Unreadable','Invalid number','Confirming','Confirm image','OCR not installed','OCR unavailable','Recognition uncertain'].includes(s.shop);
function livePairs(entries,ctx,mode='all'){return entries.flatMap(([id,m])=>{const state=machineState(m,ctx);return arr(m.slots).filter(s=>modes(s,mode)).map(s=>({id,m,s,state,fresh:freshSlot(m,s,ctx,state)}));});}
const shopAmount=p=>p.fresh&&p.s.connection==='Captured'&&modes(p.s,'Shop')?amount(p.s):null;
const lastConfirmedMoney=p=>p.fresh&&p.s.connection==='Captured'&&modes(p.s,'Shop')&&shopAmount(p)===null&&!['Sold out - reconciled','New shop - reset baseline first'].includes(p.s.shop)?salesInteger(p.s.lastConfirmedMoney):null;
const stockAmount=p=>p.fresh&&p.s.connection==='Captured'&&modes(p.s,'Shop')&&['Inventory verified','Inventory changed - reconciliation unavailable','Sold out - reconciled'].includes(p.s.inventoryStatus)?salesInteger(p.s.inventoryValue):null;
const manualStockAmount=p=>p.fresh&&p.s.connection==='Captured'&&modes(p.s,'Shop')&&p.s.inventoryStatus==='Manual reference'?salesInteger(p.s.manualInventoryValue):null;
const reconciledSessionAmount=p=>p.fresh&&p.s.connection==='Captured'&&modes(p.s,'Shop')&&['Sold out - reconciled','New shop - reset baseline first'].includes(p.s.shop)?salesInteger(p.s.reconciledSessionSales):null;
function inventoryRows(p){if(!p.fresh||p.s.connection!=='Captured'||!modes(p.s,'Shop')||!Array.isArray(p.s.inventoryRows)||!['Inventory verified','Inventory confirming','Restock awaiting money verification','Restock pending verification','Manual restock confirmation','Inventory not verified','Inventory changed - reconciliation unavailable','Manual reference','Manual needs review','Manual incomplete'].includes(p.s.inventoryStatus))return [];return p.s.inventoryRows.slice(0,8).filter(r=>object(r)&&Number.isInteger(r.row)&&r.row>=1&&r.row<=8).map(r=>({row:r.row,price:salesInteger(r.price),qty:salesInteger(r.qty),total:salesInteger(r.total),priceSource:['ocr','manual'].includes(r.priceSource)?r.priceSource:'unknown',qtySource:['ocr','manual'].includes(r.qtySource)?r.qtySource:'unknown'}));}
const sumValues=values=>values.reduce((r,v)=>v===null?r:{total:r.total+v,valid:r.valid+1},{total:0n,valid:0});
function compareVersion(a,b=STABLE){const parse=v=>typeof v==='string'&&/^\d{1,8}(\.\d{1,8}){1,3}$/.test(v)?v.split('.').map(Number):null;const x=parse(a),y=parse(b);if(!x||!y)return null;for(let i=0;i<4;i++){const d=(x[i]||0)-(y[i]||0);if(d)return Math.sign(d);}return 0;}
const priority=Object.freeze({'Offline':0,'Data unavailable':1,'Clock mismatch':2,'Stale':3,'Scan overdue':4,'Stopped':5,'Monitoring':6,'Expired':7});
function issues(entries,ctx){const out=[];for(const [id,m] of entries){const state=machineState(m,ctx);if(state==='Expired')continue;
 const add=(label,level,slot,detail)=>out.push({id,m,slot,label,level,detail});
 if(!['Monitoring','Stopped'].includes(state))add(state,['Offline','Data unavailable','Clock mismatch'].includes(state)?'bad':'warn',null,'Machine snapshot');
 if(state==='Stopped')add('Stopped','neutral',null,'Monitor timer stopped');
 if(online(state)){const slots=arr(m.slots);const enabled=slots.filter(s=>!['Unbound','Disabled'].includes(s.connection));const fresh=enabled.filter(s=>freshSlot(m,s,ctx,state));
  if(m.monitoring===true&&enabled.length===0)add('No active slots','warn',null,'No enabled bound slot reported');
  else if(m.monitoring===true&&fresh.length>0&&!fresh.some(s=>s.connection==='Captured'))add('No active capture','warn',null,'No captured slot in recent results');
  for(const s of slots){const c=connection(m,s,ctx,state);if(['Disconnected','Offline','Capture failed','Switch failed'].includes(c))add(c,'bad',s,'Game slot');else if(c==='Awaiting fresh scan'&&m.monitoring)add(c,'warn',s,'Game slot');
   if(freshSlot(m,s,ctx,state)&&modes(s,'Orb')&&s.orb==='Full')add('Full','warn',s,'Soul Orb');
   if(freshSlot(m,s,ctx,state)&&modes(s,'Shop')&&['Recognition uncertain','OCR unavailable','OCR not installed','Shop not verified','Shop closed - unconfirmed','Alert storage error','Sales storage error','Not configured','New shop - reset baseline first','Unreadable'].includes(s.shop))add(s.shop,'warn',s,'Personal Shop');
  }
 }
 if(compareVersion(m.version)===-1)add('Update available','neutral',null,`Desktop ${m.version} · Update recommended`);
 }const order={bad:0,warn:1,neutral:2};return out.sort((a,b)=>order[a.level]-order[b.level]||String(a.m.name).localeCompare(String(b.m.name)));}
// Dashboard: only recent captured data may imply a live shop/orb state.
function dashboardSlot(m,s,ctx,state=machineState(m,ctx)){
 const conn=connection(m,s,ctx,state),fresh=freshSlot(m,s,ctx,state),captured=fresh&&conn==='Captured';
 const shop=modes(s,'Shop'),orb=modes(s,'Orb'),labels=[];
 let level='good';const push=(text,tone,raw)=>{labels.push({text,tone,raw});if(tone==='bad'||tone==='warn'&&level!=='bad')level=tone;};
 if(!captured){const quiet=['Disabled','Unbound'].includes(conn);push(conn,quiet?'neutral':conn==='Stale data'?'warn':['Disconnected','Offline','Capture failed','Switch failed'].includes(conn)?'bad':'warn',conn);return {labels,level:quiet?'neutral':level,captured:false};}
 if(shop){const status=s.shop||'Unknown',inv=s.inventoryStatus||'';
 if(['Inventory changed - reconciliation unavailable','Manual needs review','Manual incomplete','Manual restock confirmation','Inventory error','New shop - reset baseline first'].includes(inv)||['New shop - reset baseline first','Sales storage error','Alert storage error','Shop closed - unconfirmed','Shop not verified','Not configured','OCR not installed','OCR unavailable'].includes(status))push('Review required','bad',inv&&['Inventory changed - reconciliation unavailable','Manual needs review','Manual incomplete','Manual restock confirmation','Inventory error','New shop - reset baseline first'].includes(inv)?inv:status);
 else if(s.stockChangePending===true||['Inventory confirming','Restock pending verification','Restock awaiting money verification','Inventory not verified'].includes(inv)||['Recognition uncertain','Confirming','Confirm image','Needs training','Train all 0-9','Unreadable','Invalid number','Image changed','Image baseline','Reset'].includes(status))push('Verifying','warn',s.stockChangePending===true?'Stock change pending':inv&&inv!=='Inventory verified'?inv:status);
 else if(status==='Sold out - reconciled')push('Sold out','good',status);
 else if(['Selling','Sale detected','Baseline'].includes(status))push('Selling','good',status);
 else push('Shop status unknown','warn',status);
 }
 if(orb){push(s.orb==='Full'?'Orb full':s.orb==='Not full'?'Orb not full':'Orb unknown',s.orb==='Full'?'warn':s.orb==='Not full'?'good':'warn',s.orb||'Unknown');}
 if(!shop&&!orb)push('Unknown mode','warn',s.mode||'Unknown');
 return {labels,level,captured:true};
}
function dashboardAttention(entries,ctx){const out=[];for(const [id,m] of entries){const state=machineState(m,ctx);if(state==='Expired')continue;const machineIssue=state!=='Monitoring';if(machineIssue)out.push({id,m,slot:null,label:state,level:['Offline','Data unavailable','Clock mismatch'].includes(state)?'bad':'warn',detail:'Machine status'});const slots=arr(m.slots);if(online(state)){for(const s of slots){const d=dashboardSlot(m,s,ctx,state);if(['bad','warn'].includes(d.level)){const problem=d.labels.find(l=>l.tone===d.level);out.push({id,m,slot:s,label:problem.raw,display:problem.text,level:d.level,detail:'Slot status'});}}if(state==='Monitoring'&&!slots.some(s=>!['Unbound','Disabled'].includes(s.connection)))out.push({id,m,slot:null,label:'No active slots',level:'warn',detail:'Machine status'});}}
 return out.sort((a,b)=>(a.level==='bad'?0:1)-(b.level==='bad'?0:1)||String(a.m.name).localeCompare(String(b.m.name)));}
function salesKeys(now=new Date()){const local=new Date(now.getTime()+7*3600000),day=local.toISOString().slice(0,10);const shift=new Date(local.getTime()-7*3600000);shift.setUTCHours(0,0,0,0);shift.setUTCDate(shift.getUTCDate()-((shift.getUTCDay()+3)%7));return {day,week:shift.toISOString().slice(0,10),month:day.slice(0,7)};}
const periods={daily:{key:'dayKey',type:'day',max:365},weekly:{key:'weekKey',type:'week',max:260},monthly:{key:'monthKey',type:'month',max:120}};
function validKey(k,type){if(typeof k!=='string'||!(type==='monthly'?/^\d{4}-\d{2}$/:/^\d{4}-\d{2}-\d{2}$/).test(k))return false;const date=new Date(k+(type==='monthly'?'-01':'')+'T00:00:00Z');if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,k.length)!==k)return false;return type!=='weekly'||date.getUTCDay()===4;}
function shiftKey(k,type,delta){if(!validKey(k,type))return null;const d=new Date(k+(type==='monthly'?'-01':'')+'T00:00:00Z');if(type==='monthly')d.setUTCMonth(d.getUTCMonth()+delta);else d.setUTCDate(d.getUTCDate()+delta*(type==='weekly'?7:1));return d.toISOString().slice(0,k.length);}
function historyValue(m,type,key){const a=m.salesV2;const p=periods[type];if(!object(a)||!p||!validKey(key,type)||!object(a[type]))return null;
 const k=a[p.key];if(!validKey(k,type))return null;
 if(key>k||key<shiftKey(k,type,1-p.max))return null;
 // Desktop snapshot dictionaries are sparse: an absent key inside the declared retained period is zero.
 return Object.prototype.hasOwnProperty.call(a[type],key)?salesInteger(a[type][key]):0n;
}
function currentSales(m,period,keys){const a=m.salesV2;if(!object(a))return null;if(period==='lifetime'||period==='reconciled')return salesInteger(a[period]);const type={day:'daily',week:'weekly',month:'monthly'}[period];return historyValue(m,type,keys[period]);}
function salesSum(entries,period,keys){return sumValues(entries.map(([,m])=>currentSales(m,period,keys)));}
function salesRows(entries,type,start,end){if(!validKey(start,type)||!validKey(end,type)||start>end)return [];let k=start,rows=[];for(let i=0;i<366&&k<=end;i++,k=shiftKey(k,type,1)){const r=sumValues(entries.map(([,m])=>historyValue(m,type,k)));rows.push({key:k,...r,expected:entries.length});}return rows;}
function slotPeriod(m,s,period,keys){const a=m.salesV2;if(!object(a))return null;if(period==='lifetime')return salesInteger(s.lifetime);const key={day:'dayKey',week:'weekKey',month:'monthKey'}[period];return a[key]===keys[period]?salesInteger(s[period]):null;}
function eventCategory(message){const s=String(message||'').toLowerCase();if(s.includes('disconnect'))return 'Disconnect';if(s.startsWith('soul orb'))return 'Orb';if(s.startsWith('shop')&&(s.includes('clos')||s.includes('sold out')))return 'Shop closure';if(s.startsWith('shop')&&(s.includes('sale')||s.includes('money image')||s.includes('image changed')))return 'Sale activity';return 'Other';}
function eventRows(entries){return entries.flatMap(([id,m])=>arr(m.events).filter(e=>ts(e.time)!==null).map(e=>({id,m,e,category:eventCategory(e.message),key:[id,e.time,e.slot,String(e.message||'')].join('|')}))).sort((a,b)=>b.e.time-a.e.time);}
// Parse only explicitly committed sale deltas emitted by the frozen desktop.
// N0 is culture-dependent: allow consistent thousands grouping, never decimals.
function eventMoney(text){
 if(typeof text!=='string'||text.length>40)return null;
 const grouped=/^\d{1,3}([,. \u00a0\u202f'])\d{3}(?:\1\d{3})*$/;
 if(!/^\d+$/.test(text)&&!grouped.test(text))return null;
 const digits=text.replace(/[^0-9]/g,'');if(digits.length>19)return null;
 const n=BigInt(digits);return n<=9223372036854775807n?n:null;
}
function saleLogRows(entries,now=Date.now()){
 const seen=new Set(),out=[];
 for(const r of eventRows(entries)){
  // No amounts shown if current snapshot does not publish ledger data (private/unavailable).
  if(!object(r.m.salesV2)||future(r.e.time,now)||seen.has(r.key)||typeof r.e.message!=='string'||/[\r\n]/.test(r.e.message))continue;
  if(!Number.isSafeInteger(r.e.slot)||r.e.slot<1)continue;
  const sale=/^Shop sale \+(.+) \| Total (.+)$/.exec(r.e.message),adjust=/^Shop sold out - reconciled \+(.+)$/.exec(r.e.message);
  if(!sale&&!adjust)continue;
  const delta=eventMoney((sale||adjust)[1]),total=sale?eventMoney(sale[2]):null;
  if(delta===null||delta<=0n||(sale&&(total===null||total<delta)))continue;
  seen.add(r.key);out.push({...r,delta,total,kind:sale?'Sale':'Reconciliation'});
 }
 return out;
}
function csvCell(v){let s=String(v??'');if(/^[\s]*[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
function csv(rows){return rows.map(r=>r.map(csvCell).join(',')).join('\r\n');}
const core={MIN,DAY,STABLE,defaults,settings,arr,validFile,validSnapshot,ts,age,future,syncMinutes,intervalMinutes,limits,machineState,online,freshSlot,modes,connection,amount,salesInteger,shopVerified,livePairs,shopAmount,lastConfirmedMoney,stockAmount,manualStockAmount,reconciledSessionAmount,inventoryRows,sumValues,compareVersion,priority,issues,dashboardSlot,dashboardAttention,salesKeys,periods,validKey,shiftKey,historyValue,currentSales,salesSum,salesRows,slotPeriod,eventCategory,eventRows,saleLogRows,csv};
if(typeof module==='object'&&module.exports)module.exports=core;else root.SoulCore=Object.freeze(core);
})(typeof globalThis!=='undefined'?globalThis:this);
