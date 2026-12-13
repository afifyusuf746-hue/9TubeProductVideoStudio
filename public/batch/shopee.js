import {
  buildThreeScenePrompts,
  cleanProductName,
  detectProductCategory,
  generateAiProductScenes
} from './shopee-ai-image.js';
import { illustrationFor, mp4Type, renderProduct } from './shopee-render.js';
import { createZipBlob } from './zip.js';
import { canSend, deliver, isConnected, setupZara } from './zara.js';

const $ = (id) => document.getElementById(id);
const request = (operation) =>
  new Promise((resolve, reject) => {
    operation.onsuccess = () => resolve(operation.result);
    operation.onerror = () => reject(operation.error);
  });

const open = indexedDB.open('9tube-shopee-batch', 2);
open.onupgradeneeded = () => {
  const dbRef = open.result;
  for (const name of ['batch', 'images', 'ai_images', 'videos']) {
    if (!dbRef.objectStoreNames.contains(name)) dbRef.createObjectStore(name);
  }
};
const db = await request(open);
const read = (name, key) => request(db.transaction(name).objectStore(name).get(key));
const write = (names, change) =>
  new Promise((resolve, reject) => {
    const tx = db.transaction(names, 'readwrite');
    tx.oncomplete = resolve;
    tx.onabort = tx.onerror = () => reject(tx.error || Error('Penyimpanan browser penuh.'));
    change(tx);
  });

let batch,
  busy = false,
  rendering = false,
  stop = false,
  userAudioFile = null;

const previewUrls = new Map();
const SCENE_KEYS = ['closeup', 'detail', 'usage', 'promo'];
const SCENE_LABELS = { closeup: 'Close-Up', detail: 'Detail', usage: 'Pakai', promo: 'Promosi' };

const message = (text) => {
  $('message').textContent = text;
};
const ensureBatch = () => write(['batch'], (tx) => tx.objectStore('batch').put(batch, 'current'));
const hasOriginalImage = (row) => Boolean(row?.hasImage || row?.image);

function selectedVoice() {
  return $('voice-select')?.value || 'id-ID-GadisNeural';
}

function selectedPlatform() {
  return $('platform-select')?.value || 'youtube_adhella';
}

function selectedStyle() {
  return $('style-select')?.value || 'natural';
}

function selectedConcurrency() {
  return Math.max(1, Math.min(3, Number($('concurrency-select')?.value) || 2));
}

function story(row) {
  const voice = selectedVoice();
  const isId = voice.startsWith('id-') || voice === 'custom-audio';
  const cleanTitle = cleanProductName(row.title).split(/\s+/).slice(0, 14).join(' ');
  const priceText = row.price ? (isId ? ` Dengan harga ${row.price}.` : ` Listed at ${row.price}.`) : '';
  const platform = selectedPlatform();

  if (isId) {
    const style = selectedStyle();
    const intro =
      style === 'cinematic'
        ? `Temukan detail terbaik dari ${cleanTitle}.${priceText}`
        : style === 'product_review'
          ? `Ulasan singkat produk Shopee: ${cleanTitle}.${priceText} Perhatikan detail material dan fungsinya untuk pemakaian harian.`
          : style === 'soft_selling'
            ? `Sedang mencari ${cleanTitle}?${priceText} Pilihan praktis yang layak Anda cek spesifikasinya hari ini.`
            : `Halo! Yuk lihat rekomendasi produk Shopee pilihan: ${cleanTitle}.${priceText}`;
    const cta =
      platform === 'facebook_adhella'
        ? 'Cek tautan produk resmi di kolom komentar atau caption Facebook Adhella.'
        : platform === 'shopee_affiliate'
          ? 'Klik keranjang kuning atau tautan afiliasi Shopee untuk cek varian dan stok terbaru.'
          : 'Cek tautan produk Shopee di deskripsi video YouTube Adhella Aulya sebelum membeli.';
    return `${intro} Spesifikasi lengkap dan varian resmi tersedia di halaman penjual. ${cta} Tautan ini adalah tautan afiliasi.`;
  }

  return `Take a look at this featured Shopee product: ${cleanTitle}.${priceText} Review the exact variant, specifications, and current price on the Shopee product page before buying. The affiliate link is in the description. I may earn a commission if you purchase through this link.`;
}

