export function illustrationFor(title) {
  if (/\btempered\s+glass\b/i.test(title)) return './illustrations/tempered-glass.webp';
  if (/\bkabel\b/i.test(title) && /\bmicro\s*usb\b|\busb\s*micro\b/i.test(title)) {
    return './illustrations/micro-usb.webp';
  }
  return null;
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
  const url = file ? URL.createObjectURL(file) : new URL(illustration, import.meta.url).href;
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
  ctx.fillText('Cek harga terbaru di tautan afiliasi.', 38, 1166, 644);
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
