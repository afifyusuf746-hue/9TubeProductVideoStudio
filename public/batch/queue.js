import {setupZara, deliver, canSend, isConnected, needsSession, selectedChannelMode, CHANNELS} from './zara.js';
import { mp4Type, renderProduct } from './render.js';
import { createZipBlob } from './zip.js';
import { descriptionPanel, productFilename, productDescription } from './description.js';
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
let batch, busy = false, paused = false, stopRequested = false;
const downloads = new Map();
const expanded = new Set();
const selectedIndices = new Set();
const describe = m => $('message').textContent = m;

async function updateStorageInfo() {
  const el = $('storage-info');
  if (!el || !batch?.items?.length) return;
  let totalBytes = 0, count = 0;
  for (let i = 0; i < batch.items.length; i++) {
    if (batch.items[i].status === 'done') {
      const b = await read('videos', i).catch(() => null);
      if (b?.size) { totalBytes += b.size; count++; }
    }
  }
  const mb = (totalBytes / (1024 * 1024)).toFixed(1);
  el.textContent = `MP4 di browser ini: ${count} video (${mb} MiB). Simpan salinan sebelum mengganti Excel.`;
}

function display() {
  const displayedBatchId = batch?.id;
  const rows = batch?.items || [];
  const done = rows.filter(x => x.status === 'done').length, failed = rows.filter(x => x.status === 'failed').length;
  const pendingUpload = rows.filter(canSend).length;
  const verified = rows.filter(r => r.status === 'done' && r.zara?.state === 'verified').length;
  const review = done - pendingUpload - verified;
  for (const i of selectedIndices) if (!canSend(rows[i])) selectedIndices.delete(i);
  for (const id of ['zara-channel','zara-schedule','zara-auto','zara-connect','zara-refresh-channels']) {
    $(id).disabled = busy || (id === 'zara-auto' && !isConnected());
  };
  $('start').disabled = busy || !rows.length || done === rows.length;
  $('excel').disabled = busy;
  $('backup').disabled = busy;
  if ($('zara-send-all')) $('zara-send-all').disabled = busy || !pendingUpload;
  if ($('zara-send-selected')) $('zara-send-selected').disabled = busy || !selectedIndices.size;
  if ($('zara-retry-failed')) $('zara-retry-failed').disabled = busy || !rows.some(x => canSend(x) && x.zara?.state === 'retry');
  if ($('auto-pause')) $('auto-pause').disabled = !busy || paused;
  if ($('auto-resume')) $('auto-resume').disabled = !busy || !paused;
  if ($('auto-stop')) $('auto-stop').disabled = !busy;
  $('start').textContent = busy ? (paused ? 'Automation Dijeda…' : 'Sedang memproses…') : failed ? 'Proses ulang produk yang belum selesai' : 'Mulai render';
  describe(batch ? batch.name + ' · ' + done + '/' + rows.length + ' video selesai · ' + pendingUpload + ' belum dikirim · ' + verified + ' terverifikasi · ' + review + ' perlu diperiksa · ' + failed + ' gagal render' : 'Pilih file Excel untuk memulai.');
  $('rows').replaceChildren(...rows.map((r, i) => {
    const li = document.createElement('li'), title = document.createElement('strong'), detail = document.createElement('small');
    if (canSend(r)) {
      const cb = document.createElement('input');
      cb.type = 'checkbox'; cb.disabled = busy;
      cb.checked = selectedIndices.has(i);
      cb.style.marginRight = '.45rem';
      cb.onchange = () => { if (cb.checked) selectedIndices.add(i); else selectedIndices.delete(i); if ($('zara-send-selected')) $('zara-send-selected').disabled = busy || !selectedIndices.size; };
      title.append(cb);
    }
    title.append(document.createTextNode(r.title || 'Nama kosong'));
    const marketTag = [r.localeCode || r.country, r.channelName || 'Nexora Finds USA', r.narrationLang].filter(Boolean).join(' · ');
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
      if (r.zara?.state === 'verified' && /^[\w-]{11}$/.test(r.zara.videoId || '')) {
        const video = document.createElement('a');
        video.href = 'https://youtu.be/' + encodeURIComponent(r.zara.videoId);
        video.textContent = 'Buka video YouTube';
        actions.append(video);
      } else {
        const send = document.createElement('button');
        send.type = 'button'; send.disabled = busy || !canSend(r);
        send.textContent = !canSend(r) ? 'Periksa riwayat Zara' : $('zara-schedule').checked ? 'Kirim dan jadwalkan' : 'Kirim privat ke Zara';
        send.onclick = () => exclusive(async () => {
          const current = batch?.items[i];
          if (current?.status !== 'done' || current.title !== r.title || current.link !== r.link || batch.id !== displayedBatchId) throw Error('Antrean sudah berubah. Muat ulang halaman.');
          await deliverRow(current, i);
        });
        actions.append(send);
      }
      if (r.zara?.note) {
        const note = document.createElement('small'); note.style.display = 'block';
        note.textContent = r.zara.note === needsSession && isConnected()
          ? 'Izin sesi kini aktif. Video ini belum dikirim.'
          : (r.zara.state === 'retry' ? 'Percobaan terakhir: ' : '') + r.zara.note; actions.append(note);
      }
      li.append(actions);
    }
    return li;
  }));
}
async function restore() {
  batch = await read('config','batch');
  // Legacy narration flags must never invalidate existing MP4s or trigger a re-render.
  if (batch && !batch.narration) batch.narration = 'ai-en';
  batch?.items.forEach(x => { if (x.status === 'running') x.status = 'ready'; });
  restoreSchedulePreference();
  display();
}
async function exclusive(action) {
  if (busy) return;
  const expected = batch?.id;
  $('delivery-status').textContent = '';
  busy = true; display();
  let problem;
  try {
    if (!navigator.locks) throw Error('Gunakan Chrome atau Edge terbaru melalui HTTPS.');
    await navigator.locks.request('9tube-excel-run', {ifAvailable:true}, async lock => {
      if (!lock) throw Error('Antrean sedang dipakai di tab lain.');
      await restore();
      if (batch?.id !== expected) {
        selectedIndices.clear();
        throw Error('Antrean sudah berubah di tab lain. Periksa kembali pilihan video.');
      }
      await action();
    });
  } catch (err) { problem = err.message; }
  finally {
    busy = false;
    await restore();
    if (problem) $('delivery-status').textContent = 'Dihentikan: ' + problem;
  }
}
// Small batches keep memory bounded on phones. Do not transmit the files.
$('backup').onclick = () => exclusive(async () => {
  const entries = [];
  let bytes = 0;
  for (const i of [...selectedIndices].sort((a,b) => a-b)) {
    const row = batch.items[i];
    const blob = await read('videos', i);
    if (!blob?.size) throw Error('MP4 tidak ditemukan untuk video ' + (i + 1));
    bytes += blob.size;
    if (bytes > 80 * 1024 * 1024) throw Error('Pilih lebih sedikit video untuk ZIP (maks. 80 MiB).');
    const name = productFilename(row,i);
    entries.push({name:name+'.mp4',blob}, {name:name+'.txt',blob:new Blob([
      (row.seoTitle || row.title) + '\n\n' + productDescription(row)
    ])});
  }
  if (!entries.length) throw Error('Centang video untuk dicadangkan.');
  const link = document.createElement('a');
  const url = URL.createObjectURL(await createZipBlob(entries));
  link.href = url;
  link.download = '9Tube-' + Date.now() + '.zip';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  $('delivery-status').textContent = 'Periksa ZIP di Unduhan. Tidak ada video yang dikirim.';
});