function buildSeoMetadata(row) {
  const cleanTitle = cleanProductName(row.title);
  const category = detectProductCategory(cleanTitle, row.category);
  const hashtagsByCategory = {
    automotive: '#otomotif #aksesorismobil #shopeehaul #racunshopee #adhella',
    fashion: '#fashionwanita #ootd #shopeehaul #racunshopee #adhella',
    kitchen: '#peralatandapur #masakpraktis #shopeehaul #racunshopee #adhella',
    household: '#peralatanrumahtangga #homeorganizer #shopeehaul #racunshopee #adhella',
    electronics: '#elektronik #gadgetmurah #shopeehaul #racunshopee #adhella',
    general: '#shopeehaul #racunshopee #produkunik #adhella #shopeeaffiliate'
  };
  const platformLabel =
    selectedPlatform() === 'facebook_adhella'
      ? 'Facebook Adhella'
      : selectedPlatform() === 'shopee_affiliate'
        ? 'Shopee Affiliate'
        : 'YouTube Adhella Aulya';

  const aiDisclosure =
    row.image_source === 'ai_generated'
      ? '\nCatatan Transparansi: Visual video menggunakan ilustrasi AI sebagai gambaran produk. Detail fisik, warna, dan varian mengikuti halaman resmi penjual di Shopee.'
      : '';

  const seoTitle = `${cleanTitle.slice(0, 82)} | Review & Promo Shopee`;
  const description = `${cleanTitle}${row.price ? `\nHarga saat ekspor: ${row.price}` : ''}${row.shop ? `\nToko: ${row.shop}` : ''}\nKanal: ${platformLabel}\n\nLihat produk di Shopee: ${row.link}\n\nKeterangan Afiliasi: Tautan di atas adalah tautan afiliasi Shopee. Kami dapat menerima komisi dari pembelian yang memenuhi syarat tanpa biaya tambahan bagi pembeli.${aiDisclosure}\n\n${hashtagsByCategory[category] || hashtagsByCategory.general}`;
  return { seoTitle, description, hashtags: hashtagsByCategory[category] || hashtagsByCategory.general };
}

async function fetchTtsBuffer(text, voiceId, audioCtx) {
  const response = await fetch('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, voiceId, speechRate: 1 }),
    signal: AbortSignal.timeout(65000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.audioBase64) throw Error(data.error || `HTTP ${response.status} TTS gagal.`);
  return audioCtx.decodeAudioData(Uint8Array.from(atob(data.audioBase64), (c) => c.charCodeAt(0)).buffer);
}

async function narrationForRow(row, audioCtx) {
  const voice = selectedVoice();
  if (voice === 'custom-audio') {
    if (!userAudioFile) throw Error('Pilih file rekaman suara MP3 atau WAV terlebih dahulu.');
    const buf = await userAudioFile.arrayBuffer();
    return audioCtx.decodeAudioData(buf);
  }
  return fetchTtsBuffer(story(row), voice, audioCtx);
}

function fileName(index, row, ext = 'mp4') {
  const title = row.title.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 72);
  return String(index + 1).padStart(3, '0') + '-' + (title || 'shopee') + '.' + ext;
}

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function button(label, action, cls = '') {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = label;
  if (cls) element.className = cls;
  element.onclick = async () => {
    try {
      await action();
    } catch (error) {
      message(error.message);
    }
  };
  return element;
}

async function readCachedScenes(index) {
  const scenes = {};
  for (const key of SCENE_KEYS) {
    const blob = await read('ai_images', `${index}:${key}`).catch(() => null);
    if (blob instanceof Blob && blob.size > 1024) scenes[key] = blob;
  }
  return scenes;
}

async function saveGeneratedScenes(index, generatedScenes) {
  if (!generatedScenes) return 0;
  let savedCount = 0;
  await write(['ai_images'], (tx) => {
    const store = tx.objectStore('ai_images');
    for (const key of SCENE_KEYS) {
      const entry = generatedScenes[key];
      if (entry?.blob instanceof Blob && entry.blob.size > 1024) {
        store.put(entry.blob, `${index}:${key}`);
        savedCount++;
      }
    }
  });
  return savedCount;
}

