import { metric } from '@vercel/functions';
import { getServerGeminiKey, sanitizeErrorMessage } from '../server/ttsEngine.js';

export const maxDuration = 60;

const GEMINI_IMAGE_MODELS = [
  'gemini-2.5-flash-image',
  'gemini-2.0-flash-exp-image-generation'
];

async function generateWithCustomHook({ title, prompt, category, aspectRatio, scene }) {
  const hookUrl = (process.env.IMAGE_GEN_WEBHOOK_URL || '').trim();
  if (!hookUrl) return null;

  const headers = { 'Content-Type': 'application/json' };
  const hookToken = (process.env.IMAGE_GEN_WEBHOOK_TOKEN || '').trim();
  if (hookToken) headers.Authorization = `Bearer ${hookToken}`;

  const res = await fetch(hookUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({ title, prompt, category, aspectRatio, scene }),
    signal: AbortSignal.timeout(35000)
  });

  if (!res.ok) {
    throw Object.assign(new Error(`Webhook generator gambar merespons HTTP ${res.status}`), { status: res.status });
  }

  const data = await res.json().catch(() => null);
  if (data?.imageBase64) {
    return {
      imageBase64: data.imageBase64,
      mimeType: data.mimeType || 'image/png',
      provider: 'custom-hook'
    };
  }
  if (data?.imageDataUrl && data.imageDataUrl.startsWith('data:image/')) {
    const [meta, b64] = data.imageDataUrl.split(',');
    const mimeMatch = meta.match(/^data:(image\/[^;]+)/i);
    return {
      imageBase64: b64,
      mimeType: mimeMatch ? mimeMatch[1] : 'image/png',
      provider: 'custom-hook'
    };
  }
  throw new Error('Webhook generator gambar tidak mengembalikan data gambar yang valid.');
}

async function generateWithGemini({ prompt, apiKey }) {
  let lastError = 'Gemini image generation failed.';
  let lastStatus = 502;

  for (const model of GEMINI_IMAGE_MODELS) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text: `${prompt}\n\nRequirements: Portrait 9:16 vertical composition, photorealistic commercial product photography, no text overlay, no fake brand logos, no watermarks, safe for e-commerce.`
              }
            ]
          }
        ],
        generationConfig: {
          responseModalities: ['IMAGE', 'TEXT']
        }
      }),
      signal: AbortSignal.timeout(40000)
    });

    if (res.status === 404) {
      lastStatus = 404;
      lastError = `Model ${model} tidak tersedia.`;
      continue;
    }

    if (!res.ok) {
      lastStatus = res.status;
      const errData = await res.json().catch(() => ({}));
      lastError = errData?.error?.message || `HTTP ${res.status}`;
      continue;
    }

    const data = await res.json().catch(() => null);
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const imgPart = parts.find((p) => p?.inlineData?.data && p?.inlineData?.mimeType?.startsWith('image/'));
    if (imgPart) {
      return {
        imageBase64: imgPart.inlineData.data,
        mimeType: imgPart.inlineData.mimeType,
        provider: model
      };
    }
    lastError = 'Respons Gemini tidak memuat data gambar.';
  }

  throw Object.assign(new Error(lastError), { status: lastStatus });
}

