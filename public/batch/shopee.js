import { illustrationFor, mp4Type, renderProduct } from './shopee-render.js';

const $ = id => document.getElementById(id);
const request = operation => new Promise((resolve, reject) => {
  operation.onsuccess = () => resolve(operation.result);
  operation.onerror = () => reject(operation.error);
});
const open = indexedDB.open('9tube-shopee-batch', 1);
open.onupgradeneeded = () => {
  for (const name of ['batch', 'images', 'videos']) open.result.createObjectStore(name);
};
const db = await request(open);
const read = (name, key) => request(db.transaction(name).objectStore(name).get(key));
const write = (names, change) => new Promise((resolve, reject) => {
  const tx = db.transaction(names, 'readwrite');
  tx.oncomplete = resolve;
  tx.onabort = tx.onerror = () => reject(tx.error || Error('Penyimpanan browser penuh.'));
  change(tx);
});
let batch, busy = false, rendering = false, stop = false;
const message = text => { $('message').textContent = text; };
const ensureBatch = () => write(['batch'], tx => tx.objectStore('batch').put(batch, 'current'));
const canAddIllustration = row =>
  row.status === 'done' && !row.hasImage && !['ai', 'photo'].includes(row.visual) && Boolean(illustrationFor(row.title));

function story(row) {
  const title = row.title.split(/\s+/).slice(0, 16).join(' ');
  return `Here's a look at a Shopee listing for ${title}. Review the exact variant, specifications, and current price on the Shopee product page before buying. The affiliate link is in the description. I may earn a commission if you buy through this link.`;
}

async function narration(row, audio) {
  const response = await fetch('/api/tts', {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({text: story(row), voiceId: 'en-US-JennyNeural', speechRate: 1}),
    signal: AbortSignal.timeout(65000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.audioBase64) throw Error(data.error || 'Suara AI belum tersedia.');
  return audio.decodeAudioData(Uint8Array.from(atob(data.audioBase64), char => char.charCodeAt(0)).buffer);
}

function fileName(index, row) {
  const title = row.title.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 75);
  return String(index + 1).padStart(3, '0') + '-' + (title || 'shopee') + '.mp4';
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function button(label, action, secondary = false) {
  const element = document.createElement('button');
  element.textContent = label;
  if (secondary) element.className = 'secondary';
  element.onclick = async () => {
    try { await action(); } catch (error) { message(error.message); }
  };
  return element;
}

function productRow(row, index) {
  const item = document.createElement('li');
  const title = document.createElement('strong');
  const detail = document.createElement('small');
  const actions = document.createElement('div');
  const image = document.createElement('input');
  title.textContent = row.title;
  const status = {ready: 'Siap', running: 'Memproses', done: 'Selesai', failed: 'Gagal: ' + row.error};
  detail.className = 'status';
  const plannedVisual = row.hasImage ? 'photo' : illustrationFor(row.title) ? 'ai' : 'text';
  const visual = row.status === 'done' ? row.visual || (row.hasImage ? 'photo' : 'text') : plannedVisual;
  const visualLabel = {photo: 'Foto produk', ai: 'Ilustrasi AI', text: 'Kartu teks'};
  detail.textContent = [row.shop, row.price, status[row.status], visualLabel[visual]].filter(Boolean).join(' · ');
  image.type = 'file'; image.accept = 'image/jpeg,image/png,image/webp'; image.disabled = busy || row.status === 'done';
  image.setAttribute('aria-label', 'Gambar opsional produk ' + (index + 1));
  image.onchange = async () => {
    const file = image.files[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
      message('Pilih gambar JPG, PNG, atau WEBP hingga 10 MB.'); return;
    }
    await exclusive(async () => {
      if (!batch || batch.items[index]?.link !== row.link || batch.items[index].status === 'done') {
        throw Error('Produk sudah berubah atau sudah selesai dirender.');
      }
      batch.items[index].hasImage = true;
      await write(['images', 'batch'], tx => {
        tx.objectStore('images').put(file, index);
        tx.objectStore('batch').put(batch, 'current');
      });
    });
  };
  actions.className = 'actions';
  actions.append(image);
  if (row.status === 'done') {
    actions.append(button('Unduh MP4', async () => {
      const blob = await read('videos', index);
      if (!blob) throw Error('MP4 tidak ditemukan di browser ini.');
      download(blob, fileName(index, row));
    }), button('Salin deskripsi', async () => {
      const disclosure = row.visual === 'ai' ? '\n\nVisual memakai ilustrasi AI. Detail fisik dan varian mengikuti halaman penjual.' : '';
      await navigator.clipboard.writeText(`${row.title}\n\nLihat produk: ${row.link}\n\nTautan afiliasi. Saya dapat menerima komisi dari pembelian yang memenuhi syarat.${disclosure}`);
      message('Deskripsi dan tautan afiliasi sudah disalin.');
    }, true));
  }
  item.append(title, detail, actions);
  return item;
}

function display() {
  const items = batch?.items || [];
  const done = items.filter(row => row.status === 'done').length;
  const failed = items.filter(row => row.status === 'failed').length;
  $('catalog').disabled = busy;
  $('start').textContent = rendering ? 'Sedang memproses…' : failed ? 'Coba ulang yang belum selesai' : 'Proses semua produk';
  $('start').disabled = busy || done === items.length;
  $('redo').hidden = !items.some(canAddIllustration);
  $('redo').disabled = busy;
  $('stop').hidden = !rendering;
  $('stop').disabled = stop;
  $('products').replaceChildren(...items.map(productRow));
  const skipped = batch?.skipped;
  message(batch ? `${batch.name} · ${done}/${items.length} selesai · ${failed} gagal${skipped?.duplicate ? ` · ${skipped.duplicate} duplikat dilewati` : ''}${skipped?.invalid ? ` · ${skipped.invalid} baris tidak valid` : ''}` : 'Pilih file Shopee untuk memulai.');
}

async function restore() {
  batch = await read('batch', 'current');
  batch?.items.forEach(row => { if (row.status === 'running') row.status = 'ready'; });
}

async function exclusive(work) {
  if (busy) return;
  busy = true; display();
  let problem;
  try {
    if (!navigator.locks) throw Error('Gunakan Chrome atau Edge terbaru melalui HTTPS.');
    await navigator.locks.request('9tube-shopee-batch', {ifAvailable: true}, async lock => {
      if (!lock) throw Error('Batch Shopee sedang dibuka di tab lain.');
      await restore();
      await work();
    });
  } catch (error) { problem = error.message; }
  finally { busy = false; rendering = false; display(); if (problem) message(problem); }
}

$('catalog').onchange = event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  exclusive(async () => {
    if (file.size > 4 * 1024 * 1024) throw Error('Maksimal 4 MB per file.');
    const response = await fetch('/api/import-shopee', {method: 'POST', body: file, signal: AbortSignal.timeout(45000)});
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !Array.isArray(data.products)) throw Error(data.error || 'File Shopee gagal diimpor.');
    if (batch && !confirm('Ganti batch Shopee? Video dan gambar batch ini akan dihapus dari browser.')) return;
    const next = {name: file.name, skipped: data.skipped, items: data.products.map(row => ({...row, status: 'ready'}))};
    await write(['batch', 'images', 'videos'], tx => {
      tx.objectStore('batch').put(next, 'current');
      tx.objectStore('images').clear();
      tx.objectStore('videos').clear();
    });
    batch = next;
  });
};

