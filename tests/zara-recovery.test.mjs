// Offline harness: no real accounts, MP4s, network requests or timers for uploads.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../public/batch/index.html',import.meta.url),'utf8');
const pending={}; const ids={};
const fake=()=>({style:{},textContent:'',children:[],value:'',checked:false,
  replaceChildren(...nodes){this.children=nodes},append(...nodes){this.children.push(...nodes)},
  addEventListener(k,cb){this[k]=cb},setAttribute(){},click(){return this.onclick?.()}});
for(const [,id] of html.matchAll(/\sid="([^"]+)"/g)) ids[id]=fake();
const el=id=>ids[id];
el('zara-channel').value='auto';
globalThis.document={getElementById:el,createElement:fake,createTextNode:t=>t,addEventListener(){}};
const office='https://nexora-ai-holding.vercel.app';
const calls=[];let statusRequests=0,lastTicket;
const config={used:20,limit:20,connected:true,ticket:true,mode:'ok',channel:'UCnouNQf2q1xneGj70ensy-Q'};
const emit=(data,origin=office,source=popup)=>pending.message({data,origin,source});
const popup={closed:false,postMessage(m,origin){
  assert.equal(origin,office);if(m.type==='zara-ping')return;assert.equal(m.type,'zara-authorize');
  calls.push('ticket');lastTicket=m.id;if(config.ticket==='slow')return;
  if(config.ticket==='temporary'){queueMicrotask(()=>emit({type:'zara-ticket',id:m.id,error:'Izin gagal',errorCode:'TEMPORARY'}));return;}
  queueMicrotask(()=>emit({type:'zara-ticket',id:m.id,data:config.ticket?{ticket:'fixture'}:null}));
}};
globalThis.window={open:()=>popup,addEventListener(k,fn){pending[k]=fn}};
globalThis.confirm=()=>true;
Object.defineProperty(navigator,'locks',{value:{request:async(k,opts,fn)=>fn({})}});
const items=Array.from({length:59},(_,i)=>({title:'Test video '+i,link:'https://example.org/'+i,status:'done',
  zara:{state:'retry',note:'Klik Hubungkan NEXORA dan izinkan sesi terlebih dahulu.'}}));
const store={config:new Map([['batch',{id:1,name:'demo.xls',narration:'ai-en',items}]]),
  videos:new Map(items.map((_,i)=>[i,new Blob(['mock-'+i],{type:'video/mp4'})]))};
