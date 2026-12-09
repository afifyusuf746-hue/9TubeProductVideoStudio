function categoryVisual(title) {
  const t = String(title || '').toLowerCase();
  if (/headset|earphone|tws|speaker|mic|audio|bluetooth/.test(t)) return { tag: 'AUDIO & GADGET', c1: '#1d4ed8', c2: '#06b6d4', shape: 'circle' };
  if (/casing|case|charger|powerbank|holder|stand|hp|phone|usb/.test(t)) return { tag: 'AKSESORIS HP', c1: '#7c3aed', c2: '#ec4899', shape: 'rect' };
  if (/baju|kaos|kemeja|celana|jaket|tas|sepatu|dress|hijab/.test(t)) return { tag: 'FASHION & GAYA', c1: '#be185d', c2: '#f59e0b', shape: 'diamond' };
  if (/skincare|serum|lip|parfum|sabun|cream|bedak|makeup/.test(t)) return { tag: 'BEAUTY & CARE', c1: '#db2777', c2: '#fb7185', shape: 'circle' };
  if (/dapur|botol|tumbler|panci|pisau|blender|lampu|rak|rumah/.test(t)) return { tag: 'HOME & LIVING', c1: '#0f766e', c2: '#34d399', shape: 'rect' };
  return { tag: 'PRODUK PILIHAN', c1: '#0284c7', c2: '#38bdf8', shape: 'diamond' };
}

function generateSvgIllustration(title) {
  const { tag, c1, c2 } = categoryVisual(title);
  const safeTitle = String(title || 'Produk Shopee').replace(/[<>&"']/g, '').slice(0, 36);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="620" height="620" viewBox="0 0 620 620">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs>
    <rect width="620" height="620" rx="36" fill="#0f1b2e"/>
    <circle cx="310" cy="270" r="165" fill="url(#g)" opacity="0.22"/>
    <circle cx="310" cy="270" r="120" fill="url(#g)" opacity="0.88"/>
    <rect x="255" y="215" width="110" height="110" rx="24" fill="#ffffff" opacity="0.92"/>
    <path d="M280 270 l22 22 l42 -44" stroke="${c1}" stroke-width="12" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="130" y="435" width="360" height="44" rx="22" fill="#1e293b" stroke="${c2}" stroke-width="2"/>
    <text x="310" y="464" font-family="sans-serif" font-size="22" font-weight="bold" fill="#e2e8f0" text-anchor="middle">${tag}</text>
    <text x="310" y="528" font-family="sans-serif" font-size="24" font-weight="bold" fill="#ffffff" text-anchor="middle">${safeTitle}</text>
  </svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

export function illustrationFor(title) {
  if (/\btempered\s+glass\b/i.test(title)) return './illustrations/tempered-glass.webp';
  if (/\bkabel\b/i.test(title) && /\bmicro\s*usb\b|\busb\s*micro\b/i.test(title)) {
    return './illustrations/micro-usb.webp';
  }
  return generateSvgIllustration(title);
}

async function productImage(file, title, remoteImageUrl) {
  if (!file && remoteImageUrl) {
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = '/api/image-proxy?url=' + encodeURIComponent(remoteImageUrl);
      await img.decode();
      if (img.naturalWidth > 0 && img.naturalHeight > 0) return { image: img, visual: 'photo' };
    } catch {}
  }
  const illustration = file ? null : illustrationFor(title);
  if (!file && !illustration) return { image: null, visual: 'text' };
  const url = file
    ? URL.createObjectURL(file)
    : illustration.startsWith('data:')
      ? illustration
      : new URL(illustration, import.meta.url).href;
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return { image, visual: file ? 'photo' : 'ai' };
  } finally {
    if (file) URL.revokeObjectURL(url);
  }
}

function linesFor(ctx, text, width, maximum) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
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
  if (lines.length > maximum) visible[maximum - 1] += '…';
  return visible;
}