async function hydrateSceneStrip(stripEl, row, index) {
  const oldUrls = previewUrls.get(index) || [];
  oldUrls.forEach((u) => URL.revokeObjectURL(u));
  const createdUrls = [];

  const uploadedFile = row.hasImage ? await read('images', index).catch(() => null) : null;
  const cachedScenes = await readCachedScenes(index);
  const staticIllus = illustrationFor(row.title);

  const boxes = SCENE_KEYS.map((sceneKey) => {
    const box = document.createElement('div');
    box.className = 'thumb-box';
    const tag = document.createElement('span');
    tag.className = 'thumb-tag';
    tag.textContent = SCENE_LABELS[sceneKey];

    if (uploadedFile && sceneKey === 'main') {
      const url = URL.createObjectURL(uploadedFile);
      createdUrls.push(url);
      const img = document.createElement('img');
      img.src = url;
      img.alt = 'Foto asli';
      box.append(img, tag);
    } else if (row.image && sceneKey === 'main') {
      const img = document.createElement('img');
      img.src = '/api/image-proxy?url=' + encodeURIComponent(row.image);
      img.alt = 'Foto Shopee';
      box.append(img, tag);
    } else if (cachedScenes[sceneKey]) {
      const url = URL.createObjectURL(cachedScenes[sceneKey]);
      createdUrls.push(url);
      const img = document.createElement('img');
      img.src = url;
      img.alt = `AI ${SCENE_LABELS[sceneKey]}`;
      box.append(img, tag);
    } else if (staticIllus && sceneKey === 'main') {
      const img = document.createElement('img');
      img.src = new URL(staticIllus, import.meta.url).href;
      img.alt = 'Ilustrasi lokal';
      box.append(img, tag);
    } else {
      box.textContent = row.imageStatus === 'failed' ? 'Gagal' : 'Menunggu';
      box.append(tag);
    }
    return box;
  });

  previewUrls.set(index, createdUrls);
  stripEl.replaceChildren(...boxes);
}

async function generateImagesForProduct(index, forceRegenerate = false) {
  const row = batch?.items?.[index];
  if (!row || hasOriginalImage(row)) return;

  row.stage = 'Generate gambar AI';
  row.imageStatus = 'generating';
  display();

  const cachedScenes = forceRegenerate ? {} : await readCachedScenes(index);
  const result = await generateAiProductScenes(row, cachedScenes, { forceRegenerate });
  row.aiPrompts = result.prompts;

  if (result.partialCount > 0) {
    await saveGeneratedScenes(index, result.scenes);
    row.aiScenesReady = Object.keys(result.scenes).length;
    row.image_source = 'ai_generated';
    row.imageStatus = result.ok ? 'ready' : 'partial';
    row.stage = 'Gambar AI berhasil';
    delete row.imageError;
  } else {
    row.aiScenesReady = 0;
    row.image_source = 'failed';
    row.imageStatus = 'failed';
    row.status = 'failed';
    row.stage = 'GAGAL GENERATE GAMBAR';
    row.imageError = result.errors?.join(' | ') || 'Seluruh generator gambar AI gagal.';
    row.error = `GAGAL GENERATE GAMBAR: ${row.imageError}`;
  }
  await ensureBatch();
  display();
}