const rows=()=>store.config.get('batch').items;
function req(result){const r={result};queueMicrotask(()=>r.onsuccess());return r}
const db={transaction(stores,mode){
  const tx={objectStore:name=>({
    get:k=>req(structuredClone(store[name].get(k))),
    put:(v,k)=>{assert.equal(name,'config');store[name].set(k,structuredClone(v))}})};
  if(mode==='readwrite') queueMicrotask(()=>tx.oncomplete());
  return tx;
}};
globalThis.indexedDB={open:()=>req(db)};
const json=(data,status=200)=>Response.json(data,{status});
globalThis.fetch=async(url,opts)=>{
  if(url.endsWith('/channels')){
    statusRequests++;
    if(config.failures>0){config.failures--;return json({},503);}
    if(config.http)return json({},config.http);
    if(config.used==='down')return json({},503);
    return json({channels:{nexora_finds_usa:{connected:config.connected,youtubeChannelId:config.channel,
      todayUploaded:config.used,dailyLimit:config.limit}}});
  }
  if(url==='https://example.org/put'){
    calls.push('put');assert.equal(opts.method,'PUT');assert.ok(opts.body.size);return json({});
  }
  assert.ok(url.endsWith('/private'));
  const data=JSON.parse(opts.body);
  assert.equal(data.schedulePublish,false);
  assert.equal(data.channelId,'UCnouNQf2q1xneGj70ensy-Q');
  calls.push(data.action);
  if(data.action==='prepare'){
    if(config.mode==='existing')return json({state:'verified',videoId:'testVideo01'});
    return json({uploadUrl:'https://example.org/put'});
  }
  assert.ok(rows().some(r=>r.zara?.note?.includes('Pengiriman dimulai')));
  if(config.mode==='lost')throw Error('lost reply');
  return json({state:'verified',videoId:'testVideo02'});
};
await import('../public/batch/queue.js');
const {isConnected,canSend,refreshChannelsStatus,resolveTargetChannel}=await import('../public/batch/zara.js');
const tick=()=>new Promise(r=>setImmediate(r));
const run=async(expected,actions=[])=>{
  calls.length=0;
  await el('zara-send-all').click();
  assert.match(el('delivery-status').textContent,expected);
  assert.deepEqual(calls,actions);
};
const connect=async()=>{popup.closed=false;el('zara-connect').click();emit({type:'zara-connected',expiresAt:Date.now()+7200000});await tick()};
test('restore 59 local files, private default',()=>{
  assert.match(el('storage-info').textContent,/59 video/);
  assert.doesNotMatch(html,/id="zara-schedule"[^>]*checked/);
  assert.equal(el('zara-schedule').checked,false);
});
test('no session: stop before requesting tickets; preserve batch',async()=>{
  await run(/Hubungkan NEXORA/);assert.deepEqual(rows(),items);
});
test('ignore unrelated origin and window',()=>{
  el('zara-connect').click();emit({type:'zara-connected'},'https://example.org');
  emit({type:'zara-connected'},office,{});assert.equal(isConnected(),false);
});
test('reconnect distinguishes historical warning from session state',async()=>{
  await connect();assert.ok(isConnected());
  assert.match(el('rows').children[0].children.at(-1).children.at(-1).textContent,/kini aktif/);
});
test('20 of 20: no ticket, no transfer, no mutation',async()=>{
  await run(/Batas unggah/);assert.deepEqual(rows(),items);
});
test('unknown status cannot trigger upload',async()=>{
  config.used='down';await run(/memeriksa kuota/);
  config.used=null;await run(/Kuota belum/);
});
test('wrong channel and missing OAuth stop before tickets',async()=>{
  config.used=0;config.connected=false;await run(/belum terhubung/);
  config.connected=true;const id=config.channel;config.channel='other';await run(/ID channel/);config.channel=id;
});
test('one slot: exactly one private send despite unchanged server counters',async()=>{
  config.used=19;await run(/Batas unggah/,['ticket','prepare','put','send']);
  assert.equal(rows()[0].zara.state,'verified');assert.equal(rows().filter(canSend).length,58);
});
test('unknown response quarantined, no retries on review/verified',async()=>{
  config.used=0;config.mode='lost';await run(/Periksa riwayat/,['ticket','prepare','put','send']);
  assert.equal(rows()[1].zara.state,'review');assert.equal(rows().filter(canSend).length,57);
});
test('existing ID from prepare: no new PUT or send',async()=>{
  config.mode='existing';calls.length=0;
  const cb=el('rows').children[2].children[0].children[0];cb.checked=true;cb.onchange();
  await el('zara-send-selected').click();assert.deepEqual(calls,['ticket','prepare']);
  assert.equal(rows()[2].zara.videoId,'testVideo01');
});
test('invalid ticket stops batch and clears authorization',async()=>{
  config.ticket=false;await run(/Izin pengiriman/,['ticket']);assert.equal(isConnected(),false);
});
test('popup closed, revoked or refreshed: fail closed',async()=>{
  await connect();popup.closed=true;await run(/Hubungkan NEXORA/);
  await connect();emit({type:'zara-disconnected'});await run(/Hubungkan NEXORA/);
  assert.equal(rows().filter(canSend).length,56);assert.equal(store.videos.size,59);
});
test('stale batch in second tab cannot send',async()=>{
  store.config.get('batch').id=2;await run(/tab lain/);
});
test('ZIP contains selected local video and description only',async()=>{
  const cb=el('rows').children[3].children[0].children[0];cb.checked=true;cb.onchange();
  const oldTimer=globalThis.setTimeout, oldUrl=URL.createObjectURL;
  let zip;
  try{
    globalThis.setTimeout=()=>0;URL.createObjectURL=blob=>{zip=blob;return 'blob:fixture'};
    calls.length=0;await el('backup').click();
  }finally{globalThis.setTimeout=oldTimer;URL.createObjectURL=oldUrl}
  assert.deepEqual(calls,[]);assert.equal(zip.type,'application/zip');
  const bytes=Buffer.from(await zip.arrayBuffer());assert.equal(bytes.readUInt16LE(bytes.length-12),2);
  assert.ok(bytes.includes('mock-3'));assert.ok(!bytes.includes('mock-4'));
});
test('legacy narration flag never requeues a completed render',async()=>{
  store.config.get('batch').narration='older';
  await run(/Hubungkan NEXORA/);
  assert.match(el('message').textContent,/59\/59/);
});
test('missing asset fails QC before any ticket',async()=>{
  await connect();config.ticket=true;
  const original=store.videos.get(3);
  store.videos.delete(3);
  try {await run(/MP4 tidak ditemukan/)} finally {store.videos.set(3,original)}
});