async function generateWithPollinations({ prompt, seed }) {
  const attempts = [
    { model: '', label: 'pollinations-default' },
    { model: 'flux', label: 'pollinations-flux' }
  ];

  let lastError = 'Pollinations tidak merespons.';
  let lastStatus = 502;

  for (let i = 0; i < attempts.length; i++) {
    const { model, label } = attempts[i];
    const effectiveSeed = (Number(seed) || 101) + i * 31;
    const encodedPrompt = encodeURIComponent(prompt.slice(0, 750));
    const modelParam = model ? `&model=${encodeURIComponent(model)}` : '';
    const url = `https://image.pollinations.ai/prompt/${encodedPrompt}?width=720&height=1280&nologo=true&seed=${effectiveSeed}${modelParam}`;

    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          Accept: 'image/jpeg,image/png,image/webp,image/*,*/*;q=0.8',
          'User-Agent': '9Tube-Product-Video-Studio/2.0'
        },
        signal: AbortSignal.timeout(35000)
      });

      if (!res.ok) {
        lastStatus = res.status;
        lastError =
          res.status === 429
            ? 'Rate limit / kuota Pollinations (HTTP 429). Kurangi proses paralel atau coba lagi.'
            : res.status === 403
              ? 'Akses Pollinations ditolak (HTTP 403).'
              : `Pollinations merespons HTTP ${res.status}`;
        continue;
      }

      const contentType = (res.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
      if (!contentType.startsWith('image/')) {
        lastStatus = 422;
        lastError = `Respons bukan gambar (MIME: ${contentType || 'unknown'}).`;
        continue;
      }

      const buffer = Buffer.from(await res.arrayBuffer());
      if (buffer.byteLength < 2048) {
        lastStatus = 422;
        lastError = `Ukuran gambar terlalu kecil (${buffer.byteLength} bytes).`;
        continue;
      }

      return {
        imageBase64: buffer.toString('base64'),
        mimeType: contentType,
        provider: label
      };
    } catch (err) {
      lastStatus = 504;
      lastError = err?.message || 'Koneksi ke Pollinations timeout.';
    }
  }

  throw Object.assign(new Error(lastError), { status: lastStatus });
}

function extractOpenverseQuery(title, category, scene) {
  const t = String(title || '').toLowerCase();
  const baseByCategory = {
    automotive: 'car windshield wiper automotive',
    fashion: 'women dress fashion outfit',
    kitchen: 'frying pan kitchen cookware',
    household: 'home storage shelf organizer',
    electronics: 'wireless earbuds headphones gadget',
    general: 'commercial product studio'
  };

  const keywordMap = [
    [/wiper|windshield/, 'car windshield wiper'],
    [/dress|gamis|baju|kaos|kemeja|jaket|hoodie/, 'fashion clothing dress'],
    [/tas|sepatu|sandal/, 'fashion bag shoes'],
    [/rak|lemari|organizer/, 'home storage shelf'],
    [/headset|earphone|tws|earbud|speaker/, 'wireless earbuds headphones'],
    [/panci|wajan|teflon|penggorengan/, 'frying pan cookware'],
    [/botol|tumbler/, 'water bottle tumbler'],
    [/lampu/, 'modern lamp lighting']
  ];

  let base = baseByCategory[category] || baseByCategory.general;
  for (const [re, q] of keywordMap) {
    if (re.test(t)) {
      base = q;
      break;
    }
  }
  if (scene === 'usage') return `${base} use`;
  if (scene === 'lifestyle') return `${base} lifestyle`;
  return base;
}