function productRow(row, index) {
  const item = document.createElement('li');
  const grid = document.createElement('div');
  grid.className = 'row-grid';

  const strip = document.createElement('div');
  strip.className = 'scene-strip';
  hydrateSceneStrip(strip, row, index);

  const body = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = row.title;

  const source = row.image_source || (hasOriginalImage(row) ? 'original' : 'ai_generated');
  const badge = document.createElement('span');
  badge.className =
    'source-badge ' +
    (source === 'original' ? 'source-original' : source === 'failed' ? 'source-failed' : 'source-ai');
  badge.textContent = `image_source = ${source}`;
  title.append(badge);

  const detail = document.createElement('small');
  detail.className = 'status';
  const statusLabel = {
    ready: 'Menunggu',
    running: row.stage || 'Memproses',
    done: `Selesai (${row.mp4Meta ? `${row.mp4Meta.width}x${row.mp4Meta.height} · ${Math.round(row.mp4Meta.duration)}d` : 'MP4 tervalidasi'})`,
    failed: row.stage === 'GAGAL GENERATE GAMBAR' ? 'GAGAL GENERATE GAMBAR' : 'Gagal'
  };
  detail.textContent = [
    row.shop,
    row.price,
    `Status: ${row.stage || statusLabel[row.status] || 'Menunggu'}`,
    row.aiScenesReady ? `Gambar AI: ${row.aiScenesReady}/3` : null
  ]
    .filter(Boolean)
    .join(' · ');

  body.append(title, detail);

  if (row.error || row.imageError) {
    const errBox = document.createElement('div');
    errBox.className = 'error-box';
    errBox.textContent = row.error || row.imageError;
    body.append(errBox);
  }

  const promptDetails = document.createElement('details');
  promptDetails.className = 'prompt-box';
  const promptSummary = document.createElement('summary');
  promptSummary.textContent = 'Lihat 3 Prompt Adegan AI';
  const promptsList = document.createElement('div');
  const prompts = row.aiPrompts || buildThreeScenePrompts(row);
  promptsList.innerHTML = prompts
    .map((p) => `<div><strong>${p.label}:</strong> ${p.prompt.replace(/[<>&]/g, '')}</div>`)
    .join('');
  promptDetails.append(promptSummary, promptsList);
  body.append(promptDetails);

  const actions = document.createElement('div');
  actions.className = 'actions';

  const imageInput = document.createElement('input');
  imageInput.type = 'file';
  imageInput.accept = 'image/jpeg,image/png,image/webp';
  imageInput.disabled = busy || row.status === 'done';
  imageInput.setAttribute('aria-label', 'Ganti gambar manual produk ' + (index + 1));
  imageInput.onchange = async () => {
    const file = imageInput.files[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
      message('Pilih gambar JPG, PNG, atau WEBP hingga 10 MB.');
      return;
    }
    await exclusive(async () => {
      batch.items[index].hasImage = true;
      batch.items[index].image_source = 'original';
      batch.items[index].imageStatus = 'ready';
      delete batch.items[index].imageError;
      delete batch.items[index].error;
      if (batch.items[index].status === 'failed') batch.items[index].status = 'ready';
      await write(['images', 'batch'], (tx) => {
        tx.objectStore('images').put(file, index);
        tx.objectStore('batch').put(batch, 'current');
      });
    });
  };
  actions.append(imageInput);

  if (!hasOriginalImage(row)) {
    const regenBtn = button(
      row.aiScenesReady ? 'Regenerate 3 Gambar AI' : 'Generate 3 Gambar AI',
      async () => {
        await exclusive(() => generateImagesForProduct(index, Boolean(row.aiScenesReady)));
      },
      'secondary'
    );
    regenBtn.disabled = busy;
    actions.append(regenBtn);
  }

  if (row.aiScenesReady > 0) {
    const dlImgBtn = button(
      'Unduh Gambar AI',
      async () => {
        const scenes = await readCachedScenes(index);
        for (const [k, blob] of Object.entries(scenes)) {
          downloadBlob(blob, fileName(index, row, `${k}.jpg`));
        }
      },
      'secondary'
    );
    actions.append(dlImgBtn);
  }

  if (row.status === 'done') {
    actions.append(
      button('Unduh MP4', async () => {
        const blob = await read('videos', index);
        if (!blob) throw Error('MP4 tidak ditemukan di browser ini.');
        downloadBlob(blob, fileName(index, row, 'mp4'));
      }),
      button(
        'Salin SEO & Deskripsi',
        async () => {
          const meta = buildSeoMetadata(row);
          await navigator.clipboard.writeText(`${meta.seoTitle}\n\n${meta.description}`);
          message('Judul SEO, deskripsi, hashtag, dan tautan afiliasi sudah disalin.');
        },
        'secondary'
      )
    );
  }

  body.append(actions);
  grid.append(strip, body);
  item.append(grid);
  return item;
}