test('concurrent channel checks share one request and recover transient 503',async()=>{
  await connect();await refreshChannelsStatus();
  config.used=0;config.failures=1;const before=statusRequests;
  const a=refreshChannelsStatus(), b=refreshChannelsStatus();
  assert.equal(a,b);assert.equal(await a,true);assert.equal(await b,true);
  assert.equal(statusRequests-before,2);
  assert.equal(resolveTargetChannel({}).available,20);
});
test('429 or auth refusal never retries or uses stale quota',async()=>{
  for(const status of [429,401,403]){
    config.http=status;const before=statusRequests;
    assert.equal(await refreshChannelsStatus(),false);
    assert.equal(statusRequests-before,1);
    assert.throws(()=>resolveTargetChannel({}),/belum tersedia/);
  }
  config.http=0;assert.equal(await refreshChannelsStatus(),true);
});
test('ticket timeout preserves live grant; no transfer or blind retry',async()=>{
  await connect();config.ticket='slow';config.used=0;
  const oldTimer=globalThis.setTimeout;
  let delay;
  try{
    globalThis.setTimeout=(fn,ms,...args)=>{
      if(ms>=89000&&ms<=90000){delay=ms;queueMicrotask(fn);return 0;}
      return oldTimer(fn,ms,...args);
    };
    await run(/Respons izin NEXORA terlambat/,['ticket']);
    assert.ok(delay>=89000);assert.ok(isConnected());
    emit({type:'zara-ticket',id:lastTicket,data:{ticket:'late'}});
    assert.ok(isConnected());assert.equal(store.videos.size,59);
  }finally{globalThis.setTimeout=oldTimer;config.ticket=true;}
});
test('temporary ticket error does not disconnect or send',async()=>{
  await connect();config.ticket='temporary';config.used=0;
  await run(/belum dapat merespons/,['ticket']);assert.ok(isConnected());
  config.ticket=true;
});
test('expired or missing grant never authorizes',async()=>{
  for(const expiresAt of [undefined,Date.now()-1,Date.now()+7300000]){
    el('zara-connect').click();emit({type:'zara-connected',expiresAt});
    assert.equal(isConnected(),false);await run(/Hubungkan NEXORA/);
  }
});
test('schedule consent survives failed run and ZIP, but cannot schedule on legacy server',async()=>{
  await connect(); config.ticket=true;config.used=0;
  el('zara-schedule').checked=true;
  await el('zara-schedule').onchange();
  assert.equal(store.config.get('batch').publicationConsent.approved,true);
  assert.equal(el('zara-schedule').checked,true);
  await run(/slot permanen/);
  assert.equal(el('zara-schedule').checked,true);
  el('zara-channel').value='adhella';el('zara-channel').onchange();
  assert.equal(el('zara-schedule').checked,false);
  el('zara-channel').value='auto';el('zara-channel').onchange();
  assert.equal(el('zara-schedule').checked,true);
  el('zara-schedule').checked=false;await el('zara-schedule').onchange();
  assert.equal(store.config.get('batch').publicationConsent,null);
});

test('channel links use validated connected channel IDs, no login spoofing or uploads',async()=>{
 config.connected=true;config.used=0;config.channel='UCnouNQf2q1xneGj70ensy-Q';config.http=0;
 calls.length=0;
 await refreshChannelsStatus();
 const links=el('zara-channel-links').children[0].children.filter(x=>typeof x==='object');
 assert.deepEqual(links.map(a=>a.href),['https://www.youtube.com/channel/'+config.channel,'https://studio.youtube.com/channel/'+config.channel]);
 assert.ok(links.every(a=>a.target==='_blank'&&a.rel==='noopener noreferrer'));assert.deepEqual(calls,[]);
 config.channel='https://wrong.invalid';await refreshChannelsStatus();assert.equal(el('zara-channel-links').children.length,0);
 config.channel='UCnouNQf2q1xneGj70ensy-Q';config.connected=false;await refreshChannelsStatus();assert.equal(el('zara-channel-links').children.length,0);
 config.connected=true;await refreshChannelsStatus();config.http=429;await refreshChannelsStatus();assert.equal(el('zara-channel-links').children.length,0);
});