async function generateWithOpenverse({ title, category, scene }) {
  const q = extractOpenverseQuery(title, category, scene);
  const searchUrl = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=8&license_type=commercial`;
  const res = await fetch(searchUrl, {
    headers: { 'User-Agent': '9Tube-Product-Video-Studio/2.0' },
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) {
    throw Object.assign(new Error(`Openverse merespons HTTP ${res.status}`), { status: res.status });
  }
  const data = await res.json().catch(() => null);
  const results = Array.isArray(data?.results) ? data.results : [];
  if (!results.length) {
    throw Object.assign(new Error('Openverse tidak menemukan gambar komersial yang cocok.'), { status: 404 });
  }

  const sceneOffset = scene === 'usage' ? 1 : scene === 'lifestyle' ? 2 : 0;
  for (let i = 0; i < Math.min(results.length, 4); i++) {
    const candidate = results[(i + sceneOffset) % results.length];
    if (!candidate?.url) continue;
    try {
      const imgRes = await fetch(candidate.url, {
        headers: { 'User-Agent': '9Tube-Product-Video-Studio/2.0', Accept: 'image/*' },
        signal: AbortSignal.timeout(12000)
      });
      if (!imgRes.ok) continue;
      const ct = (imgRes.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
      if (!ct.startsWith('image/')) continue;
      const buf = Buffer.from(await imgRes.arrayBuffer());
      if (buf.byteLength < 2048) continue;
      return {
        imageBase64: buf.toString('base64'),
        mimeType: ct,
        provider: 'openverse-commercial'
      };
    } catch {
      continue;
    }
  }
  throw Object.assign(new Error('Gagal mengunduh gambar dari Openverse.'), { status: 502 });
}

export async function POST(request) {
  const startedAt = performance.now();

  try {
    const body = await request.json().catch(() => null);
    const title = String(body?.title || '').trim().slice(0, 500);
    const prompt = String(body?.prompt || '').trim().slice(0, 1500);
    const category = String(body?.category || 'general').trim().slice(0, 40);
    const aspectRatio = String(body?.aspectRatio || '9:16').trim();
    const scene = String(body?.scene || 'main').trim().slice(0, 30);
    const seed = Number(body?.seed) || Math.floor(Math.random() * 90000) + 1000;

    if (!title || !prompt) {
      return Response.json(
        { ok: false, code: 'INVALID_INPUT', error: 'Nama produk dan prompt gambar wajib diisi.' },
        { status: 400 }
      );
    }

    const errors = [];

    // 1. Custom webhook if configured
    if (process.env.IMAGE_GEN_WEBHOOK_URL) {
      try {
        const hookResult = await generateWithCustomHook({ title, prompt, category, aspectRatio, scene });
        if (hookResult) {
          metric('image.generate', 1, { provider: hookResult.provider, outcome: 'success', category, scene });
          return Response.json({
            ok: true,
            image_source: 'ai_generated',
            provider: hookResult.provider,
            scene,
            mimeType: hookResult.mimeType,
            imageBase64: hookResult.imageBase64
          });
        }
      } catch (err) {
        errors.push(`Webhook: ${sanitizeErrorMessage(err?.message)}`);
      }
    }

    // 2. Gemini Image if GEMINI_API_KEY is configured
    const apiKey = getServerGeminiKey();
    if (apiKey) {
      try {
        const geminiResult = await generateWithGemini({ prompt, apiKey });
        metric('image.generate', 1, { provider: geminiResult.provider, outcome: 'success', category, scene });
        return Response.json({
          ok: true,
          image_source: 'ai_generated',
          provider: geminiResult.provider,
          scene,
          mimeType: geminiResult.mimeType,
          imageBase64: geminiResult.imageBase64
        });
      } catch (err) {
        errors.push(`Gemini (${err?.status || 502}): ${sanitizeErrorMessage(err?.message)}`);
      }
    }

    // 3. Rp0 Pollinations AI provider (no API key required)
    try {
      const pollResult = await generateWithPollinations({ prompt, seed });
      metric('image.generate', 1, { provider: pollResult.provider, outcome: 'success', category, scene });
      return Response.json({
        ok: true,
        image_source: 'ai_generated',
        provider: pollResult.provider,
        scene,
        mimeType: pollResult.mimeType,
        imageBase64: pollResult.imageBase64
      });
    } catch (err) {
      errors.push(`Pollinations (${err?.status || 502}): ${sanitizeErrorMessage(err?.message)}`);
    }

    // 4. Rp0 Alternative Commercial-Licensed Image Provider (Openverse)
    try {
      const ovResult = await generateWithOpenverse({ title, category, scene });
      metric('image.generate', 1, { provider: ovResult.provider, outcome: 'success', category, scene });
      return Response.json({
        ok: true,
        image_source: 'ai_generated',
        provider: ovResult.provider,
        scene,
        mimeType: ovResult.mimeType,
        imageBase64: ovResult.imageBase64
      });
    } catch (err) {
      errors.push(`Openverse (${err?.status || 502}): ${sanitizeErrorMessage(err?.message)}`);
      const status = [402, 403, 429, 422, 504].includes(err?.status) ? err.status : 502;
      metric('image.generate', 1, { provider: 'all-failed', outcome: 'error', status: String(status), category });
      return Response.json(
        {
          ok: false,
          code: status === 429 ? 'RATE_LIMIT' : status === 403 ? 'FORBIDDEN' : 'IMAGE_GENERATION_FAILED',
          status,
          error: errors.join(' | ')
        },
        { status }
      );
    }
  } catch (error) {
    const cleanMsg = sanitizeErrorMessage(error?.message);
    console.error('[api/generate-image] Failed:', cleanMsg);
    metric('image.generate', 1, { outcome: 'exception' });
    return Response.json(
      { ok: false, code: 'IMAGE_GENERATION_FAILED', error: `Gagal generate gambar AI: ${cleanMsg}` },
      { status: 502 }
    );
  } finally {
    metric('image.generate.duration_ms', Math.round(performance.now() - startedAt), {
      unit: 'milliseconds'
    });
  }
}