function renderStats(items) {
  const total = items.length;
  const done = items.filter((r) => r.status === 'done').length;
  const failed = items.filter((r) => r.status === 'failed').length;
  const aiProductsOk = items.filter((r) => !hasOriginalImage(r) && (r.aiScenesReady || 0) > 0).length;
  const aiImagesTotal = items.reduce((sum, r) => sum + (r.aiScenesReady || 0), 0);

  const pills = [
    ['Total Produk', total],
    ['Gambar AI Berhasil', `${aiImagesTotal} gambar (${aiProductsOk} produk)`],
    ['Video Selesai', `${done}/${total}`],
    ['Gagal / Antrean Retry', failed]
  ];

  $('stats-bar').replaceChildren(
    ...pills.map(([k, v]) => {
      const span = document.createElement('span');
      span.className = 'stat-pill';
      span.innerHTML = `${k}: <strong>${v}</strong>`;
      return span;
    })
  );
}

function display() {
  const items = batch?.items || [];
  const done = items.filter((row) => row.status === 'done').length;
  const failed = items.filter((row) => row.status === 'failed').length;
  const needsAi = items.some((row) => !hasOriginalImage(row) && (row.aiScenesReady || 0) < 3);

  $('catalog').disabled = busy;
  $('start').textContent = rendering
    ? 'Sedang memproses…'
    : failed
      ? 'Lanjutkan / Proses yang Belum Selesai'
      : 'Proses Semua Produk (Gambar AI + Video MP4)';
  $('start').disabled = busy || !items.length || done === items.length;
  $('generate-images').hidden = !items.length || !needsAi;
  $('generate-images').disabled = busy;
  $('retry-failed').hidden = !failed;
  $('retry-failed').disabled = busy;
  $('stop').hidden = !rendering;
  $('stop').disabled = stop;
  $('download-zip').hidden = done === 0;
  $('download-zip').disabled = busy;
  $('copy-all-meta').hidden = items.length === 0;
  if ($('zara-send-all')) {
    $('zara-send-all').hidden = done === 0;
    $('zara-send-all').disabled = busy;
  }

  renderStats(items);
  $('products').replaceChildren(...items.map(productRow));

  const skipped = batch?.skipped;
  message(
    batch
      ? `${batch.name} · ${done}/${items.length} selesai · ${failed} gagal${
          skipped?.duplicate ? ` · ${skipped.duplicate} duplikat dilewati` : ''
        }${skipped?.invalid ? ` · ${skipped.invalid} baris tidak valid` : ''}`
      : 'Pilih file Shopee (CSV, XLS, atau XLSX) untuk memulai.'
  );
}

async function restore() {
  batch = await read('batch', 'current');
  batch?.items.forEach((row) => {
    if (row.status === 'running') {
      row.status = 'ready';
      row.stage = 'Menunggu';
    }
  });
}

async function exclusive(work) {
  if (busy) return;
  busy = true;
  display();
  let problem;
  try {
    if (!navigator.locks) throw Error('Gunakan Chrome atau Edge terbaru melalui HTTPS.');
    await navigator.locks.request('9tube-shopee-batch', { ifAvailable: true }, async (lock) => {
      if (!lock) throw Error('Batch Shopee sedang dibuka di tab lain.');
      await restore();
      await work();
    });
  } catch (error) {
    problem = error.message;
  } finally {
    busy = false;
    rendering = false;
    display();
    if (problem) message(problem);
  }
}

$('voice-select').onchange = () => {
  const isCustom = selectedVoice() === 'custom-audio';
  $('user-audio').hidden = !isCustom;
  if (!isCustom) $('user-audio-info').textContent = '';
};

$('user-audio').onchange = () => {
  const f = $('user-audio').files[0];
  if (!f) return;
  userAudioFile = f;
  $('user-audio-info').textContent = `Rekaman dipilih: ${f.name} (${Math.round(f.size / 1024)} KB)`;
};

$('preview-voice').onclick = async () => {
  const audioCtx = new AudioContext();
  try {
    await audioCtx.resume();
    const voice = selectedVoice();
    let buffer;
    if (voice === 'custom-audio') {
      if (!userAudioFile) throw Error('Unggah file MP3 atau WAV terlebih dahulu.');
      buffer = await audioCtx.decodeAudioData(await userAudioFile.arrayBuffer());
    } else {
      const sampleText = voice.startsWith('id-')
        ? 'Halo! Ini adalah contoh suara AI bahasa Indonesia untuk video Shopee.'
        : 'Hello! This is a preview of the English AI voice for your Shopee video.';
      buffer = await fetchTtsBuffer(sampleText, voice, audioCtx);
    }
    const src = audioCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(audioCtx.destination);
    src.start();
    src.onended = () => audioCtx.close();
  } catch (err) {
    audioCtx.close();
    message('Preview suara gagal: ' + err.message);
  }
};

