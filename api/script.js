import { metric } from '@vercel/functions';
import { getServerGeminiKey, sanitizeErrorMessage } from '../server/ttsEngine.js';

export const maxDuration = 60;

const SUPPORTED_MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash'];

async function callGeminiModel({ model, apiKey, payload }) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  return fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(35000)
  });
}

async function handleBatchScript(body) {
  const title = String(body?.title || '').trim();
  const price = String(body?.price || '').trim();
  const link = String(body?.link || '').trim();
  if (body?.narrationLang && !['en-US','pt-BR'].includes(body.narrationLang)) {
    return Response.json({ ok:false, code:'UNSUPPORTED_LANGUAGE', error:'Bahasa batch belum didukung. Pilih Inggris USA atau Portugis Brasil.' }, { status:400 });
  }
  const narrationLang = body?.narrationLang === 'pt-BR' ? 'pt-BR' : 'en-US';
  const isPt = narrationLang === 'pt-BR';

  if (!title) {
    return Response.json({ ok: false, code: 'INVALID_INPUT', error: 'Nama produk wajib diisi.' }, { status: 400 });
  }

  const fallbackScript = isPt
    ? `Confira este produto em destaque: ${title}.${price ? ` Preço listado na planilha: ${price}.` : ''} Veja mais detalhes e disponibilidade no link da descrição.`
    : `Take a look at this featured product: ${title}.${price ? ` Listed spreadsheet price: ${price}.` : ''} Check the link in the description for current pricing and availability.`;

  const fallbackTitle = title.slice(0, 90);
  const fallbackDesc = [
    title,
    price ? (isPt ? `Preço listado na planilha: ${price}` : `Price listed in the spreadsheet: ${price}`) : '',
    link
      ? isPt
        ? `Posso ganhar uma comissão se você comprar através deste link de afiliado, sem custo adicional para você.\nVer produto: ${link}`
        : `I may earn a commission if you buy through this affiliate link, at no extra cost to you.\nView the product: ${link}`
      : '',
    isPt ? 'Os preços e a disponibilidade estão sujeitos a alterações.' : 'Pricing and availability are subject to change.'
  ]
    .filter(Boolean)
    .join('\n\n');

  const apiKey = getServerGeminiKey();
  if (!apiKey) {
    return Response.json({
      ok: true,
      fallback: true,
      narrationLang,
      script: fallbackScript,
      seoTitle: fallbackTitle,
      seoDescription: fallbackDesc,
      seoTags: isPt ? 'produto, oferta, destaque, brasil' : 'product spotlight, finds, deals'
    });
  }

  const langLabel = isPt ? 'Brazilian Portuguese (pt-BR)' : 'American English (en-US)';
  const sys = `You are a strict-compliance ${langLabel} short-form product video scriptwriter.
RULES:
1. Write ONLY in natural ${langLabel}.
2. Use ONLY facts explicitly present in the supplied product title and listed price. NEVER invent specs, reviews, ratings, warranties, or claims.
3. Keep the spoken script concise (25 to 45 words) suitable for a 15-25 second vertical spotlight video.
4. For seoDescription, include the product title, listed price (if provided), affiliate disclosure, and price-change disclaimer in ${langLabel}.`;

  const usr = `Product Title: ${title}\nListed Price: ${price || 'Check listing'}\nProduct Link: ${link || 'In description'}`;
  const payload = {
    contents: [{ parts: [{ text: usr }] }],
    systemInstruction: { parts: [{ text: sys }] },
    generationConfig: {
      temperature: 0.25,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          script: { type: 'STRING' },
          seoTitle: { type: 'STRING' },
          seoDescription: { type: 'STRING' },
          seoTags: { type: 'STRING' }
        },
        required: ['script', 'seoTitle', 'seoDescription', 'seoTags']
      }
    }
  };

  try {
    let r = await callGeminiModel({ model: SUPPORTED_MODELS[0], apiKey, payload });
    if (r.status === 404) r = await callGeminiModel({ model: SUPPORTED_MODELS[1], apiKey, payload });
    if (!r.ok) {
      return Response.json({
        ok: true,
        fallback: true,
        narrationLang,
        script: fallbackScript,
        seoTitle: fallbackTitle,
        seoDescription: fallbackDesc,
        seoTags: ''
      });
    }
    const data = await r.json();
    const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed?.script) {
      return Response.json({
        ok: true,
        fallback: true,
        narrationLang,
        script: fallbackScript,
        seoTitle: fallbackTitle,
        seoDescription: fallbackDesc,
        seoTags: ''
      });
    }
    return Response.json({
      ok: true,
      narrationLang,
      script: String(parsed.script).trim(),
      seoTitle: String(parsed.seoTitle || fallbackTitle).trim().slice(0, 95),
      seoDescription: String(parsed.seoDescription || fallbackDesc).trim(),
      seoTags: String(parsed.seoTags || '').trim()
    });
  } catch {
    return Response.json({
      ok: true,
      fallback: true,
      narrationLang,
      script: fallbackScript,
      seoTitle: fallbackTitle,
      seoDescription: fallbackDesc,
      seoTags: ''
    });
  }
}

