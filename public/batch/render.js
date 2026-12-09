function loadMedia(url, isVideo) {
  return new Promise((resolve, reject) => {
    const el = document.createElement(isVideo ? 'video' : 'img');
    el.crossOrigin = 'anonymous';
    el.muted = true; el.loop = true; el.playsInline = true;
    const cleanup = () => { clearTimeout(timer); el.onloadeddata = el.onload = el.onerror = null; };
    const fail = () => { cleanup(); el.removeAttribute('src'); if (isVideo) el.load(); reject(Error('Media produk gagal dimuat.')); };
    const timer = setTimeout(fail, 12000);
    el[isVideo ? 'onloadeddata' : 'onload'] = () => { cleanup(); resolve(el); };
    el.onerror = fail;
    el.src = url;
  });
}

async function visual(row) {
  const remote = value => { try { return ['https:', 'http:'].includes(new URL(value).protocol); } catch { return false; } };
  if (remote(row.video) && new URL(row.video).protocol === 'https:') {
    try {
      const clip = await loadMedia(row.video, true);
      try {
        await clip.play();
        if (clip.videoWidth > 0 && clip.videoHeight > 0) return clip;
      } catch {}
      clip.pause(); clip.removeAttribute('src'); clip.load();
    } catch { /* Try the product photo. */ }
  }
  if (remote(row.image)) {
    try {
      const img = await loadMedia(row.image, false);
      if (img.naturalWidth > 0 && img.naturalHeight > 0) return img;
    } catch {}
    const proxied = await loadMedia('/api/image-proxy?url=' + encodeURIComponent(row.image), false);
    if (proxied.naturalWidth > 0 && proxied.naturalHeight > 0) return proxied;
  }
  throw Error('Produk tidak memiliki gambar/video valid (dimensi media 0).');
}

function subtitleChunks(scriptText) {
  const clean = String(scriptText || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const words = clean.split(' ');
  const chunks = [];
  for (let i = 0; i < words.length; i += 7) {
    chunks.push(words.slice(i, i + 7).join(' '));
  }
  return chunks;
}

function drawSubtitle(ctx, row, progress) {
  const chunks = subtitleChunks(row.script);
  if (!chunks.length) return;
  const idx = Math.min(chunks.length - 1, Math.floor(progress * chunks.length));
  const text = chunks[idx];
  if (!text) return;
  ctx.save();
  ctx.font = 'bold 28px sans-serif';
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    const next = line ? line + ' ' + w : w;
    if (line && ctx.measureText(next).width > 620) { lines.push(line); line = w; } else line = next;
  }
  if (line) lines.push(line);
  const boxH = lines.length * 36 + 20;
  const boxY = 1262 - boxH;
  ctx.fillStyle = 'rgba(11, 16, 32, 0.84)';
  ctx.fillRect(32, boxY, 656, boxH);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  lines.forEach((l, i) => ctx.fillText(l, 360, boxY + 34 + i * 36, 632));
  ctx.restore();
}

function draw(ctx, el, row, progress) {
  const w = 720, h = 1280, video = el.tagName === 'VIDEO';
  const iw = video ? el.videoWidth : el.naturalWidth, ih = video ? el.videoHeight : el.naturalHeight;
  const scale = Math.min(660 / iw, 690 / ih) * (video ? 1 : 0.97 + 0.03 * progress);
  const isPt = row.narrationLang === 'pt-BR' || row.country === 'BR';
  ctx.fillStyle = '#0d1627'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#a6f0e1'; ctx.font = '600 27px sans-serif';
  ctx.fillText(isPt ? 'PRODUTO EM DESTAQUE' : 'PRODUCT SPOTLIGHT', 38, 85);
  ctx.fillStyle = '#fff'; ctx.fillRect(24, 133, 672, 720);
  ctx.drawImage(el, (w - iw * scale) / 2, 493 - ih * scale / 2, iw * scale, ih * scale);
  ctx.font = 'bold 40px sans-serif'; ctx.fillStyle = '#fff';
  const words = row.title.split(/\s+/); const lines = []; let line = '';
  for (const word of words) {
    const next = line ? line + ' ' + word : word;
    if (line && ctx.measureText(next).width > 644) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  lines.slice(0, 3).forEach((l, i) => ctx.fillText(l + (i === 2 && lines.length > 3 ? '…' : ''), 38, 922 + i * 48, 644));
  ctx.fillStyle = '#a6f0e1'; ctx.font = 'bold 42px sans-serif'; ctx.fillText(row.price || '', 38, 1104, 644);
  drawSubtitle(ctx, row, progress);
  ctx.fillStyle = '#a6f0e1';
  ctx.fillRect(0, h - 8, w * progress, 8);
}

export function mp4Type() {
  return ['video/mp4;codecs=avc1.42001E,mp4a.40.2', 'video/mp4'].find(t => window.MediaRecorder?.isTypeSupported(t));
}

export async function renderProduct(row, context, narration, mime) {
  if (!row.title) throw Error('Nama produk kosong.');
  const el = await visual(row);
  let recorder, capture, destination, source, interval, deadline;
  try {
    const canvas = document.createElement('canvas'); canvas.width = 720; canvas.height = 1280;
    const ctx = canvas.getContext('2d'); draw(ctx, el, row, 0);
    capture = canvas.captureStream(24);
    destination = context.createMediaStreamDestination();
    source = context.createBufferSource(); source.buffer = narration; source.connect(destination);
    const combined = new MediaStream([...capture.getVideoTracks(), ...destination.stream.getAudioTracks()]);
    recorder = new MediaRecorder(combined, { mimeType: mime, videoBitsPerSecond: 2500000 });
    const chunks = [];
    return await new Promise((resolve, reject) => {
      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      recorder.onstop = () => chunks.length ? resolve(new Blob(chunks, { type: 'video/mp4' })) : reject(Error('MP4 kosong.'));
      recorder.onerror = () => reject(Error('Browser gagal merekam MP4.'));
      source.onended = () => { if (recorder.state === 'recording') recorder.stop(); };
      recorder.start(1000); source.start();
      const begin = context.currentTime;
      interval = setInterval(() => {
        try { draw(ctx, el, row, Math.min(1, (context.currentTime - begin) / narration.duration)); }
        catch { reject(Error('Gambar tidak dapat dirender.')); }
      }, 1000 / 24);
      deadline = setTimeout(() => reject(Error('Render terhenti. Aktifkan tab lalu coba lagi.')), narration.duration * 1000 + 20000);
    });
  } finally {
    clearInterval(interval); clearTimeout(deadline);
    if (recorder?.state === 'recording') recorder.stop();
    if (source) { source.onended = null; try { source.stop(); } catch {} source.disconnect(); }
    for (const stream of [capture, destination?.stream]) stream?.getTracks().forEach(t => t.stop());
    if (el.tagName === 'VIDEO') { el.pause(); el.removeAttribute('src'); el.load(); }
  }
}