$('catalog').onchange = (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  exclusive(async () => {
    if (file.size > 4 * 1024 * 1024) throw Error('Maksimal 4 MB per file.');
    const response = await fetch('/api/import-shopee', {
      method: 'POST',
      body: file,
      signal: AbortSignal.timeout(45000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !Array.isArray(data.products)) throw Error(data.error || 'File Shopee gagal diimpor.');
    if (batch && !confirm('Ganti batch Shopee? Video dan gambar batch ini akan dihapus dari browser.')) return;
    const next = {
      name: file.name,
      skipped: data.skipped,
      items: data.products.map((row) => ({
        ...row,
        status: 'ready',
        stage: 'Menunggu',
        image_source: row.image ? 'original' : 'ai_generated',
        aiScenesReady: 0,
        aiPrompts: buildThreeScenePrompts(row)
      }))
    };
    await write(['batch', 'images', 'ai_images', 'videos'], (tx) => {
      tx.objectStore('batch').put(next, 'current');
      tx.objectStore('images').clear();
      tx.objectStore('ai_images').clear();
      tx.objectStore('videos').clear();
    });
    batch = next;
  });
};

$('generate-images').onclick = () => {
  if (busy || !batch?.items?.length) return;
  exclusive(async () => {
    const queue = batch.items
      .map((row, idx) => ({ row, idx }))
      .filter(({ row }) => !hasOriginalImage(row) && (row.aiScenesReady || 0) < 3);

    const workers = selectedConcurrency();
    let cursor = 0;

    async function worker() {
      while (cursor < queue.length && !stop) {
        const current = queue[cursor++];
        await generateImagesForProduct(current.idx, false);
      }
    }

    await Promise.all(Array.from({ length: Math.min(workers, queue.length) }, worker));
  });
};

function runBatch(onlyFailed = false) {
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
      if (onlyFailed ? row.status !== 'failed' : row.status === 'done') continue;

      row.status = 'running';
      row.stage = 'Menunggu';
      delete row.error;
      delete row.imageError;
      display();

      let sound;
      try {
        row.stage = 'Generate narasi';
        display();
        row.narrationText = story(row);
        sound = await narrationForRow(row, audio);
      } catch (error) {
        row.status = 'failed';
        row.stage = 'Gagal';
        row.error = 'Narasi suara gagal: ' + error.message;
        await ensureBatch();
        display();
        continue;
      }

      let blob;
      let generatedScenes = null;
      try {
        const uploadedFile = await read('images', index).catch(() => null);
        const cachedScenes = await readCachedScenes(index);
        const result = await renderProduct(row, uploadedFile, audio, sound, mime, {
          cachedScenes,
          targetPlatform: selectedPlatform(),
          onStage: (stageName) => {
            row.stage = stageName;
            display();
          }
        });
        blob = result.blob;
        generatedScenes = result.generatedScenes;
        row.visual = result.visual;
        row.image_source = result.image_source;
        row.mp4Meta = result.meta;
        row.aiPrompts = result.prompts;
        if (generatedScenes) {
          row.aiScenesReady = Object.keys(generatedScenes).length;
        }
        row.status = 'done';
        row.stage = 'Selesai';
        delete row.error;
        delete row.imageError;
      } catch (error) {
        row.status = 'failed';
        row.stage = error?.code === 'AI_IMAGE_FAILED' ? 'GAGAL GENERATE GAMBAR' : 'Gagal';
        row.error = error.message;
        if (error?.code === 'AI_IMAGE_FAILED') row.image_source = 'failed';
      }

      if (generatedScenes) await saveGeneratedScenes(index, generatedScenes);
      await write(['batch', 'videos'], (tx) => {
        if (blob) tx.objectStore('videos').put(blob, index);
        tx.objectStore('batch').put(batch, 'current');
      });
      display();
    }
  }).finally(() => audio.close());
}