function runBatch(redo) {
  if (busy) return;
  const audio = new AudioContext();
  const active = audio.resume();
  exclusive(async () => {
    await active;
    const mime = mp4Type();
    if (!mime) throw Error('Render MP4 tidak tersedia. Coba Chrome atau Edge terbaru.');
    rendering = true;
    stop = false;
    for (const [index, row] of batch.items.entries()) {
      if (stop) break;
      if (redo ? !canAddIllustration(row) : row.status === 'done') continue;
      const previous = row.status === 'done';
      row.status = 'running'; display();
      let sound;
      try { sound = await narration(row, audio); }
      catch (error) {
        row.status = previous ? 'done' : 'failed'; row.error = error.message;
        await ensureBatch();
        throw Error('Produksi berhenti karena suara AI gagal: ' + error.message);
      }
      let blob;
      try {
        row.narrationText = story(row);
        const result = await renderProduct(row, await read('images', index), audio, sound, mime);
        blob = result.blob;
        row.visual = result.visual;
        row.status = 'done'; delete row.error;
      } catch (error) {
        row.status = previous ? 'done' : 'failed'; row.error = error.message;
      }
      await write(['batch', 'videos'], tx => {
        if (blob) tx.objectStore('videos').put(blob, index);
        tx.objectStore('batch').put(batch, 'current');
      });
      if (previous && row.error) throw Error('Render ulang gagal. MP4 sebelumnya masih tersedia. ' + row.error);
      display();
    }
  }).finally(() => audio.close());
}

$('start').onclick = () => runBatch(false);
$('redo').onclick = () => runBatch(true);
$('stop').onclick = () => { stop = true; $('stop').disabled = true; };
await restore();
display();
