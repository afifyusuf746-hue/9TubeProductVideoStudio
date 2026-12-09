import { createHash } from 'node:crypto';
import {
  EDGE_FEMALE_VOICES,
  getServerGeminiKey,
  sanitizeErrorMessage,
  synthesizeEdgeNeural,
} from '../server/ttsEngine.js';

export const maxDuration = 60;

function generateCategorySvg(title) {
  const t = String(title || '').toLowerCase();
  let tag = 'PRODUK PILIHAN';
  let c1 = '#0284c7';
  let c2 = '#38bdf8';
  if (/headset|earphone|tws|speaker|mic|audio|bluetooth/.test(t)) {
    tag = 'AUDIO & GADGET'; c1 = '#1d4ed8'; c2 = '#06b6d4';
  } else if (/casing|case|charger|powerbank|holder|stand|hp|phone|usb|kabel/.test(t)) {
    tag = 'AKSESORIS HP'; c1 = '#7c3aed'; c2 = '#ec4899';
  } else if (/baju|kaos|kemeja|celana|jaket|tas|sepatu|dress|hijab/.test(t)) {
    tag = 'FASHION & GAYA'; c1 = '#be185d'; c2 = '#f59e0b';
  } else if (/skincare|serum|lip|parfum|sabun|cream|bedak|makeup/.test(t)) {
    tag = 'BEAUTY & CARE'; c1 = '#db2777'; c2 = '#fb7185';
  } else if (/dapur|botol|tumbler|panci|pisau|blender|lampu|rak|rumah/.test(t)) {
    tag = 'HOME & LIVING'; c1 = '#0f766e'; c2 = '#34d399';
  }
  const safeTitle = String(title || 'Produk Shopee').replace(/[<>&"']/g, '').slice(0, 36);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="620" height="620" viewBox="0 0 620 620"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs><rect width="620" height="620" rx="36" fill="#0f1b2e"/><circle cx="310" cy="270" r="165" fill="url(#g)" opacity="0.22"/><circle cx="310" cy="270" r="120" fill="url(#g)" opacity="0.88"/><rect x="255" y="215" width="110" height="110" rx="24" fill="#ffffff" opacity="0.92"/><path d="M280 270 l22 22 l42 -44" stroke="${c1}" stroke-width="12" fill="none" stroke-linecap="round" stroke-linejoin="round"/><rect x="130" y="435" width="360" height="44" rx="22" fill="#1e293b" stroke="${c2}" stroke-width="2"/><text x="310" y="464" font-family="sans-serif" font-size="22" font-weight="bold" fill="#e2e8f0" text-anchor="middle">${tag}</text><text x="310" y="528" font-family="sans-serif" font-size="24" font-weight="bold" fill="#ffffff" text-anchor="middle">${safeTitle}</text></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

function buildSubtitles(scriptText) {
  const words = String(scriptText || '').trim().split(/\s+/).filter(Boolean);
  const chunks = [];
  for (let i = 0; i < words.length; i += 7) {
    chunks.push(words.slice(i, i + 7).join(' '));
  }
  return chunks;
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => null);
    const title = String(body?.title || '').trim();
    const price = String(body?.price || '').trim();
    const shop = String(body?.shop || '').trim();
    const link = String(body?.link || '').trim();
    const imageUrl = String(body?.image || '').trim();
    const narrationLang = body?.narrationLang === 'pt-BR' ? 'pt-BR' : 'en-US';
    const voiceId = String(body?.voiceId || (narrationLang === 'pt-BR' ? 'pt-BR-FranciscaNeural' : 'en-US-JennyNeural')).trim();
    const customAudioBase64 = typeof body?.customAudioBase64 === 'string' ? body.customAudioBase64 : '';
    const channelKey = String(body?.channelKey || 'adhella').trim();

    if (!title) {
      return Response.json({ ok: false, error: 'Judul produk wajib diisi.' }, { status: 400 });
    }

    const visualAsset = /^https?:\/\//i.test(imageUrl)
      ? { type: 'photo', url: imageUrl }
      : { type: 'ai_svg', url: generateCategorySvg(title) };

    const isPt = narrationLang === 'pt-BR';
    const script = isPt
      ? `Confira este produto em destaque: ${title}.${price ? ` Preço listado: ${price}.` : ''} Confira detalhes e disponibilidade no link da descrição. Posso ganhar uma comissão através deste link de afiliado.`
      : `Here's a look at a featured listing for ${title}.${price ? ` Listed price: ${price}.` : ''} Review the exact variant and current price via the affiliate link in the description. I may earn a commission if you buy through this link.`;

    const seoTitle = title.slice(0, 95);
    const hashtags = isPt ? '#Ofertas #ShopeeBrasil #Afiliado #Destaque' : '#ProductSpotlight #Finds #Affiliate #Deals';
    const seoDescription = [
      title,
      price ? (isPt ? `Preço listado: ${price}` : `Listed price: ${price}`) : '',
      shop ? `Store: ${shop}` : '',
      link ? `${isPt ? 'Link do produto' : 'Product link'}: ${link}` : '',
      isPt
        ? 'Divulgação: posso ganhar comissão sem custo adicional para você. Preços sujeitos a alterações.'
        : 'Disclosure: I may earn a commission at no extra cost to you. Pricing and availability are subject to change.',
      hashtags,
    ]
      .filter(Boolean)
      .join('\n\n');

    let audioResult;
    if (customAudioBase64) {
      audioResult = {
        source: 'owner_recording',
        voiceId: 'owner-custom',
        mimeType: 'audio/mpeg',
        audioBase64: customAudioBase64,
      };
    } else {
      const edgeVoice = EDGE_FEMALE_VOICES.find((v) => v.id === voiceId) || EDGE_FEMALE_VOICES[0];
      const tts = await synthesizeEdgeNeural({ text: script, voiceName: edgeVoice.id, speechRate: 1 });
      audioResult = {
        source: 'ai_tts',
        voiceId: edgeVoice.id,
        mimeType: tts.mimeType,
        audioBase64Length: tts.audioBuffer.length,
        audioBase64: tts.audioBuffer.toString('base64'),
      };
    }

    const subtitles = buildSubtitles(script);
    const productHash = createHash('sha256').update(`${title}|${link}`).digest('hex').slice(0, 16);

    const qcChecks = {
      hasVisual: Boolean(visualAsset.url),
      hasAudio: Boolean(audioResult.audioBase64),
      hasSubtitles: subtitles.length > 0,
      hasAffiliateDisclosure: /commission|comiss/i.test(seoDescription),
      validAffiliateLink: !link || /^https?:\/\//i.test(link),
    };
    const qcPassed = Object.values(qcChecks).every(Boolean);

    return Response.json({
      ok: true,
      productHash,
      channelKey,
      narrationLang,
      visual: visualAsset,
      script,
      subtitles,
      seo: { title: seoTitle, description: seoDescription, hashtags },
      audio: {
        source: audioResult.source,
        voiceId: audioResult.voiceId,
        mimeType: audioResult.mimeType,
        audioBase64: audioResult.audioBase64,
      },
      facebookReel: {
        ready: qcPassed,
        caption: `${seoTitle}\n\n${link ? 'Link: ' + link + '\n\n' : ''}${hashtags}`,
        manualBannerRequired: true,
        manualBannerNote:
          'API resmi Meta tidak mendukung pemasangan banner produk Shopee secara otomatis; unggah video dan pasang banner Shopee secara manual di Meta Business Suite / Reels.',
      },
      qc: { passed: qcPassed, checks: qcChecks },
      mp4RenderingNote:
        'Muxing MP4 vertikal 720x1280 dilakukan di browser 9Tube (/batch/shopee.html atau /batch) karena Vercel Serverless tidak menyediakan ffmpeg.',
      geminiConfigured: Boolean(getServerGeminiKey()),
    });
  } catch (err) {
    return Response.json({ ok: false, error: sanitizeErrorMessage(err?.message) }, { status: 500 });
  }
}