$('start').onclick = () => runBatch(false);
$('retry-failed').onclick = () => runBatch(true);
$('stop').onclick = () => {
  stop = true;
  $('stop').disabled = true;
};

$('download-zip').onclick = async () => {
  if (busy || !batch?.items?.length) return;
  try {
    message('Menyiapkan file ZIP seluruh MP4…');
    const entries = [];
    for (const [index, row] of batch.items.entries()) {
      if (row.status !== 'done') continue;
      const blob = await read('videos', index);
      if (blob) entries.push({ name: fileName(index, row, 'mp4'), blob });
    }
    if (!entries.length) throw Error('Belum ada MP4 yang selesai untuk di-ZIP.');
    const zipBlob = await createZipBlob(entries);
    downloadBlob(zipBlob, `${batch.name.replace(/\.[^.]+$/, '')}-shopee-mp4.zip`);
    message(`Berhasil mengunduh ZIP (${entries.length} video MP4).`);
  } catch (err) {
    message('Gagal membuat ZIP: ' + err.message);
  }
};

$('copy-all-meta').onclick = async () => {
  if (!batch?.items?.length) return;
  const all = batch.items
    .map((row, i) => {
      const m = buildSeoMetadata(row);
      return `=== PRODUK #${i + 1} ===\nJUDUL SEO: ${m.seoTitle}\n${m.description}`;
    })
    .join('\n\n');
  await navigator.clipboard.writeText(all);
  message(`Metadata SEO (${batch.items.length} produk) berhasil disalin.`);
};

// Real NEXORA / TubeBot Zara upload integration targeting connected channel Andy Prabowo (UCnouNQf2q1xneGj70ensy-Q)
setupZara();

$('zara-send-all').onclick = async () => {
  if (!batch?.items?.length) return;
  if (!isConnected()) {
    $('zara-status').textContent = 'Klik "Hubungkan YouTube Andy Prabowo (Zara)" dan izinkan sesi di jendela NEXORA terlebih dahulu.';
    return;
  }
  const doneIndices = batch.items
    .map((r, idx) => (canSend(r) ? idx : -1))
    .filter((idx) => idx >= 0)
    .slice(0, 5);
  if (!doneIndices.length) {
    $('zara-status').textContent = 'Tidak ada video selesai baru yang belum diunggah.';
    return;
  }
  const btn = $('zara-send-all');
  btn.disabled = true;
  const uploaded = [];
  const budget = new Map();
  try {
    for (const idx of doneIndices) {
      const row = batch.items[idx];
      const blob = await read('videos', idx);
      if (!(blob instanceof Blob) || !blob.size) continue;
      const meta = buildSeoMetadata(row);
      const payloadRow = {
        ...row,
        seoTitle: meta.seoTitle,
        seoDescription: meta.description,
        channelKey: 'nexora_finds_usa',
        narrationLang: selectedVoice().startsWith('pt-') ? 'pt-BR' : 'en-US',
      };
      const outcome = await deliver(
        payloadRow,
        blob,
        (note) => { $('zara-status').textContent = `[${row.title.slice(0, 30)}] ${note}`; },
        { schedulePublish: false, budget, mode:'nexora_finds_usa', beforeSend: async () => {
          row.zara = {state:'review'};
          await ensureBatch();
        }}
      );
      const ok = outcome.state === 'verified' && /^[\w-]{11}$/.test(outcome.videoId || '');
      row.zara = { state: ok ? 'verified' : 'review', videoId: outcome.videoId, channelId: outcome.channelId };
      await ensureBatch();
      if (!ok) throw Error('Belum terverifikasi. Periksa riwayat Zara sebelum mencoba lagi.');
      uploaded.push(`https://youtu.be/${outcome.videoId}`);
    }
    $('zara-status').textContent = uploaded.length
      ? `Berhasil unggah ${uploaded.length} video ke Andy Prabowo (UCnouNQf2q1xneGj70ensy-Q): ${uploaded.join(', ')}`
      : 'Pengiriman selesai. Periksa status di NEXORA /zara.html.';
  } catch (err) {
    $('zara-status').textContent = 'Gagal unggah ke Zara: ' + err.message;
  } finally {
    btn.disabled = false;
    display();
  }
};

await restore();
display();