function draw(ctx, image, visual, row, progress) {
  const w = 720, h = 1280;
  ctx.fillStyle = '#0d1627'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#a6f0e1'; ctx.font = '600 28px sans-serif';
  ctx.fillText('PILIHAN PRODUK SHOPEE', 38, 84);
  ctx.fillStyle = '#182942'; ctx.fillRect(24, 132, 672, 670);
  if (image) {
    const scale = Math.min(620 / image.naturalWidth, 620 / image.naturalHeight) * (0.97 + 0.03 * progress);
    const iw = image.naturalWidth * scale, ih = image.naturalHeight * scale;
    ctx.drawImage(image, (w - iw) / 2, 467 - ih / 2, iw, ih);
    if (visual === 'ai') {
      ctx.fillStyle = '#0d1627';
      ctx.fillRect(44, 149, 148, 38);
      ctx.fillStyle = '#ffffff';
      ctx.font = '650 24px sans-serif';
      ctx.fillText('Ilustrasi AI', 55, 176);
    }
  } else {
    ctx.fillStyle = '#a6f0e1'; ctx.fillRect(58, 250, 100, 4);
    ctx.fillStyle = '#fff'; ctx.font = '700 48px sans-serif';
    linesFor(ctx, row.title, 592, 7).forEach((line, i) => ctx.fillText(line, 58, 323 + 57 * i, 592));
  }
  ctx.fillStyle = '#fff'; ctx.font = '700 35px sans-serif';
  const label = image ? row.title : row.shop;
  linesFor(ctx, label, 644, 4).forEach((line, i) => ctx.fillText(line, 38, 873 + 43 * i, 644));
  if (row.price) {
    ctx.fillStyle = '#a6f0e1'; ctx.font = '700 38px sans-serif';
    ctx.fillText('Harga saat ekspor: ' + row.price, 38, 1090, 644);
  }
  ctx.fillStyle = '#bac8dc'; ctx.font = '500 26px sans-serif';
  ctx.fillText('Cek harga terbaru di tautan afiliasi.', 38, 1130, 644);
  const subText = String(row.narrationText || '').trim();
  if (subText) {
    const words = subText.split(/\s+/);
    const chunks = [];
    for (let i = 0; i < words.length; i += 7) chunks.push(words.slice(i, i + 7).join(' '));
    const chunk = chunks[Math.min(chunks.length - 1, Math.floor(progress * chunks.length))] || '';
    if (chunk) {
      ctx.save();
      ctx.fillStyle = 'rgba(11,16,32,0.88)';
      ctx.fillRect(28, 1164, 664, 78);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 26px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(chunk, 360, 1212, 640);
      ctx.restore();
    }
  }
  ctx.fillRect(0, h - 8, w * progress, 8);
}

export function mp4Type() {
  return ['video/mp4;codecs=avc1.42001E,mp4a.40.2', 'video/mp4'].find(t => window.MediaRecorder?.isTypeSupported(t));
}

export async function renderProduct(row, file, context, narration, mime) {
  if (!row.title) throw Error('Nama produk kosong.');
  const { image, visual } = await productImage(file, row.title, row.image);
  let recorder, capture, destination, source, interval, deadline;
  try {
    const canvas = document.createElement('canvas'); canvas.width = 720; canvas.height = 1280;
    const ctx = canvas.getContext('2d'); draw(ctx, image, visual, row, 0);
    capture = canvas.captureStream(24);
    destination = context.createMediaStreamDestination();
    source = context.createBufferSource(); source.buffer = narration; source.connect(destination);
    const combined = new MediaStream([...capture.getVideoTracks(), ...destination.stream.getAudioTracks()]);
    recorder = new MediaRecorder(combined, { mimeType: mime, videoBitsPerSecond: 2500000 });
    const chunks = [];
    return await new Promise((resolve, reject) => {
      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      recorder.onstop = () => chunks.length ? resolve({ blob: new Blob(chunks, { type: 'video/mp4' }), visual }) : reject(Error('MP4 kosong.'));
      recorder.onerror = () => reject(Error('Browser gagal merekam MP4.'));
      source.onended = () => { if (recorder.state === 'recording') recorder.stop(); };
      recorder.start(1000); source.start();
      const begin = context.currentTime;
      interval = setInterval(() => {
        try { draw(ctx, image, visual, row, Math.min(1, (context.currentTime - begin) / narration.duration)); }
        catch { reject(Error('Gambar tidak dapat dirender.')); }
      }, 1000 / 24);
      deadline = setTimeout(() => reject(Error('Render terhenti. Aktifkan tab lalu coba lagi.')), narration.duration * 1000 + 20000);
    });
  } finally {
    clearInterval(interval); clearTimeout(deadline);
    if (recorder?.state === 'recording') recorder.stop();
    if (source) { source.onended = null; try { source.stop(); } catch {} source.disconnect(); }
    for (const stream of [capture, destination?.stream]) stream?.getTracks().forEach(t => t.stop());
  }
}
