import { metric } from '@vercel/functions';
import { getServerGeminiKey, sanitizeErrorMessage } from '../server/ttsEngine.js';

export const maxDuration = 60;

const GEMINI_IMAGE_MODELS = ['gemini-2.5-flash-image', 'gemini-2.0-flash-exp-image-generation'];
const GEMINI_TEXT_MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash'];
const DEFAULT_NEGATIVE =
  'car crash, car accident, damaged vehicle, wrecked car, broken glass, military personnel, soldier, army, weapon, war, blood, violence, text, watermark, logo, blurry, distorted';

async function analyzeProductWithAI({ title, category, apiKey }) {
  const fallback = {
    mainObject: title,
    category: category || 'general',
    functionContext: 'commercial product showcase',
    usageContext: 'clean everyday product demonstration',
    negativeSubjects: ['car crash', 'damaged vehicle', 'military personnel', 'unrelated objects'],
  };
  if (!apiKey) return fallback;

  const sys =
    'You analyze e-commerce product titles to extract clean visual photography subjects. Return strict JSON. Never invent brand names or specs. Exclude accidents, damaged vehicles, and military personnel.';
  const usr = `Product title: "${title}"\nCSV category: "${category || 'unknown'}"\nExtract: mainObject (English concise noun phrase of the physical item), category (automotive|fashion|kitchen|household|electronics|beauty|general), functionContext, usageContext (safe clean setting), negativeSubjects (array of irrelevant/unsafe subjects to avoid).`;

  for (const model of GEMINI_TEXT_MODELS) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: sys }] },
          contents: [{ parts: [{ text: usr }] }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              properties: {
                mainObject: { type: 'STRING' },
                category: { type: 'STRING' },
                functionContext: { type: 'STRING' },
                usageContext: { type: 'STRING' },
                negativeSubjects: { type: 'ARRAY', items: { type: 'STRING' } },
              },
              required: ['mainObject', 'category', 'functionContext', 'usageContext'],
            },
          },
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) continue;
      const d = await r.json();
      const raw = d?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.mainObject) return { ...fallback, ...parsed };
      }
    } catch {
      continue;
    }
  }
  return fallback;
}

async function verifyImageRelevance({ imageBase64, mimeType, analysis, apiKey }) {
  if (!apiKey || !imageBase64) return { relevant: true, reason: 'skipped_no_key' };

  const prompt = `Inspect this product image for "${analysis.mainObject}" (category: ${analysis.category}).
Return JSON { "relevant": boolean, "reason": string }.
Set "relevant" to FALSE if:
- The main product "${analysis.mainObject}" is missing or replaced by a completely different object
- It shows car crashes, accidents, damaged/wrecked vehicles, military personnel, soldiers, weapons, or gore
- It is mostly garbled text or unrelated scenery.`;

  for (const model of GEMINI_TEXT_MODELS) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                { inlineData: { mimeType: mimeType || 'image/jpeg', data: imageBase64 } },
              ],
            },
          ],
          generationConfig: {
            temperature: 0,
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              properties: { relevant: { type: 'BOOLEAN' }, reason: { type: 'STRING' } },
              required: ['relevant', 'reason'],
            },
          },
        }),
        signal: AbortSignal.timeout(12000),
      });
      if (!r.ok) continue;
      const d = await r.json();
      const raw = d?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (raw) {
        const parsed = JSON.parse(raw);
        return { relevant: Boolean(parsed.relevant), reason: String(parsed.reason || '') };
      }
    } catch {
      continue;
    }
  }
  return { relevant: true, reason: 'vision_unavailable' };
}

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
    signal: AbortSignal.timeout(35000),
  });
  if (!res.ok) throw Object.assign(new Error(`Webhook HTTP ${res.status}`), { status: res.status });
  const data = await res.json().catch(() => null);
  if (data?.imageBase64) {
    return { imageBase64: data.imageBase64, mimeType: data.mimeType || 'image/png', provider: 'custom-hook' };
  }
  throw new Error('Webhook tidak mengembalikan gambar valid.');
}

async function generateWithGemini({ prompt, apiKey }) {
  let lastError = 'Gemini image generation failed.';
  let lastStatus = 502;
  for (const model of GEMINI_IMAGE_MODELS) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text: `${prompt}\n\nSTRICT RULES: Portrait 9:16 vertical composition, photorealistic commercial product photography, clean studio or safe usage background, NO car accidents, NO damaged vehicles, NO military personnel, NO text overlay, NO fake brand logos, NO watermarks.`,
              },
            ],
          },
        ],
        generationConfig: { responseModalities: ['IMAGE', 'TEXT'] },
      }),
      signal: AbortSignal.timeout(35000),
    });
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
      return { imageBase64: imgPart.inlineData.data, mimeType: imgPart.inlineData.mimeType, provider: model };
    }
  }
  throw Object.assign(new Error(lastError), { status: lastStatus });
}

