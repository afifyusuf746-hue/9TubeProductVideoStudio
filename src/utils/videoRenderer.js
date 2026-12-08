import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import { buildMixedSoundtrack, decodeAudioBlob } from './audioMixer.js';
import { buildFullScriptText } from './scriptTemplate.js';

export const RESOLUTION_PRESETS = {
  '1080p': { label: 'Full HD (1920×1080)', width: 1920, height: 1080, bitrate: 6_000_000 },
  '720p': { label: 'HD (1280×720)', width: 1280, height: 720, bitrate: 3_500_000 },
  '480p': { label: 'SD (854×480 - Hemat Memori)', width: 854, height: 480, bitrate: 1_800_000 }
};

function splitIntoCaptionChunks(text, maxWords = 13) {
  const sentences = String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?])\s+/)
    .filter(Boolean);

  const chunks = [];
  for (const sentence of sentences) {
    const words = sentence.split(' ').filter(Boolean);
    if (words.length <= maxWords) {
      chunks.push(sentence);
    } else {
      for (let i = 0; i < words.length; i += maxWords) {
        chunks.push(words.slice(i, i + maxWords).join(' '));
      }
    }
  }
  return chunks;
}

export function buildSynchronizedSubtitles({ rawCues, script, narrationDurationSec, leadInSec = 0.75 }) {
  const normalized = [];

  if (Array.isArray(rawCues) && rawCues.length > 0) {
    for (const cue of rawCues) {
      const cleanText = String(cue.text || '').trim();
      if (!cleanText) continue;
      const subChunks = splitIntoCaptionChunks(cleanText, 14);
      const startBase = leadInSec + (Number(cue.startSec) || 0);
      const durTotal = Math.max(Number(cue.durationSec) || 1.5, 0.6);
      const totalChars = subChunks.reduce((acc, c) => acc + c.length, 0) || 1;

      let offset = startBase;
      for (const piece of subChunks) {
        const pieceDur = durTotal * (piece.length / totalChars);
        normalized.push({
          text: piece,
          startSec: offset,
          endSec: offset + pieceDur
        });
        offset += pieceDur;
      }
    }
    if (normalized.length > 0) return normalized;
  }

  // Proportional timing fallback if TTS engine didn't return sentence boundary metadata
  const fullText = buildFullScriptText(script);
  const chunks = splitIntoCaptionChunks(fullText, 13);
  const totalChars = chunks.reduce((sum, c) => sum + c.length, 0) || 1;
  let cursor = leadInSec;

  for (const chunk of chunks) {
    const dur = narrationDurationSec * (chunk.length / totalChars);
    normalized.push({
      text: chunk,
      startSec: cursor,
      endSec: cursor + dur
    });
    cursor += dur;
  }

  return normalized;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapLines(ctx, text, maxWidth) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

function drawSpotlightFrame({
  ctx,
  width,
  height,
  timeSec,
  totalDurationSec,
  project,
  images,
  subtitles
}) {
  const progress = Math.min(Math.max(timeSec / Math.max(totalDurationSec, 0.1), 0), 1);
  const isVertical = height > width;
  const s = isVertical ? width / 1080 : width / 1920;

  // 1. Clean Studio Gradient Background
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, '#070b19');
  bgGrad.addColorStop(0.52, '#0f1734');
  bgGrad.addColorStop(1, '#171130');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle moving studio radial glow
  const glowX = width * (0.35 + 0.15 * Math.sin(progress * Math.PI * 2));
  const glowY = height * 0.42;
  const radGrad = ctx.createRadialGradient(glowX, glowY, 10, glowX, glowY, width * 0.52);
  radGrad.addColorStop(0, 'rgba(124, 58, 237, 0.20)');
  radGrad.addColorStop(0.6, 'rgba(59, 130, 246, 0.07)');
  radGrad.addColorStop(1, 'rgba(7, 11, 25, 0)');
  ctx.fillStyle = radGrad;
  ctx.fillRect(0, 0, width, height);

  const padX = Math.round(64 * s);
  const headerTop = Math.round(42 * s);
  const headerH = Math.round(88 * s);

  // 2. Top Spotlight Header Bar
  drawRoundedRect(ctx, padX, headerTop, width - padX * 2, headerH, Math.round(18 * s));
  ctx.fillStyle = 'rgba(13, 20, 44, 0.88)';
  ctx.fill();
  ctx.lineWidth = Math.max(1.5 * s, 1);
  ctx.strokeStyle = 'rgba(139, 92, 246, 0.45)';
  ctx.stroke();

  // Spotlight Pill
  const pillX = padX + Math.round(22 * s);
  const pillY = headerTop + Math.round(22 * s);
  const pillW = Math.round(215 * s);
  const pillH = Math.round(44 * s);
  drawRoundedRect(ctx, pillX, pillY, pillW, pillH, Math.round(11 * s));
  ctx.fillStyle = '#6d28d9';
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = `700 ${Math.round(18 * s)}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('PRODUCT SPOTLIGHT', pillX + pillW / 2, pillY + pillH / 2);

  // Product Name in Header
  const priceLabel = project.price ? `${project.currency || 'USD'} ${project.price}` : '';
  const maxTitleWidth = width - padX * 2 - pillW - (priceLabel ? Math.round(310 * s) : Math.round(80 * s));
  ctx.fillStyle = '#f8fafc';
  ctx.font = `700 ${Math.round(26 * s)}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = 'left';
  const titleLines = wrapLines(ctx, project.productName || 'Featured Product', maxTitleWidth);
  ctx.fillText(titleLines[0] || '', pillX + pillW + Math.round(22 * s), headerTop + headerH / 2);

  // Listed Price Pill on Right
  if (priceLabel) {
    const priceBoxW = Math.round(230 * s);
    const priceBoxX = width - padX - priceBoxW - Math.round(22 * s);
    drawRoundedRect(ctx, priceBoxX, pillY, priceBoxW, pillH, Math.round(11 * s));
    ctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.55)';
    ctx.stroke();

    ctx.fillStyle = '#6ee7b7';
    ctx.font = `700 ${Math.round(22 * s)}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(priceLabel, priceBoxX + priceBoxW / 2, pillY + pillH / 2);
  }

  // 3. Main Stage Area (16:9 Two-Column Spotlight or Vertical Stack)
  const stageTop = headerTop + headerH + Math.round(28 * s);
  const subtitleZoneH = Math.round(168 * s);
  const footerZoneH = Math.round(48 * s);
  const stageH = height - stageTop - subtitleZoneH - footerZoneH - Math.round(24 * s);

  const specBullets = String(project.specifications || '')
    .split(/[;\n,]+/)
    .map((item) => item.trim())
    .filter(Boolean);

  if (!isVertical) {
    // 16:9 Landscape Split: Left Visual Showcase (58%), Right Verified Specs Card (40%)
    const gap = Math.round(28 * s);
    const leftW = Math.round((width - padX * 2 - gap) * 0.58);
    const rightW = width - padX * 2 - gap - leftW;
    const leftX = padX;
    const rightX = padX + leftW + gap;

    // Left Visual Frame
    drawRoundedRect(ctx, leftX, stageTop, leftW, stageH, Math.round(22 * s));
    ctx.fillStyle = 'rgba(10, 15, 35, 0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = Math.max(1.5 * s, 1);
    ctx.stroke();

    if (images.length > 0) {
      const slideDuration = Math.max(totalDurationSec / images.length, 6);
      const slideIndex = Math.floor(timeSec / slideDuration) % images.length;
      const localProgress = (timeSec % slideDuration) / slideDuration;
      const img = images[slideIndex];

      ctx.save();
      drawRoundedRect(
        ctx,
        leftX + Math.round(16 * s),
        stageTop + Math.round(16 * s),
        leftW - Math.round(32 * s),
        stageH - Math.round(32 * s),
        Math.round(16 * s)
      );
      ctx.clip();

      const innerW = leftW - Math.round(48 * s);
      const innerH = stageH - Math.round(48 * s);
      const fitScale = Math.min(innerW / img.width, innerH / img.height);
      const zoom = 1 + 0.045 * Math.sin(localProgress * Math.PI);
      const drawW = img.width * fitScale * zoom;
      const drawH = img.height * fitScale * zoom;
      const drawX = leftX + (leftW - drawW) / 2;
      const drawY = stageTop + (stageH - drawH) / 2;
      ctx.drawImage(img, drawX, drawY, drawW, drawH);
      ctx.restore();

      if (images.length > 1) {
        const badgeText = `IMAGE ${slideIndex + 1} / ${images.length}`;
        ctx.fillStyle = 'rgba(7, 11, 25, 0.78)';
        drawRoundedRect(
          ctx,
          leftX + Math.round(28 * s),
          stageTop + stageH - Math.round(56 * s),
          Math.round(145 * s),
          Math.round(34 * s),
          Math.round(9 * s)
        );
        ctx.fill();
        ctx.fillStyle = '#cbd5e1';
        ctx.font = `600 ${Math.round(15 * s)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(
          badgeText,
          leftX + Math.round(100 * s),
          stageTop + stageH - Math.round(39 * s)
        );
      }
    } else {
      // Clean Product Typography Showcase (strictly product-specific, zero unrelated stock photos)
      const centerX = leftX + leftW / 2;
      const centerY = stageTop + stageH / 2;

      ctx.fillStyle = 'rgba(124, 58, 237, 0.16)';
      drawRoundedRect(
        ctx,
        centerX - Math.round(150 * s),
        stageTop + Math.round(58 * s),
        Math.round(300 * s),
        Math.round(40 * s),
        Math.round(20 * s)
      );
      ctx.fill();

      ctx.fillStyle = '#c4b5fd';
      ctx.font = `700 ${Math.round(17 * s)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText('VERIFIED PRODUCT OVERVIEW', centerX, stageTop + Math.round(78 * s));

      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${Math.round(42 * s)}px system-ui, sans-serif`;
      const heroNameLines = wrapLines(ctx, project.productName || 'Featured Product', leftW - Math.round(110 * s));
      const lineStep = Math.round(54 * s);
      const startNameY = centerY - ((heroNameLines.length - 1) * lineStep) / 2 - Math.round(20 * s);
      heroNameLines.slice(0, 3).forEach((ln, idx) => {
        ctx.fillText(ln, centerX, startNameY + idx * lineStep);
      });

      if (specBullets.length > 0) {
        ctx.fillStyle = '#93c5fd';
        ctx.font = `600 ${Math.round(25 * s)}px system-ui, sans-serif`;
        ctx.fillText(
          specBullets.slice(0, 2).join('  •  '),
          centerX,
          stageTop + stageH - Math.round(78 * s)
        );
      }
    }

    // Right Verified Details & Disclosure Card
    drawRoundedRect(ctx, rightX, stageTop, rightW, stageH, Math.round(22 * s));
    ctx.fillStyle = 'rgba(13, 20, 44, 0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(124, 58, 237, 0.35)';
    ctx.stroke();

    const cardPad = Math.round(34 * s);
    let cursorY = stageTop + cardPad + Math.round(12 * s);

    ctx.fillStyle = '#a78bfa';
    ctx.font = `700 ${Math.round(18 * s)}px system-ui, sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText('SUPPLIED SPECIFICATIONS', rightX + cardPad, cursorY);
    cursorY += Math.round(38 * s);

    const shownSpecs = specBullets.length > 0 ? specBullets.slice(0, 5) : ['Official listing spotlight'];
    for (const item of shownSpecs) {
      drawRoundedRect(
        ctx,
        rightX + cardPad,
        cursorY,
        rightW - cardPad * 2,
        Math.round(58 * s),
        Math.round(12 * s)
      );
      ctx.fillStyle = 'rgba(30, 41, 59, 0.72)';
      ctx.fill();

      ctx.fillStyle = '#34d399';
      ctx.font = `700 ${Math.round(22 * s)}px system-ui, sans-serif`;
      ctx.fillText('✓', rightX + cardPad + Math.round(18 * s), cursorY + Math.round(30 * s));

      ctx.fillStyle = '#f1f5f9';
      ctx.font = `600 ${Math.round(22 * s)}px system-ui, sans-serif`;
      const itemLines = wrapLines(ctx, item, rightW - cardPad * 2 - Math.round(64 * s));
      ctx.fillText(itemLines[0] || '', rightX + cardPad + Math.round(48 * s), cursorY + Math.round(30 * s));

      cursorY += Math.round(70 * s);
    }

    if (project.promotion) {
      drawRoundedRect(
        ctx,
        rightX + cardPad,
        cursorY,
        rightW - cardPad * 2,
        Math.round(52 * s),
        Math.round(12 * s)
      );
      ctx.fillStyle = 'rgba(245, 158, 11, 0.16)';
      ctx.fill();
      ctx.fillStyle = '#fcd34d';
      ctx.font = `700 ${Math.round(20 * s)}px system-ui, sans-serif`;
      ctx.fillText(`PROMO: ${project.promotion}`.slice(0, 42), rightX + cardPad + Math.round(18 * s), cursorY + Math.round(27 * s));
      cursorY += Math.round(66 * s);
    }

    // Link & Mandatory Notice Box pinned near bottom of right card
    const noticeBoxH = Math.round(122 * s);
    const noticeY = stageTop + stageH - cardPad - noticeBoxH;
    drawRoundedRect(ctx, rightX + cardPad, noticeY, rightW - cardPad * 2, noticeBoxH, Math.round(14 * s));
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.stroke();

    ctx.fillStyle = '#c4b5fd';
    ctx.font = `700 ${Math.round(18 * s)}px system-ui, sans-serif`;
    ctx.fillText(
      project.affiliateLink ? 'Check Product Link in Description' : 'Product Information Notice',
      rightX + cardPad + Math.round(18 * s),
      noticeY + Math.round(30 * s)
    );

    ctx.fillStyle = '#94a3b8';
    ctx.font = `500 ${Math.round(16 * s)}px system-ui, sans-serif`;
    const disclaimerLines = wrapLines(
      ctx,
      'Price & availability may change. Links may be affiliate links.',
      rightW - cardPad * 2 - Math.round(36 * s)
    );
    disclaimerLines.slice(0, 2).forEach((dLine, idx) => {
      ctx.fillText(
        dLine,
        rightX + cardPad + Math.round(18 * s),
        noticeY + Math.round(62 * s) + idx * Math.round(24 * s)
      );
    });
  } else {
    // Optional 9:16 layout
    drawRoundedRect(ctx, padX, stageTop, width - padX * 2, stageH, Math.round(22 * s));
    ctx.fillStyle = 'rgba(10, 15, 35, 0.92)';
    ctx.fill();
    if (images.length > 0) {
      const slideIdx = Math.floor((timeSec / Math.max(totalDurationSec, 1)) * images.length) % images.length;
      const img = images[slideIdx];
      const fitScale = Math.min((width - padX * 2 - 40) / img.width, (stageH - 40) / img.height);
      const dw = img.width * fitScale;
      const dh = img.height * fitScale;
      ctx.drawImage(img, (width - dw) / 2, stageTop + (stageH - dh) / 2, dw, dh);
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${Math.round(36 * s)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      const specLines = wrapLines(ctx, project.specifications || project.productName, width - padX * 3);
      specLines.forEach((ln, idx) => {
        ctx.fillText(ln, width / 2, stageTop + stageH * 0.4 + idx * Math.round(48 * s));
      });
    }
  }

  // 4. Synchronized English Subtitle Box (Broadcast Lower-Third)
  const activeCue = subtitles.find((c) => timeSec >= c.startSec && timeSec <= c.endSec + 0.08) || null;
  const subBoxY = stageTop + stageH + Math.round(18 * s);
  const subBoxH = subtitleZoneH - Math.round(12 * s);

  drawRoundedRect(ctx, padX, subBoxY, width - padX * 2, subBoxH, Math.round(18 * s));
  ctx.fillStyle = 'rgba(6, 9, 22, 0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(139, 92, 246, 0.5)';
  ctx.lineWidth = Math.max(1.5 * s, 1);
  ctx.stroke();

  if (activeCue?.text) {
    ctx.fillStyle = '#ffffff';
    ctx.font = `600 ${Math.round(30 * s)}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const cueLines = wrapLines(ctx, activeCue.text, width - padX * 2 - Math.round(90 * s)).slice(0, 3);
    const lineH = Math.round(40 * s);
    const firstLineY = subBoxY + subBoxH / 2 - ((cueLines.length - 1) * lineH) / 2;
    cueLines.forEach((line, idx) => {
      ctx.fillText(line, width / 2, firstLineY + idx * lineH);
    });
  } else {
    ctx.fillStyle = '#cbd5e1';
    ctx.font = `600 ${Math.round(24 * s)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      project.productName || 'Product Spotlight',
      width / 2,
      subBoxY + subBoxH / 2
    );
  }

  // 5. Bottom Progress Bar & Notice Footer
  const barY = height - Math.round(26 * s);
  const barW = width - padX * 2;
  ctx.fillStyle = 'rgba(30, 41, 59, 0.9)';
  ctx.fillRect(padX, barY, barW, Math.round(7 * s));
  ctx.fillStyle = '#8b5cf6';
  ctx.fillRect(padX, barY, barW * progress, Math.round(7 * s));
}

async function loadProjectImages(mediaItems) {
  const loaded = [];
  for (const item of mediaItems || []) {
    if (item.type !== 'image') continue;
    const src = item.previewUrl || item.dataUrl;
    if (!src) continue;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise((resolve) => {
      img.onload = resolve;
      img.onerror = resolve;
      img.src = src;
    });
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      loaded.push(img);
    }
  }
  return loaded;
}

async function selectSupportedWebCodecsConfig({ preferredKey = '1080p', isVertical = false }) {
  if (typeof VideoEncoder === 'undefined' || typeof AudioEncoder === 'undefined') {
    return null;
  }

  const order =
    preferredKey === '480p'
      ? ['480p']
      : preferredKey === '720p'
      ? ['720p', '480p']
      : ['1080p', '720p', '480p'];

  const avcCandidates = ['avc1.640028', 'avc1.4d0028', 'avc1.420028', 'avc1.42001f', 'avc1.42E01E'];

  let chosenVideo = null;
  let chosenPresetKey = null;

  for (const key of order) {
    const preset = RESOLUTION_PRESETS[key];
    const width = isVertical ? preset.height : preset.width;
    const height = isVertical ? preset.width : preset.height;
    // Ensure even dimensions for H.264 macroblocks
    const evenW = width % 2 === 0 ? width : width - 1;
    const evenH = height % 2 === 0 ? height : height - 1;

    for (const codec of avcCandidates) {
      try {
        const check = await VideoEncoder.isConfigSupported({
          codec,
          width: evenW,
          height: evenH,
          bitrate: preset.bitrate,
          framerate: 24
        });
        if (check?.supported) {
          chosenVideo = check.config;
          chosenPresetKey = key;
          break;
        }
      } catch {
        // Try next codec profile
      }
    }
    if (chosenVideo) break;
  }

  if (!chosenVideo) return null;

  // Check AAC support first (standard H.264 + AAC MP4), fallback to Opus-in-MP4 if browser lacks AAC encoder
  const audioCandidates = [
    { codec: 'mp4a.40.2', muxerCodec: 'aac', sampleRate: 48000, numberOfChannels: 2, bitrate: 128_000 },
    { codec: 'opus', muxerCodec: 'opus', sampleRate: 48000, numberOfChannels: 2, bitrate: 128_000 }
  ];

  let chosenAudio = null;
  let muxerAudioCodec = 'aac';
  for (const cand of audioCandidates) {
    try {
      const check = await AudioEncoder.isConfigSupported({
        codec: cand.codec,
        sampleRate: cand.sampleRate,
        numberOfChannels: cand.numberOfChannels,
        bitrate: cand.bitrate
      });
      if (check?.supported) {
        chosenAudio = check.config;
        muxerAudioCodec = cand.muxerCodec;
        break;
      }
    } catch {}
  }

  if (!chosenAudio) return null;

  return {
    videoConfig: chosenVideo,
    audioConfig: chosenAudio,
    muxerAudioCodec,
    presetKey: chosenPresetKey
  };
}

async function encodeWithWebCodecsMp4({
  project,
  mixedBuffer,
  totalDurationSec,
  images,
  subtitles,
  webCodecsPlan,
  onProgress
}) {
  const { videoConfig, audioConfig, muxerAudioCodec, presetKey } = webCodecsPlan;
  const width = videoConfig.width;
  const height = videoConfig.height;
  const fps = 24;
  const totalFrames = Math.max(Math.ceil(totalDurationSec * fps), fps);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width,
      height,
      frameRate: fps
    },
    audio: {
      codec: muxerAudioCodec,
      numberOfChannels: audioConfig.numberOfChannels,
      sampleRate: audioConfig.sampleRate
    },
    fastStart: 'in-memory'
  });

  let encoderError = null;

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      encoderError = err;
    }
  });
  videoEncoder.configure(videoConfig);

  const audioEncoder = new AudioEncoder({
    output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    error: (err) => {
      encoderError = err;
    }
  });
  audioEncoder.configure(audioConfig);

  // 1. Encode full mixed audio track (Narrator + Soft Background Music)
  onProgress({
    step: 'Mengodekan trek audio narasi & musik latar (AAC)...',
    percent: 24
  });

  const numChannels = mixedBuffer.numberOfChannels;
  const sampleRate = mixedBuffer.sampleRate;
  const totalSamples = mixedBuffer.length;
  const chunkFrames = 4096;
  const ch0 = mixedBuffer.getChannelData(0);
  const ch1 = numChannels > 1 ? mixedBuffer.getChannelData(1) : ch0;

  for (let offset = 0; offset < totalSamples; offset += chunkFrames) {
    if (encoderError) throw encoderError;
    const count = Math.min(chunkFrames, totalSamples - offset);
    const planar = new Float32Array(count * 2);
    planar.set(ch0.subarray(offset, offset + count), 0);
    planar.set(ch1.subarray(offset, offset + count), count);

    const audioData = new AudioData({
      format: 'f32-planar',
      sampleRate,
      numberOfFrames: count,
      numberOfChannels: 2,
      timestamp: Math.round((offset / sampleRate) * 1_000_000),
      data: planar
    });
    audioEncoder.encode(audioData);
    audioData.close();

    if (audioEncoder.encodeQueueSize > 16) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  await audioEncoder.flush();

  // 2. Render & Encode H.264 Video Frames with Synchronized English Subtitles
  const frameDurationUs = Math.round(1_000_000 / fps);
  for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
    if (encoderError) throw encoderError;
    const timeSec = frameIdx / fps;

    drawSpotlightFrame({
      ctx,
      width,
      height,
      timeSec,
      totalDurationSec,
      project,
      images,
      subtitles
    });

    const timestampUs = Math.round(timeSec * 1_000_000);
    const videoFrame = new VideoFrame(canvas, {
      timestamp: timestampUs,
      duration: frameDurationUs
    });

    const isKeyFrame = frameIdx % (fps * 2) === 0;
    videoEncoder.encode(videoFrame, { keyFrame: isKeyFrame });
    videoFrame.close();

    if (videoEncoder.encodeQueueSize > 10) {
      await new Promise((resolve) => {
        const check = () => {
          if (videoEncoder.encodeQueueSize <= 5 || encoderError) resolve();
          else setTimeout(check, 4);
        };
        check();
      });
    } else if (frameIdx % 12 === 0) {
      await new Promise((r) => setTimeout(r, 0));
    }

    if (frameIdx % 8 === 0 || frameIdx === totalFrames - 1) {
      const ratio = (frameIdx + 1) / totalFrames;
      onProgress({
        step: `Merender video MP4 ${width}×${height} (${Math.round(ratio * 100)}%)...`,
        percent: Math.min(96, 30 + Math.round(ratio * 66))
      });
    }
  }

  onProgress({ step: 'Menyelesaikan muxing kontainer MP4...', percent: 98 });
  await videoEncoder.flush();
  videoEncoder.close();
  audioEncoder.close();
  muxer.finalize();

  const mp4Blob = new Blob([target.buffer], { type: 'video/mp4' });
  return {
    videoBlob: mp4Blob,
    mimeType: `video/mp4; codecs="${videoConfig.codec}, ${audioConfig.codec}"`,
    extension: 'mp4',
    resolutionLabel: `${width}×${height} (${presetKey.toUpperCase()})`
  };
}

async function encodeWithMediaRecorderFallback({
  project,
  mixedBuffer,
  totalDurationSec,
  images,
  subtitles,
  preferredKey,
  isVertical,
  onProgress
}) {
  const preset = RESOLUTION_PRESETS[preferredKey] || RESOLUTION_PRESETS['720p'];
  const width = isVertical ? preset.height : preset.width;
  const height = isVertical ? preset.width : preset.height;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const audioCtx = new AudioCtx();
  const dest = audioCtx.createMediaStreamDestination();

  const canvasStream = canvas.captureStream(24);
  const combinedStream = new MediaStream([
    ...canvasStream.getVideoTracks(),
    ...dest.stream.getAudioTracks()
  ]);

  let mimeType = 'video/mp4';
  let extension = 'mp4';
  if (MediaRecorder.isTypeSupported('video/mp4;codecs=avc1,mp4a.40.2')) {
    mimeType = 'video/mp4;codecs=avc1,mp4a.40.2';
  } else if (MediaRecorder.isTypeSupported('video/mp4')) {
    mimeType = 'video/mp4';
  } else if (MediaRecorder.isTypeSupported('video/webm;codecs=h264,opus')) {
    mimeType = 'video/webm;codecs=h264,opus';
    extension = 'webm';
  } else {
    mimeType = 'video/webm';
    extension = 'webm';
  }

  const recorder = new MediaRecorder(combinedStream, {
    mimeType,
    videoBitsPerSecond: preset.bitrate
  });

  const chunks = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };
  const stopped = new Promise((resolve) => {
    recorder.onstop = resolve;
  });

  const source = audioCtx.createBufferSource();
  source.buffer = mixedBuffer;
  source.connect(dest);

  recorder.start(250);
  const startAudioTime = audioCtx.currentTime;
  source.start(startAudioTime);

  await new Promise((resolve) => {
    const timer = setInterval(() => {
      const elapsed = audioCtx.currentTime - startAudioTime;
      const clamped = Math.min(elapsed, totalDurationSec);
      drawSpotlightFrame({
        ctx,
        width,
        height,
        timeSec: clamped,
        totalDurationSec,
        project,
        images,
        subtitles
      });
      const ratio = Math.min(clamped / totalDurationSec, 1);
      onProgress({
        step: `Merender video real-time ${width}×${height} (${Math.round(ratio * 100)}%)...`,
        percent: Math.min(97, 25 + Math.round(ratio * 72))
      });
      if (elapsed >= totalDurationSec) {
        clearInterval(timer);
        resolve();
      }
    }, 1000 / 24);
  });

  try {
    source.stop();
  } catch {}
  recorder.stop();
  await stopped;
  await audioCtx.close();

  return {
    videoBlob: new Blob(chunks, { type: extension === 'mp4' ? 'video/mp4' : mimeType }),
    mimeType,
    extension,
    resolutionLabel: `${width}×${height}`
  };
}

export async function renderProductSpotlightMp4({
  project,
  audioBlob,
  rawCues = [],
  onProgress = () => {}
}) {
  if (!audioBlob) {
    throw new Error('Audio narasi belum tersedia. Buat audio narasi terlebih dahulu.');
  }

  onProgress({ step: 'Mendekode audio narasi & menyinkronkan musik latar lembut...', percent: 10 });
  const narrationBuffer = await decodeAudioBlob(audioBlob);

  const leadInSec = 0.75;
  const tailOutSec = 1.5;
  const { mixedBuffer, totalDurationSec } = await buildMixedSoundtrack({
    narrationBuffer,
    leadInSec,
    tailOutSec,
    bgMusicEnabled: project.bgMusicEnabled !== false,
    bgMusicVolume: project.bgMusicVolume ?? 0.08
  });

  onProgress({ step: 'Memuat gambar produk & menyusun subtitle bahasa Inggris...', percent: 18 });
  const images = await loadProjectImages(project.media);
  const subtitles = buildSynchronizedSubtitles({
    rawCues,
    script: project.script,
    narrationDurationSec: narrationBuffer.duration,
    leadInSec
  });

  const isVertical = project.aspectRatio === '9:16';
  const preferredResolution = project.resolution || '1080p';

  const webCodecsPlan = await selectSupportedWebCodecsConfig({
    preferredKey: preferredResolution,
    isVertical
  });

  let renderResult;
  let downgradedNotice = null;

  if (webCodecsPlan) {
    if (webCodecsPlan.presetKey !== preferredResolution) {
      downgradedNotice = `Perangkat tidak mendukung encoder H.264 ${preferredResolution}; otomatis menyesuaikan ke ${webCodecsPlan.presetKey.toUpperCase()}.`;
    }
    try {
      renderResult = await encodeWithWebCodecsMp4({
        project,
        mixedBuffer,
        totalDurationSec,
        images,
        subtitles,
        webCodecsPlan,
        onProgress
      });
    } catch (firstErr) {
      // Automatic fallback to 720p if 1080p hardware encoder failed mid-stream
      if (webCodecsPlan.presetKey === '1080p') {
        const fallbackPlan = await selectSupportedWebCodecsConfig({
          preferredKey: '720p',
          isVertical
        });
        if (fallbackPlan) {
          downgradedNotice =
            'Resolusi 1920×1080 melebihi kapasitas encoder perangkat; otomatis berhasil dirender pada 1280×720 (HD).';
          renderResult = await encodeWithWebCodecsMp4({
            project,
            mixedBuffer,
            totalDurationSec,
            images,
            subtitles,
            webCodecsPlan: fallbackPlan,
            onProgress
          });
        } else {
          throw firstErr;
        }
      } else {
        throw firstErr;
      }
    }
  } else {
    renderResult = await encodeWithMediaRecorderFallback({
      project,
      mixedBuffer,
      totalDurationSec,
      images,
      subtitles,
      preferredKey: preferredResolution === '1080p' ? '720p' : preferredResolution,
      isVertical,
      onProgress
    });
  }

  onProgress({ step: 'Selesai! File MP4 siap dipratinjau dan diunduh.', percent: 100 });

  return {
    ...renderResult,
    durationSec: totalDurationSec,
    narrationDurationSec: narrationBuffer.duration,
    subtitles,
    downgradedNotice
  };
}