$('excel').onchange = e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  exclusive(async () => {
    if (file.size > 4194304) throw Error('Maksimal 4 MB per Excel.');
    describe('Membaca ' + file.name + '…');
    const res = await fetch('/api/import-products', {method:'POST', body:file, signal:AbortSignal.timeout(45000)});
    const data = await res.json();
    if (!res.ok || !Array.isArray(data.products)) throw Error(data.error || 'Gagal membaca Excel.');
    if (batch && !confirm('Ganti antrean? Semua MP4 lama di browser ini akan dihapus. Pastikan cadangan sudah tersimpan.')) return;
    const next = {id:crypto.randomUUID(), name:file.name, narration:'ai-en', items:data.products.map(p => ({...p, status:'ready'}))};
    await write(['config','videos'], tx => { tx.objectStore('config').put(next,'batch'); tx.objectStore('videos').clear(); });
    downloads.forEach(url => URL.revokeObjectURL(url)); downloads.clear(); expanded.clear(); selectedIndices.clear(); $('zara-schedule').checked = false; await restore(); await updateStorageInfo(); $('zara-auto').checked = false;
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
async function waitIfPaused() {
  while (paused && !stopRequested) {
    await new Promise(r => setTimeout(r, 400));
  }
}

// A preference is scoped to the exact batch and selected target. It never starts uploads.
function restoreSchedulePreference() {
  const consent = batch?.publicationConsent;
  $('zara-schedule').checked = Boolean(consent?.version === 1 && consent.batchId === batch.id &&
    consent.mode === selectedChannelMode() && consent.approved === true);
}
function optionsForRun() {
  return {mode:selectedChannelMode(), budget:new Map(), schedulePublish:$('zara-schedule').checked};
}

async function deliverRow(row, index, run = optionsForRun(), slotIndex = 0) {
  if (!canSend(row)) throw Error('Video ini perlu diperiksa di riwayat Zara, bukan dikirim ulang.');
  const progress = note => { $('delivery-status').textContent = 'Video ' + (index + 1) + ': ' + note; };
  progress('Memeriksa sesi, channel, dan kuota…');
  let out;
  try {
    const beforeSend = async () => {
      row.zara = {state:'review',note:'Pengiriman dimulai. Periksa riwayat Zara jika proses terputus.'};
      await write(['config'], tx => tx.objectStore('config').put(batch,'batch'));
    };
    out = await deliver(row, await read('videos',index), progress, {...run, slotIndex, beforeSend});
  } catch (err) {
    throw Error('Video ' + (index + 1) + ' — ' + err.message);
  }
  const ok = out.state === 'verified' && /^[\w-]{11}$/.test(out.videoId || '');
  row.zara = {
    state: ok ? 'verified' : 'review',
    videoId: out.videoId,
    channelId: out.channelId,
    channelName: out.channelName,
    publishAt: out.publishAt || null,
    note: ok ? (out.publishAt ? 'Terjadwal: ' + new Date(out.publishAt).toLocaleString('id-ID') : '')
      : (out.note || 'Belum terverifikasi. Periksa riwayat Zara dan YouTube Studio.')
  };
  await write(['config'], tx => tx.objectStore('config').put(batch,'batch'));
  selectedIndices.delete(index);
  display();
  if (!ok) throw Error(row.zara.note);
  progress('ID YouTube terverifikasi.');
}

async function deliverBatchIndices(indices) {
  stopRequested = false;
  paused = false;
  let slotIndex = 0;
  const run = optionsForRun();
  for (const i of indices) {
    if (stopRequested) break;
    await waitIfPaused();
    if (stopRequested) break;
    const row = batch?.items?.[i];
    if (!canSend(row)) continue;
    await deliverRow(row, i, run, slotIndex++);
  }
}

setupZara(() => {
  $('delivery-status').textContent = 'Izin sesi diterima. Belum ada pengiriman baru.';
  display();
});
if ($('auto-pause')) $('auto-pause').onclick = () => { paused = true; display(); };
if ($('auto-resume')) $('auto-resume').onclick = () => { paused = false; display(); };
if ($('auto-stop')) $('auto-stop').onclick = () => { stopRequested = true; paused = false; describe('Automation dihentikan oleh CEO.'); display(); };
if ($('zara-send-all')) $('zara-send-all').onclick = () => exclusive(async () => {
  const indices = (batch?.items || []).map((r, i) => (canSend(r) ? i : -1)).filter(i => i >= 0);
  await deliverBatchIndices(indices);
});
if ($('zara-send-selected')) $('zara-send-selected').onclick = () => exclusive(async () => {
  await deliverBatchIndices([...selectedIndices].sort((a, b) => a - b));
});
if ($('zara-retry-failed')) $('zara-retry-failed').onclick = () => exclusive(async () => {
  const indices = (batch?.items || []).map((r, i) => (canSend(r) && r.zara?.state === 'retry' ? i : -1)).filter(i => i >= 0);
  await deliverBatchIndices(indices);
});
$('start').onclick = () => {
  const ctx = new AudioContext();
  const active = ctx.resume();
  stopRequested = false;
  paused = false;
  exclusive(async () => {
    await active; const mime = mp4Type();
    if (!mime) throw Error('Perekaman MP4 tidak tersedia. Gunakan Chrome atau Edge terbaru.');
    let slotIndex = 0;
    const run = optionsForRun();
    for (const [i,row] of batch.items.entries()) {
      if (stopRequested) break;
      await waitIfPaused();
      if (stopRequested) break;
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
      if (blob && $('zara-auto').checked && !stopRequested) {
        try { await deliverRow(row, i, run, slotIndex++); }
        catch (err) {
          $('zara-auto').checked = false;
          $('delivery-status').textContent = 'Pengiriman dijeda, render berlanjut: ' + err.message;
        }
      }
    }
    await updateStorageInfo();
  }).finally(() => ctx.close());
};
$('zara-schedule').checked = false;
$('zara-channel').onchange = () => { restoreSchedulePreference(); display(); };
$('zara-schedule').onchange = async () => {
  const wanted = $('zara-schedule').checked;
  const mode = selectedChannelMode();
  if (wanted && (!batch || !confirm('Simpan persetujuan jadwal 06:00, 09:00, 23:00 WIB (maks. 3 per hari per channel) untuk batch dan target ini? Tidak ada pengiriman otomatis hanya karena pengaturan disimpan.'))) {
    restoreSchedulePreference(); display(); return;
  }
  await exclusive(async () => {
    if (!batch) return;
    batch.publicationConsent = wanted ? {version:1, batchId:batch.id, mode, approved:true} : null;
    await write(['config'], tx => tx.objectStore('config').put(batch,'batch'));
    $('delivery-status').textContent = wanted
      ? 'Izin jadwal disimpan untuk batch dan target ini. Pengiriman tetap perlu dimulai.'
      : 'Izin jadwal dicabut untuk pengiriman berikutnya. Jadwal yang sudah diterima YouTube tidak dibatalkan.';
  });
};
await restore();
await updateStorageInfo();