async function generateWithPollinations({ prompt, seed, negative }) {
  const attempts = [
    { model: 'flux', label: 'pollinations-flux' },
    { model: '', label: 'pollinations-default' },
  ];
  let lastError = 'Pollinations tidak merespons.';
  let lastStatus = 502;
  for (let i = 0; i < attempts.length; i++) {
    const { model, label } = attempts[i];
    const effectiveSeed = (Number(seed) || 101) + i * 37;
    const encodedPrompt = encodeURIComponent(prompt.slice(0, 750));
    const encodedNeg = encodeURIComponent((negative || DEFAULT_NEGATIVE).slice(0, 300));
    const modelParam = model ? `&model=${encodeURIComponent(model)}` : '';
    const url = `https://image.pollinations.ai/prompt/${encodedPrompt}?width=720&height=1280&nologo=true&seed=${effectiveSeed}&negative=${encodedNeg}${modelParam}`;
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'image/jpeg,image/png,image/webp,image/*,*/*;q=0.8', 'User-Agent': '9Tube-Product-Video-Studio/2.0' },
        signal: AbortSignal.timeout(32000),
      });
      if (!res.ok) {
        lastStatus = res.status;
        lastError = `Pollinations HTTP ${res.status}`;
        continue;
      }
      const ct = (res.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
      if (!ct.startsWith('image/')) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.byteLength < 2048) continue;
      return { imageBase64: buf.toString('base64'), mimeType: ct, provider: label };
    } catch (err) {
      lastStatus = 504;
      lastError = err?.message || 'Pollinations timeout';
    }
  }
  throw Object.assign(new Error(lastError), { status: lastStatus });
}

function buildScenePrompt(analysis, scene) {
  const obj = analysis.mainObject;
  const neg = `Avoid: ${(analysis.negativeSubjects || []).join(', ')}, accidents, damaged cars, military personnel, text, watermarks.`;
  const base = 'Photorealistic commercial product photography, crisp studio lighting, 9:16 vertical composition, sharp focus.';
  if (scene === 'closeup') {
    return `Close-up commercial product photograph of ${obj}, centered hero framing, clean neutral studio backdrop, realistic material texture. ${base} ${neg}`;
  }
  if (scene === 'detail') {
    return `Macro detail product photograph highlighting the craftsmanship, texture, and structural parts of ${obj}, studio rim lighting, clean background. ${base} ${neg}`;
  }
  if (scene === 'usage') {
    return `Clean practical demonstration photograph showing ${obj} in ${analysis.usageContext || 'normal everyday use'}, safe tidy environment. ${base} ${neg}`;
  }
  return `Attractive commercial promotional hero photograph of ${obj}, e-commerce catalog style, balanced composition, clean modern backdrop. ${base} ${neg}`;
}

export async function POST(request) {
  const startedAt = performance.now();
  try {
    const body = await request.json().catch(() => null);
    const title = String(body?.title || '').trim().slice(0, 500);
    const category = String(body?.category || 'general').trim().slice(0, 40);
    const aspectRatio = String(body?.aspectRatio || '9:16').trim();
    const scene = String(body?.scene || 'closeup').trim().slice(0, 30);
    const seed = Number(body?.seed) || Math.floor(Math.random() * 90000) + 1000;
    const analyzeOnly = Boolean(body?.analyzeOnly);

    if (!title) {
      return Response.json({ ok: false, code: 'INVALID_INPUT', error: 'Nama produk wajib diisi.' }, { status: 400 });
    }

    const apiKey = getServerGeminiKey();
    const analysis = await analyzeProductWithAI({ title, category, apiKey });
    const prompt = String(body?.prompt || '').trim() || buildScenePrompt(analysis, scene);

    if (analyzeOnly) {
      return Response.json({ ok: true, analysis, prompt });
    }

    const errors = [];
    const candidates = [];

    if (process.env.IMAGE_GEN_WEBHOOK_URL) {
      try {
        const hookRes = await generateWithCustomHook({ title, prompt, category: analysis.category, aspectRatio, scene });
        if (hookRes) candidates.push(hookRes);
      } catch (err) { errors.push(`Webhook: ${sanitizeErrorMessage(err?.message)}`); }
    }

    if (apiKey && !candidates.length) {
      try {
        candidates.push(await generateWithGemini({ prompt, apiKey }));
      } catch (err) { errors.push(`Gemini: ${sanitizeErrorMessage(err?.message)}`); }
    }

    if (!candidates.length) {
      try {
        candidates.push(await generateWithPollinations({ prompt, seed, negative: DEFAULT_NEGATIVE }));
      } catch (err) { errors.push(`Pollinations: ${sanitizeErrorMessage(err?.message)}`); }
    }

    for (const cand of candidates) {
      const check = await verifyImageRelevance({
        imageBase64: cand.imageBase64,
        mimeType: cand.mimeType,
        analysis,
        apiKey,
      });
      if (!check.relevant) {
        errors.push(`Ditolak QC relevansi (${cand.provider}): ${check.reason}`);
        continue;
      }
      metric('image.generate', 1, { provider: cand.provider, outcome: 'success', category: analysis.category, scene });
      return Response.json({
        ok: true,
        image_source: 'ai_generated',
        provider: cand.provider,
        scene,
        analysis,
        relevanceCheck: check,
        mimeType: cand.mimeType,
        imageBase64: cand.imageBase64,
      });
    }

    return Response.json(
      { ok: false, code: 'IMAGE_RELEVANCE_OR_GEN_FAILED', error: errors.join(' | ') || 'Gagal menghasilkan gambar relevan.' },
      { status: 422 }
    );
  } catch (err) {
    return Response.json({ ok: false, error: sanitizeErrorMessage(err?.message) }, { status: 500 });
  } finally {
    metric('image.generate.duration_ms', Math.round(performance.now() - startedAt), { unit: 'milliseconds' });
  }
}
