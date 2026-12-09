import {
  buildThreeScenePrompts,
  cleanProductName,
  detectProductCategory,
  generateAiProductScenes
} from './shopee-ai-image.js';

export function illustrationFor(title) {
  if (/\btempered\s+glass\b/i.test(title)) return './illustrations/tempered-glass.webp';
  if (/\bkabel\b/i.test(title) && /\bmicro\s*usb\b|\busb\s*micro\b/i.test(title)) {
    return './illustrations/micro-usb.webp';
  }
  return null;
}

async function decodeImageUrl(url) {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = url;
  await img.decode();
  if (img.naturalWidth > 0 && img.naturalHeight > 0) return img;
  throw new Error('Dimensi gambar 0.');
}

async function decodeBlob(blob) {
  const url = URL.createObjectURL(blob);
  try {
    return await decodeImageUrl(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function resolveProductVisuals(row, file, cachedScenes = {}, options = {}) {
  const onStage = typeof options.onStage === 'function' ? options.onStage : () => {};

  onStage('Mencari gambar asli');

  if (file) {
    try {
      const image = await decodeBlob(file);
      return {
        image_source: 'original',
        visual: 'photo',
        scenes: [
          { image, scene: 'main', label: 'Foto Produk Asli', provider: 'upload', panDir: 1 },
          { image, scene: 'usage', label: 'Detail Produk Asli', provider: 'upload', panDir: -1 },
          { image, scene: 'lifestyle', label: 'Tampilan Produk', provider: 'upload', panDir: 0.5 }
        ],
        generatedScenes: null,
        prompts: buildThreeScenePrompts(row)
      };
    } catch {
      // Uploaded file invalid; continue checking URL
    }
  }

  if (row?.image) {
    try {
      const image = await decodeImageUrl('/api/image-proxy?url=' + encodeURIComponent(row.image));
      return {
        image_source: 'original',
        visual: 'photo',
        scenes: [
          { image, scene: 'main', label: 'Foto Produk Shopee', provider: 'shopee-url', panDir: 1 },
          { image, scene: 'usage', label: 'Detail Produk', provider: 'shopee-url', panDir: -1 },
          { image, scene: 'lifestyle', label: 'Tampilan Produk', provider: 'shopee-url', panDir: 0.5 }
        ],
        generatedScenes: null,
        prompts: buildThreeScenePrompts(row)
      };
    } catch {
      // Remote URL failed; fall through to allowed local / AI generation
    }
  }

  const staticIllus = illustrationFor(row?.title);
  if (staticIllus) {
    try {
      const url = new URL(staticIllus, import.meta.url).href;
      const image = await decodeImageUrl(url);
      return {
        image_source: 'ai_generated',
        visual: 'ai',
        scenes: [
          { image, scene: 'main', label: 'Ilustrasi Resmi Produk', provider: 'local-illustration', panDir: 1 },
          { image, scene: 'usage', label: 'Detail Ilustrasi', provider: 'local-illustration', panDir: -1 },
          { image, scene: 'lifestyle', label: 'Tampilan Produk', provider: 'local-illustration', panDir: 0.5 }
        ],
        generatedScenes: null,
        prompts: buildThreeScenePrompts(row)
      };
    } catch {
      // Fall through to AI generator
    }
  }

  onStage('Generate gambar AI');
  const aiBundle = await generateAiProductScenes(row, cachedScenes, options);
  const sceneOrder = ['main', 'usage', 'lifestyle'];
  const decodedScenes = [];

  for (let i = 0; i < sceneOrder.length; i++) {
    const key = sceneOrder[i];
    const entry = aiBundle.scenes[key];
    if (!entry?.blob) continue;
    try {
      const image = await decodeBlob(entry.blob);
      decodedScenes.push({
        image,
        scene: key,
        label: entry.label,
        provider: entry.provider,
        panDir: i === 0 ? 1 : i === 1 ? -1 : 0.6
      });
    } catch {
      // Skip corrupted scene
    }
  }

  if (decodedScenes.length === 0) {
    const reason = aiBundle.errors?.join('; ') || 'Seluruh generator gambar AI gagal.';
    const err = new Error(`GAGAL GENERATE GAMBAR: ${reason}`);
    err.code = 'AI_IMAGE_FAILED';
    throw err;
  }

  // Ensure at least 3 visual scenes by cycling if partial (e.g. 2/3 succeeded)
  while (decodedScenes.length < 3) {
    const src = decodedScenes[decodedScenes.length % decodedScenes.length];
    decodedScenes.push({ ...src, panDir: decodedScenes.length === 1 ? -1 : 0.6 });
  }

  onStage('Gambar AI berhasil');
  return {
    image_source: 'ai_generated',
    visual: 'ai',
    scenes: decodedScenes,
    generatedScenes: aiBundle.scenes,
    prompts: aiBundle.prompts,
    category: aiBundle.category
  };
}

export function buildVideoSlides(row, targetPlatform = 'youtube_adhella') {
  const cleanTitle = cleanProductName(row?.title) || 'Produk Pilihan Shopee';
  const category = detectProductCategory(cleanTitle, row?.category);

  const benefitByCategory = {
    automotive: 'Praktis untuk perawatan dan kenyamanan berkendara harian.',
    fashion: 'Tampilan rapi dan nyaman dipakai untuk aktivitas sehari-hari.',
    kitchen: 'Memudahkan aktivitas memasak dan persiapan dapur lebih praktis.',
    household: 'Membantu rumah lebih rapi, bersih, dan nyaman setiap hari.',
    electronics: 'Mendukung aktivitas kerja dan hiburan dengan koneksi praktis.',
    general: 'Solusi praktis untuk kebutuhan harian dengan desain fungsional.'
  };

  const highlightByCategory = {
    automotive: 'Material kokoh, mudah dipasang, dan sesuai spesifikasi kendaraan.',
    fashion: 'Model modern dengan detail potongan rapi untuk berbagai gaya.',
    kitchen: 'Desain fungsional, mudah dibersihkan, dan awet digunakan.',
    household: 'Hemat ruang, ringan, dan dirancang untuk pemakaian harian.',
    electronics: 'Desain ringkas, responsif, dan kompatibel untuk pemakaian rutin.',
    general: 'Kualitas pilihan dengan detail spesifikasi jelas di halaman produk.'
  };

  const ctaByPlatform = {
    youtube_adhella: 'Cek tautan produk Shopee di deskripsi video YouTube Adhella!',
    facebook_adhella: 'Klik tautan produk di komentar atau caption Facebook Adhella!',
    shopee_affiliate: 'Cek produk di keranjang kuning atau klik link Shopee sekarang!'
  };

  return [
    { label: '1/5 · PRODUK', text: cleanTitle },
    { label: '2/5 · MANFAAT UTAMA', text: benefitByCategory[category] || benefitByCategory.general },
    { label: '3/5 · KEUNGGULAN', text: highlightByCategory[category] || highlightByCategory.general },
    {
      label: '4/5 · HARGA / PROMO',
      text: row?.price ? `Harga saat ekspor: ${row.price}` : 'Cek promo & harga terbaru langsung di Shopee.'
    },
    { label: '5/5 · CTA', text: ctaByPlatform[targetPlatform] || ctaByPlatform.youtube_adhella }
  ];
}

function linesFor(ctx, text, width, maximum) {
  const lines = [];
  let line = '';
  for (const word of String(text || '').split(/\s+/)) {
    if (!word) continue;
    const next = line ? line + ' ' + word : word;
    if (line && ctx.measureText(next).width > width) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  const visible = lines.slice(0, maximum);
  if (lines.length > maximum && visible.length) visible[maximum - 1] += '…';
  return visible;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function drawSceneImage(ctx, sceneObj, stageX, stageY, stageW, stageH, localProgress, alpha) {
  const img = sceneObj.image;
  if (!img || !img.naturalWidth || !img.naturalHeight) return;

  // Exclude bottom 5% on Pollinations images to ensure zero corner watermark
  const isPollinations = String(sceneObj.provider || '').startsWith('pollinations');
  const srcW = img.naturalWidth;
  const srcH = isPollinations ? Math.floor(img.naturalHeight * 0.94) : img.naturalHeight;

  const zoom = 1.0 + 0.08 * localProgress;
  const baseScale = Math.max(stageW / srcW, stageH / srcH) * zoom;
  const dw = srcW * baseScale;
  const dh = srcH * baseScale;
  const panX = (dw - stageW) * 0.35 * (localProgress - 0.5) * (sceneObj.panDir || 1);
  const dx = stageX + (stageW - dw) / 2 + panX;
  const dy = stageY + (stageH - dh) / 2;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.drawImage(img, 0, 0, srcW, srcH, dx, dy, dw, dh);
  ctx.restore();
}

function draw(ctx, scenes, imageSource, row, progress, slides, targetPlatform) {
  const w = 1080;
  const h = 1920;

  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#070d1a');
  bg.addColorStop(1, '#0f172a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Full-bleed vertical stage (9:16) with top/bottom dark gradient for legibility
  const stageX = 36;
  const stageY = 128;
  const stageW = 1008;
  const stageH = 1080;

  ctx.save();
  drawRoundedRect(ctx, stageX, stageY, stageW, stageH, 34);
  ctx.fillStyle = '#111c33';
  ctx.fill();
  ctx.clip();

  const totalScenes = scenes.length;
  const scaled = progress * totalScenes;
  const idxA = Math.min(totalScenes - 1, Math.floor(scaled));
  const localProg = scaled - idxA;
  const fadeWindow = 0.16;

  drawSceneImage(ctx, scenes[idxA], stageX, stageY, stageW, stageH, localProg, 1);

  if (idxA < totalScenes - 1 && localProg > 1 - fadeWindow) {
    const blend = (localProg - (1 - fadeWindow)) / fadeWindow;
    drawSceneImage(ctx, scenes[idxA + 1], stageX, stageY, stageW, stageH, 0, blend);
  }
  ctx.restore();

  // Top Header + AI Disclosure Badge
  ctx.fillStyle = '#a6f0e1';
  ctx.font = '700 32px sans-serif';
  ctx.fillText('9TUBE SHOPEE STUDIO', 44, 82);

  const badgeText = imageSource === 'original' ? 'Foto Asli Produk' : 'Ilustrasi AI';
  const badgeColor = imageSource === 'original' ? '#0f766e' : '#1d4ed8';
  ctx.save();
  drawRoundedRect(ctx, w - 310, 44, 266, 54, 27);
  ctx.fillStyle = badgeColor;
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 25px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(badgeText, w - 177, 80);
  ctx.restore();

  // Scene indicator pill inside stage
  const activeScene = scenes[idxA];
  if (activeScene?.label) {
    ctx.save();
    drawRoundedRect(ctx, 58, 152, 420, 48, 24);
    ctx.fillStyle = 'rgba(11, 16, 32, 0.78)';
    ctx.fill();
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '600 22px sans-serif';
    ctx.fillText(activeScene.label, 80, 184, 380);
    ctx.restore();
  }

  // Slide Card (5 slides across duration)
  const slideIdx = Math.min(slides.length - 1, Math.floor(progress * slides.length));
  const slide = slides[slideIdx] || slides[0];

  ctx.save();
  drawRoundedRect(ctx, 44, 1236, 992, 224, 26);
  ctx.fillStyle = 'rgba(20, 32, 56, 0.94)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(166, 240, 225, 0.35)';
  ctx.stroke();

  ctx.fillStyle = '#a6f0e1';
  ctx.font = '700 25px sans-serif';
  ctx.fillText(slide.label, 76, 1286);

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 36px sans-serif';
  linesFor(ctx, slide.text, 928, 3).forEach((line, i) => {
    ctx.fillText(line, 76, 1340 + i * 46, 928);
  });
  ctx.restore();

  // Price & Platform CTA
  ctx.fillStyle = '#a6f0e1';
  ctx.font = '700 42px sans-serif';
  ctx.fillText(row?.price ? `Harga: ${row.price}` : 'Cek Harga Promo di Shopee', 48, 1524, 984);

  const ctaLabel =
    targetPlatform === 'facebook_adhella'
      ? 'Lihat link produk di Facebook Adhella'
      : targetPlatform === 'shopee_affiliate'
        ? 'Cek produk di keranjang kuning'
        : 'Cek link produk di deskripsi YouTube Adhella';

  ctx.save();
  drawRoundedRect(ctx, 44, 1554, 992, 86, 20);
  ctx.fillStyle = '#f59e0b';
  ctx.fill();
  ctx.fillStyle = '#0f172a';
  ctx.font = '800 32px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(ctaLabel, 540, 1608, 940);
  ctx.restore();

  // Subtitle from narrationText
  const subText = String(row?.narrationText || '').trim();
  if (subText) {
    const words = subText.split(/\s+/);
    const chunks = [];
    for (let i = 0; i < words.length; i += 7) chunks.push(words.slice(i, i + 7).join(' '));
    const chunk = chunks[Math.min(chunks.length - 1, Math.floor(progress * chunks.length))] || '';
    if (chunk) {
      ctx.save();
      drawRoundedRect(ctx, 44, 1672, 992, 154, 22);
      ctx.fillStyle = 'rgba(11, 16, 32, 0.92)';
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 33px sans-serif';
      ctx.textAlign = 'center';
      linesFor(ctx, chunk, 928, 2).forEach((l, i) => ctx.fillText(l, 540, 1736 + i * 46, 928));
      ctx.restore();
    }
  }

  ctx.fillStyle = '#a6f0e1';
  ctx.fillRect(0, h - 12, w * progress, 12);
}

export function mp4Type() {
  return ['video/mp4;codecs=avc1.42001E,mp4a.40.2', 'video/mp4'].find((t) => window.MediaRecorder?.isTypeSupported(t));
}

function normalizeAudioDuration(context, sourceBuffer, minSec = 20, maxSec = 45) {
  const sampleRate = sourceBuffer?.sampleRate || context.sampleRate || 44100;
  const rawDuration = sourceBuffer?.duration || 0;
  const targetSec = Math.min(maxSec, Math.max(minSec, rawDuration));
  const totalFrames = Math.floor(sampleRate * targetSec);
  const channels = sourceBuffer?.numberOfChannels || 1;
  const out = context.createBuffer(channels, totalFrames, sampleRate);

  if (sourceBuffer) {
    const copyFrames = Math.min(totalFrames, sourceBuffer.length);
    for (let ch = 0; ch < channels; ch++) {
      const srcData = sourceBuffer.getChannelData(ch);
      out.getChannelData(ch).set(srcData.subarray(0, copyFrames), 0);
    }
  }
  return out;
}

export async function validateMp4Blob(blob) {
  if (!(blob instanceof Blob) || blob.size < 15000) {
    throw new Error(`Validasi MP4 gagal: ukuran file tidak valid (${blob?.size || 0} bytes).`);
  }
  const url = URL.createObjectURL(blob);
  try {
    const meta = await new Promise((resolve, reject) => {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      const timer = setTimeout(() => reject(new Error('Timeout membaca metadata MP4.')), 10000);
      video.onloadedmetadata = () => {
        clearTimeout(timer);
        resolve({ width: video.videoWidth, height: video.videoHeight, duration: video.duration });
      };
      video.onerror = () => {
        clearTimeout(timer);
        reject(new Error('File MP4 tidak dapat didekode oleh browser.'));
      };
      video.src = url;
    });
    if (meta.width !== 1080 || meta.height !== 1920) {
      throw new Error(`Resolusi MP4 tidak sesuai (${meta.width}x${meta.height}, harus 1080x1920).`);
    }
    return meta;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function renderProduct(row, file, context, narration, mime, options = {}) {
  if (!row?.title) throw Error('Nama produk kosong.');
  const onStage = typeof options.onStage === 'function' ? options.onStage : () => {};

  const resolved = await resolveProductVisuals(row, file, options.cachedScenes, options);
  const targetPlatform = options.targetPlatform || 'youtube_adhella';
  const audioBuffer = normalizeAudioDuration(context, narration, 20, 45);
  const slides = buildVideoSlides(row, targetPlatform);

  onStage('Rendering video');
  let recorder, capture, destination, source, interval, deadline;
  let blob;

  try {
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1920;
    const ctx = canvas.getContext('2d');
    draw(ctx, resolved.scenes, resolved.image_source, row, 0, slides, targetPlatform);

    capture = canvas.captureStream(24);
    destination = context.createMediaStreamDestination();
    source = context.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(destination);

    const combined = new MediaStream([...capture.getVideoTracks(), ...destination.stream.getAudioTracks()]);
    recorder = new MediaRecorder(combined, { mimeType: mime, videoBitsPerSecond: 3500000 });
    const chunks = [];

    blob = await new Promise((resolve, reject) => {
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      recorder.onstop = () =>
        chunks.length ? resolve(new Blob(chunks, { type: 'video/mp4' })) : reject(Error('MP4 kosong.'));
      recorder.onerror = () => reject(Error('Browser gagal merekam MP4.'));
      source.onended = () => {
        if (recorder.state === 'recording') recorder.stop();
      };
      recorder.start(1000);
      source.start();
      const begin = context.currentTime;
      interval = setInterval(() => {
        try {
          const progress = Math.min(1, (context.currentTime - begin) / audioBuffer.duration);
          draw(ctx, resolved.scenes, resolved.image_source, row, progress, slides, targetPlatform);
        } catch {
          reject(Error('Gambar tidak dapat dirender ke canvas.'));
        }
      }, 1000 / 24);
      deadline = setTimeout(
        () => reject(Error('Render terhenti. Aktifkan tab lalu coba lagi.')),
        audioBuffer.duration * 1000 + 25000
      );
    });
  } finally {
    clearInterval(interval);
    clearTimeout(deadline);
    if (recorder?.state === 'recording') recorder.stop();
    if (source) {
      source.onended = null;
      try {
        source.stop();
      } catch {}
      source.disconnect();
    }
    for (const stream of [capture, destination?.stream]) stream?.getTracks().forEach((t) => t.stop());
  }

  onStage('Validasi MP4');
  const meta = await validateMp4Blob(blob);

  return {
    blob,
    meta,
    visual: resolved.visual,
    image_source: resolved.image_source,
    generatedScenes: resolved.generatedScenes,
    prompts: resolved.prompts,
    category: resolved.category || 'general'
  };
}