export async function POST(request) {
  const startedAt = performance.now();

  try {
    const body = await request.json().catch(() => null);
    if (body?.mode === 'batch') {
      return await handleBatchScript(body);
    }
    const productName = String(body?.productName || '').trim();
    const specifications = String(body?.specifications || '').trim();
    const price = String(body?.price || '').trim();
    const currency = String(body?.currency || 'USD').trim();
    const affiliateLink = String(body?.affiliateLink || '').trim();
    const promotion = String(body?.promotion || '').trim();
    const duration = Math.min(Math.max(Number(body?.duration) || 105, 30), 180);

    if (!productName || !specifications) {
      return Response.json(
        {
          ok: false,
          code: 'INVALID_INPUT',
          error: 'Nama produk dan detail/spesifikasi yang diketahui wajib diisi terlebih dahulu.'
        },
        { status: 400 }
      );
    }

    const apiKey = getServerGeminiKey();
    if (!apiKey) {
      metric('script.generate', 1, { outcome: 'not_configured' });
      return Response.json(
        {
          ok: false,
          code: 'GEMINI_NOT_CONFIGURED',
          error:
            'Pembuatan naskah AI sedang tidak tersedia karena environment variable GEMINI_API_KEY belum diatur di server Vercel. Anda tetap dapat menulis atau mengedit naskah bahasa Inggris secara manual, menyusun draf faktual dasar, membuat narasi suara AI, dan merender video MP4.'
        },
        { status: 503 }
      );
    }

    const targetWordCount = Math.round(duration * 2.15);

    const systemPrompt = `You are a strict-compliance English product spotlight scriptwriter.
CRITICAL RULES:
1. Write ALL output in natural, polished, engaging spoken English for a ${duration}-second 16:9 product spotlight video (target roughly ${targetWordCount} words across intro, body, cta, and outro combined so narration naturally lasts around ${duration} seconds).
2. STRICTLY USE ONLY the exact product facts supplied by the user.
3. NEVER invent, guess, or imply extra specifications (do NOT mention processors, chipsets, RAM, storage capacity, battery size, refresh rate, speaker quality, ergonomics, gaming FPS, benchmarks, customer reviews, awards, or warranties unless explicitly written in the user's input).
4. Do NOT claim personal hands-on testing or ownership. Present the video as a clean, factual product spotlight overview.
5. Mention clearly that pricing and availability are subject to change, and note that the product link in the description may be an affiliate link.`;

    const userPrompt = `Create a structured English promotional spotlight script and YouTube copy-paste metadata using ONLY these supplied details:
- Product Name: ${productName}
- Supplied Product Details: ${specifications}
- Listed Price: ${price ? `${currency} ${price}` : 'Check listing for current price'}
- Optional Promotion: ${promotion || 'None provided'}
- Product / Affiliate Link: ${affiliateLink || 'None provided'}
- Target Video Duration: ${duration} seconds (~${targetWordCount} words total)`;

    const payload = {
      contents: [{ parts: [{ text: userPrompt }] }],
      systemInstruction: { parts: [{ text: systemPrompt }] },
      generationConfig: {
        temperature: 0.35,
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            intro: {
              type: 'STRING',
              description: 'Engaging English opening hook introducing the exact product name (~30-40 words).'
            },
            body: {
              type: 'STRING',
              description:
                'Well-paced factual English spotlight paragraphs covering ONLY the supplied product details, form factor named in title, listed price, and optional promotion (~110-150 words, separated by sentences).'
            },
            cta: {
              type: 'STRING',
              description:
                'Clear English call-to-action directing viewers to the product link for current pricing and availability, noting prices may change and links may be affiliate links (~35-45 words).'
            },
            outro: {
              type: 'STRING',
              description: 'Warm, concise English closing (~20-25 words).'
            },
            youtubeTitle: {
              type: 'STRING',
              description: 'Clean English YouTube video title under 90 characters using only verified facts.'
            },
            youtubeDescription: {
              type: 'STRING',
              description:
                'English YouTube description with verified specs, price-change disclaimer, product link, and affiliate disclosure.'
            },
            youtubeTags: {
              type: 'STRING',
              description: 'Comma-separated factual English tags.'
            },
            thumbnailText: {
              type: 'STRING',
              description: 'Short 2-5 word factual English spotlight headline.'
            }
          },
          required: [
            'intro',
            'body',
            'cta',
            'outro',
            'youtubeTitle',
            'youtubeDescription',
            'youtubeTags',
            'thumbnailText'
          ]
        }
      }
    };

    let response = await callGeminiModel({
      model: SUPPORTED_MODELS[0],
      apiKey,
      payload
    });

    if (response.status === 404) {
      response = await callGeminiModel({
        model: SUPPORTED_MODELS[1],
        apiKey,
        payload
      });
    }

    if (!response.ok) {
      const errJson = await response.json().catch(() => ({}));
      const upstreamStatus = response.status;
      const upstreamReason = errJson?.error?.status || '';
      const cleanDetail = sanitizeErrorMessage(errJson?.error?.message || response.statusText);

      console.error(
        `[api/script] Gemini API returned HTTP ${upstreamStatus} (${upstreamReason}): ${cleanDetail}`
      );
      metric('script.generate', 1, { outcome: 'upstream_error', status: String(upstreamStatus) });

      if (upstreamStatus === 403 || upstreamReason === 'PERMISSION_DENIED') {
        return Response.json(
          {
            ok: false,
            code: 'GEMINI_PERMISSION_DENIED',
            error:
              'Pembuatan naskah AI sedang tidak tersedia (403 PERMISSION_DENIED pada layanan Gemini). Pastikan GEMINI_API_KEY di Vercel aktif, Generative Language API diizinkan pada proyek kunci tersebut, dan kunci tidak dibatasi HTTP referrer browser. Anda tetap dapat mengedit naskah secara manual, membuat audio TTS, dan merender video MP4.'
          },
          { status: 403 }
        );
      }

      if (upstreamStatus === 429) {
        return Response.json(
          {
            ok: false,
            code: 'GEMINI_RATE_LIMITED',
            error:
              'Kuota atau batas permintaan Gemini API sedang penuh (429). Pembuatan naskah AI sementara tidak tersedia — silakan tulis atau edit naskah secara manual dan lanjutkan pembuatan suara serta render video.'
          },
          { status: 429 }
        );
      }

      return Response.json(
        {
          ok: false,
          code: 'GEMINI_UPSTREAM_ERROR',
          error: `Pembuatan naskah AI sedang tidak tersedia (HTTP ${upstreamStatus}: ${cleanDetail}). Anda tetap dapat mengedit naskah secara manual dan merender video.`
        },
        { status: 502 }
      );
    }

    const result = await response.json();
    const rawText = result?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      metric('script.generate', 1, { outcome: 'empty_response' });
      return Response.json(
        {
          ok: false,
          code: 'GEMINI_EMPTY_RESPONSE',
          error: 'Gemini tidak mengembalikan teks naskah yang valid. Silakan edit naskah secara manual.'
        },
        { status: 502 }
      );
    }

    const parsed = JSON.parse(rawText);
    metric('script.generate', 1, { outcome: 'success' });

    return Response.json({
      ok: true,
      script: {
        intro: String(parsed.intro || '').trim(),
        body: String(parsed.body || '').trim(),
        cta: String(parsed.cta || '').trim(),
        outro: String(parsed.outro || '').trim()
      },
      metadata: {
        title: String(parsed.youtubeTitle || '').trim(),
        description: String(parsed.youtubeDescription || '').trim(),
        tags: String(parsed.youtubeTags || '').trim(),
        thumbnailText: String(parsed.thumbnailText || '').trim()
      }
    });
  } catch (error) {
    const cleanMsg = sanitizeErrorMessage(error?.message);
    console.error('[api/script] Unexpected failure:', cleanMsg);
    metric('script.generate', 1, { outcome: 'exception' });
    return Response.json(
      {
        ok: false,
        code: 'SCRIPT_SERVICE_ERROR',
        error: `Pembuatan naskah AI sedang tidak tersedia (${cleanMsg}). Silakan gunakan editor naskah manual.`
      },
      { status: 500 }
    );
  } finally {
    metric('script.generate.duration_ms', Math.round(performance.now() - startedAt), {
      unit: 'milliseconds'
    });
  }
}
