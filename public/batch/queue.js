import {setupZara, deliver, CHANNELS, selectedChannelMode} from './zara.js';
import { mp4Type, renderProduct } from './render.js';
import { descriptionPanel, productFilename } from './description.js';
const $ = id => document.getElementById(id);
const req = request => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
const open = indexedDB.open('9tube-product-batches', 1);
open.onupgradeneeded = () => { for (const name of ['config','videos']) open.result.createObjectStore(name); };
const db = await req(open);
const read = (store, key) => req(db.transaction(store).objectStore(store).get(key));
function write(stores, apply) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, 'readwrite');
    tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(tx.error || Error('Penyimpanan browser penuh.'));
    apply(tx);
  });
}
let batch, busy = false;
const downloads = new Map();
const expanded = new Set();
const describe = m => $('message').textContent = m;
function display() {
  const displayedBatchId = batch?.id;
  const rows = batch?.items || [];
  const done = rows.filter(x => x.status === 'done').length, failed = rows.filter(x => x.status === 'failed').length;
  $('start').disabled = busy || !rows.length || done === rows.length;
  $('excel').disabled = busy;
  $('start').textContent = busy ? 'Sedang memproses…' : failed ? 'Proses ulang produk yang belum selesai' : 'Proses semua produk';
  describe(batch ? batch.name + ' · ' + done + '/' + rows.length + ' selesai · ' + failed + ' gagal' : 'Pilih file Excel untuk memulai.');
  $('rows').replaceChildren(...rows.map((r, i) => {
    const li = document.createElement('li'), title = document.createElement('strong'), detail = document.createElement('small');
    title.textContent = r.title || 'Nama kosong';
    const marketTag = [r.localeCode || r.country, r.channelName || 'Channel belum dipilih', r.narrationLang].filter(Boolean).join(' · ');
    detail.textContent = [r.sheet + ' · baris ' + r.line, r.price, marketTag, ({done:'Selesai', failed:'Gagal · ' + r.error, running:r.stage || 'Memproses…', ready:'Menunggu'})[r.status]].filter(Boolean).join(' | ');
    li.append(title, detail);
    if (r.status === 'done' || r.hasPrevious) {
      const save = document.createElement('button'); save.textContent = r.status === 'done' ? 'Unduh MP4' : 'Unduh MP4 lama';
      save.style.gridArea = '1 / 2 / span 2 / 3'; save.onclick = async () => {
        try {
          const blob = await read('videos', i);
          if (!blob) throw Error('File tidak tersedia di browser.');
          if (downloads.has(i)) URL.revokeObjectURL(downloads.get(i));
          const url = URL.createObjectURL(blob); downloads.set(i, url);
          const link = document.createElement('a'); link.href = url;
          link.download = productFilename(r, i) + '.mp4'; link.click();
        } catch (err) { describe(err.message); }
      }; li.append(save);
    }
    const panel = descriptionPanel(r, i);
    if (panel) {
      panel.open = expanded.has(i);
      panel.ontoggle = () => {
        if (!panel.isConnected) return;
        if (panel.open) expanded.add(i); else expanded.delete(i);
      };
      li.append(panel);
    }
    if (r.status === 'done') {
      const actions = document.createElement('div');
      actions.style.gridColumn = '1 / -1';
      if (r.zara?.state === 'verified') {
        const video = document.createElement('a');
        video.href = 'https://youtu.be/' + encodeURIComponent(r.zara.videoId);
        video.textContent = 'Buka video YouTube privat';
        actions.append(video);
      } else {
        const send = document.createElement('button');
        send.type = 'button'; send.disabled = busy || r.zara?.state === 'review';
        send.textContent = r.zara ? 'Periksa / lanjutkan unggahan privat' : 'Kirim privat ke Zara';
        send.onclick = () => exclusive(async () => {
          const current = batch?.items[i];
          if (current?.status !== 'done' || current.title !== r.title || current.link !== r.link || batch.id !== displayedBatchId) throw Error('Antrean sudah berubah. Muat ulang halaman.');
          await deliverRow(current, i);
        });
        actions.append(send);
      }
      if (r.zara?.note) {
        const note = document.createElement('small'); note.style.display = 'block';
        note.textContent = r.zara.note; actions.append(note);
      }
      li.append(actions);
    }
    return li;
  }));
}
async function restore() {
  batch = await read('config','batch');
  if (batch && batch.narration !== 'ai-en') {
    for (const row of batch.items) {
      row.hasPrevious = row.status === 'done';
      row.status = 'ready';
    }
    batch.narration = 'ai-en';
  }
  batch?.items.forEach(x => { if (x.status === 'running') x.status = 'ready'; });
  display();
}
async function exclusive(action) {
  if (busy) return;
  busy = true; display();
  let problem;
  try {
    if (!navigator.locks) throw Error('Gunakan Chrome atau Edge terbaru melalui HTTPS.');
    await navigator.locks.request('9tube-excel-run', {ifAvailable:true}, async lock => {
      if (!lock) throw Error('Antrean sedang dipakai di tab lain.');
      await restore(); await action();
    });
  } catch (err) { problem = err.message; }
  finally { busy = false; await restore(); if (problem) describe(problem); }
}
$('excel').onchange = e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  exclusive(async () => {
    if (file.size > 4194304) throw Error('Maksimal 4 MB per Excel.');
    describe('Membaca ' + file.name + '…');
    const res = await fetch('/api/import-products', {method:'POST', body:file, signal:AbortSignal.timeout(45000)});
    const data = await res.json();
    if (!res.ok || !Array.isArray(data.products)) throw Error(data.error || 'Gagal membaca Excel.');
    if (batch && !confirm('Ganti antrean? Semua MP4 lama di browser ini akan dihapus.')) return;
    const next = {id:crypto.randomUUID(), name:file.name, narration:'ai-en', items:data.products.map(p => ({...p, status:'ready'}))};
    await write(['config','videos'], tx => { tx.objectStore('config').put(next,'batch'); tx.objectStore('videos').clear(); });
    downloads.forEach(url => URL.revokeObjectURL(url)); downloads.clear(); expanded.clear(); $('zara-auto').checked = false;
  });
};
async function postJson(path, body, timeout) {
  const response = await fetch(path, {
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify(body), signal:AbortSignal.timeout(timeout)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.ok === false) throw Error(result.error || 'Layanan AI belum tersedia (' + response.status + ').');
  return result;
}
async function narrationForRow(row, context) {
  if (!row.title) throw Error('Nama produk kosong.');
  const mode = selectedChannelMode();
  if (mode !== 'auto' && CHANNELS[mode]) {
    const ch = CHANNELS[mode];
    row.channelKey = ch.key;
    row.channelName = ch.label;
    row.country = ch.country;
    row.localeCode = ch.localeCode;
    row.narrationLang = ch.narrationLang;
    row.voiceId = ch.voiceId;
  }
  const lang = row.narrationLang === 'pt-BR' ? 'pt-BR' : 'en-US';
  const voiceId = row.voiceId || (lang === 'pt-BR' ? 'pt-BR-FranciscaNeural' : 'en-US-AriaNeural');
  if (!row.script) {
    row.stage = lang === 'pt-BR' ? 'Menulis narasi Português Brasil & SEO…' : 'Menulis narasi US English & SEO…';
    display();
    let result;
    try {
      result = await postJson('/api/script', {
        mode: 'batch',
        title: row.title,
        price: row.price,
        link: row.link,
        country: row.country,
        localeCode: row.localeCode,
        narrationLang: lang
      }, 60000);
    } catch (err) {
      if (lang === 'pt-BR') throw err;
      result = await postJson('/api/product-copy', { title: row.title, price: row.price }, 150000);
    }
    if (!result.script) throw Error('Naskah AI kosong.');
    row.script = result.script;
    if (result.seoTitle) row.seoTitle = result.seoTitle;
    if (result.seoDescription) row.seoDescription = result.seoDescription;
    if (result.seoTags) row.seoTags = result.seoTags;
    await write(['config'], tx => tx.objectStore('config').put(batch, 'batch'));
  }
  row.stage = lang === 'pt-BR' ? 'Membuat suara AI (Português Brasil)…' : 'Membuat suara AI (US English)…';
  display();
  const audio = await postJson('/api/tts', { text: row.script, voiceId, speechRate: 1 }, 65000);
  if (!audio.audioBase64) throw Error('Audio narasi kosong.');
  const bytes = Uint8Array.from(atob(audio.audioBase64), c => c.charCodeAt(0));
  return context.decodeAudioData(bytes.buffer);
}
async function deliverRow(row, index) {
  const progress = note => { row.zara = {state:'pending',note}; display(); };
  try {
    progress('Memeriksa izin NEXORA…');
    const outcome = await deliver(row, await read('videos',index), progress);
    row.zara = {state:outcome.state, videoId:outcome.videoId, channelId:outcome.channelId, channelName:outcome.channelName, note:outcome.note || (outcome.state === 'uploading' ? 'Sedang diproses. Periksa lagi sebentar.' : '')};
  } catch (error) { row.zara = {state:'retry',note:error.message}; }
  await write(['config'], tx => tx.objectStore('config').put(batch,'batch'));
  display();
}
setupZara();
$('start').onclick = () => {
  const ctx = new AudioContext();
  const active = ctx.resume();
  exclusive(async () => {
    await active; const mime = mp4Type();
    if (!mime) throw Error('Perekaman MP4 tidak tersedia. Gunakan Chrome atau Edge terbaru.');
    for (const [i,row] of batch.items.entries()) {
      if (row.status === 'done') continue;
      row.status = 'running'; display();
      let blob;
      try {
        const sound = await narrationForRow(row,ctx);
        row.stage = 'Merender video…'; display();
        blob = await renderProduct(row,ctx,sound,mime);
        row.status = 'done'; delete row.error; delete row.hasPrevious;
      }
      catch (err) { row.status = 'failed'; row.error = err.message; }
      await write(['config','videos'], tx => {
        if (blob) tx.objectStore('videos').put(blob,i);
        tx.objectStore('config').put(batch,'batch');
      });
      display();
      if (blob && $('zara-auto').checked) await deliverRow(row, i);
    }
  }).finally(() => ctx.close());
};
await write(['config'], tx => tx.objectStore('config').delete('voice'));
await restore();
