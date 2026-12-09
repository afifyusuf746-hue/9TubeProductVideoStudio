/**
 * AI Product Image Prompt Builder (3-Scene), Placeholder Hook Interface,
 * and Multi-Scene Generator Client for 9Tube Shopee Batch Studio.
 */

const AUTOMOTIVE_PATTERN = /\b(wiper|mobil|motor|helm|oli|ban|velg|spion|knalpot|kampas|aki|dashcam|otomotif|car|windshield|sedan|suv|pickup|parfum mobil|dongkrak|cover mobil|cover motor)\b/i;
const FASHION_PATTERN = /\b(baju|kaos|kemeja|celana|jaket|hoodie|sweater|tas|sepatu|sandal|dress|gamis|hijab|kerudung|rok|kacamata|jam tangan|dompet|topi|fashion|outfit|blouse|cardigan|kardigan|jeans|tunik|wanita)\b/i;
const KITCHEN_PATTERN = /\b(dapur|panci|wajan|teflon|pisau|blender|chopper|mixer|kompor|spatula|talenan|botol|tumbler|gelas|piring|sendok|rice cooker|air fryer|oven|kulkas)\b/i;
const HOUSEHOLD_PATTERN = /\b(rak|sapu|pel|ember|lemari|kasur|bantal|sprei|gorden|karpet|lampu|tempat sampah|jemuran|setrika|vacuum|pengharum ruangan|rumah tangga)\b/i;
const ELECTRONICS_PATTERN = /\b(headset|earphone|tws|speaker|mic|audio|bluetooth|casing|case|charger|powerbank|holder|stand|hp|phone|usb|kabel|tempered|laptop|keyboard|mouse|smartwatch|kamera|elektronik)\b/i;

export function cleanProductName(title) {
  return String(title || '')
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, ' ')
    .replace(/\[[^\]]*\]|\([^)]*\)/g, (m) => (m.length > 28 ? ' ' : m))
    .replace(/[|•★☆✓✔🔥⚡✨💥]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function detectProductCategory(title, csvCategory = '') {
  const combined = `${cleanProductName(title)} ${String(csvCategory || '')}`;
  if (AUTOMOTIVE_PATTERN.test(combined)) return 'automotive';
  if (FASHION_PATTERN.test(combined)) return 'fashion';
  if (HOUSEHOLD_PATTERN.test(combined)) return 'household';
  if (KITCHEN_PATTERN.test(combined)) return 'kitchen';
  if (ELECTRONICS_PATTERN.test(combined)) return 'electronics';
  return 'general';
}

function categoryBackground(category) {
  switch (category) {
    case 'automotive':
      return 'clean modern garage or bright neutral studio backdrop';
    case 'fashion':
      return 'minimalist bright fashion studio or soft aesthetic interior backdrop';
    case 'kitchen':
      return 'clean modern bright kitchen counter backdrop';
    case 'household':
      return 'neat bright modern living room or home interior backdrop';
    case 'electronics':
      return 'sleek modern desk or clean tech studio backdrop';
    default:
      return 'clean neutral commercial studio backdrop';
  }
}

export function buildAiImagePrompt(title, options = {}) {
  const scene = options.scene || 'main';
  const cleanName = cleanProductName(title) || 'Shopee Product';
  const category = detectProductCategory(cleanName, options.category);
  const bg = categoryBackground(category);
  const descHint = options.description
    ? ` Key context: ${cleanProductName(options.description).slice(0, 120)}.`
    : '';
  const safety =
    'Photorealistic commercial product photography, high resolution, professional studio lighting, vertical 9:16 portrait framing, no text, no watermark, no fake brand logos.';

  if (scene === 'usage') {
    if (category === 'automotive') {
      return `Photorealistic demonstration photo showing ${cleanName} being installed or used on a clean car, practical automotive usage scene, ${bg}.${descHint} ${safety}`;
    }
    if (category === 'fashion') {
      return `Photorealistic fashion lookbook photo showing a model wearing or carrying ${cleanName} naturally, full vertical 9:16 framing, flattering lighting, ${bg}.${descHint} ${safety}`;
    }
    if (category === 'kitchen') {
      return `Photorealistic cooking or kitchen preparation scene showing ${cleanName} in practical use on a clean countertop, ${bg}.${descHint} ${safety}`;
    }
    if (category === 'household') {
      return `Photorealistic home organization scene showing ${cleanName} being used to keep a modern home neat and tidy, ${bg}.${descHint} ${safety}`;
    }
    if (category === 'electronics') {
      return `Photorealistic tech lifestyle photo showing ${cleanName} in active use on a neat modern workspace, ${bg}.${descHint} ${safety}`;
    }
    return `Photorealistic practical demonstration photo showing ${cleanName} in real everyday use, clear subject focus, ${bg}.${descHint} ${safety}`;
  }

  if (scene === 'lifestyle') {
    return `Photorealistic everyday lifestyle photograph featuring ${cleanName} in a realistic Southeast Asian modern home or daily environment, natural daylight, appealing composition, ${bg}.${descHint} ${safety}`;
  }

  // Main product shot
  const lower = cleanName.toLowerCase();
  if (lower.includes('wiper') && lower.includes('mobil') && (lower.includes('quad') || lower.includes('4 lapis'))) {
    return `Create a realistic promotional product image for a universal car windshield wiper set with four-layer rubber blades, left and right set, including bonus items. Show the wiper products clearly, automotive e-commerce style, ${bg}, practical and trustworthy.${descHint} ${safety}`;
  }
  if (category === 'automotive') {
    return `Create a realistic promotional image for an automotive product: ${cleanName}. Show the item clearly, ${bg}, practical demonstration style, attractive e-commerce advertising image.${descHint} ${safety}`;
  }
  if (category === 'fashion') {
    return `Create a stylish promotional image for ${cleanName}, suitable for e-commerce short video, clean fashion catalog style, appealing composition, ${bg}.${descHint} ${safety}`;
  }
  return `Create a clean, realistic product promotional image for ${cleanName}. Show the product clearly as the main subject, commercial e-commerce style, sharp focus, neat lighting, appealing composition, ${bg}.${descHint} ${safety}`;
}

export function buildThreeScenePrompts(row) {
  const opts = { category: row?.category || '', description: row?.description || '' };
  return [
    {
      scene: 'main',
      label: 'Adegan 1 · Gambar Utama Produk',
      prompt: buildAiImagePrompt(row?.title, { ...opts, scene: 'main' })
    },
    {
      scene: 'usage',
      label: 'Adegan 2 · Ilustrasi Penggunaan',
      prompt: buildAiImagePrompt(row?.title, { ...opts, scene: 'usage' })
    },
    {
      scene: 'lifestyle',
      label: 'Adegan 3 · Konteks Sehari-hari',
      prompt: buildAiImagePrompt(row?.title, { ...opts, scene: 'lifestyle' })
    }
  ];
}

let customHook = null;

export function registerAiImageHook(fn) {
  customHook = typeof fn === 'function' ? fn : null;
  if (typeof globalThis !== 'undefined') {
    globalThis.__9TUBE_AI_IMAGE_HOOK__ = customHook;
  }
}

export function getAiImageHook() {
  if (typeof customHook === 'function') return customHook;
  if (typeof globalThis !== 'undefined' && typeof globalThis.__9TUBE_AI_IMAGE_HOOK__ === 'function') {
    return globalThis.__9TUBE_AI_IMAGE_HOOK__;
  }
  return null;
}

async function base64ToBlob(base64, mimeType = 'image/png') {
  const dataUrl = `data:${mimeType};base64,${base64}`;
  const res = await fetch(dataUrl);
  return await res.blob();
}

async function normalizeHookResult(result, prompt, category, scene) {
  if (!result) return null;
  if (result.blob instanceof Blob && result.blob.size > 0) {
    return {
      ok: true,
      blob: result.blob,
      prompt,
      category,
      scene,
      provider: result.provider || 'placeholder-hook',
      image_source: 'ai_generated'
    };
  }
  if (typeof result.imageDataUrl === 'string' && result.imageDataUrl.startsWith('data:image/')) {
    const res = await fetch(result.imageDataUrl);
    const blob = await res.blob();
    if (blob.size > 0) {
      return {
        ok: true,
        blob,
        prompt,
        category,
        scene,
        provider: result.provider || 'placeholder-hook',
        image_source: 'ai_generated'
      };
    }
  }
  if (typeof result.imageBase64 === 'string' && result.imageBase64.length > 0) {
    const blob = await base64ToBlob(result.imageBase64, result.mimeType || 'image/png');
    if (blob.size > 0) {
      return {
        ok: true,
        blob,
        prompt,
        category,
        scene,
        provider: result.provider || 'placeholder-hook',
        image_source: 'ai_generated'
      };
    }
  }
  return null;
}

export async function generateSingleAiScene(row, sceneInfo, seedBase, options = {}) {
  const title = String(row?.title || '').trim();
  const cleanTitle = cleanProductName(title);
  const category = detectProductCategory(title, row?.category);
  const { scene, label, prompt } = sceneInfo;

  const hook = getAiImageHook();
  if (hook) {
    try {
      const hookRaw = await hook({
        title,
        cleanTitle,
        category,
        scene,
        prompt,
        aspectRatio: '9:16',
        row
      });
      const normalized = await normalizeHookResult(hookRaw, prompt, category, scene);
      if (normalized) return { ...normalized, label };
    } catch (err) {
      console.warn('[shopee-ai-image] Hook error:', err?.message);
    }
  }

  if (typeof fetch === 'function' && !options.skipRemoteApi) {
    try {
      const response = await fetch('/api/generate-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: cleanTitle || title,
          prompt,
          category,
          scene,
          seed: seedBase,
          aspectRatio: '9:16'
        }),
        signal: AbortSignal.timeout(48000)
      });

      const data = await response.json().catch(() => ({}));
      if (response.ok && data?.ok && data?.imageBase64) {
        const mimeType = data.mimeType || 'image/jpeg';
        if (!mimeType.startsWith('image/')) {
          return {
            ok: false,
            scene,
            label,
            prompt,
            category,
            status: 422,
            error: `MIME type tidak valid: ${mimeType}`
          };
        }
        const blob = await base64ToBlob(data.imageBase64, mimeType);
        if (blob.size > 1024) {
          return {
            ok: true,
            blob,
            scene,
            label,
            prompt,
            category,
            provider: data.provider || 'api-generate-image',
            image_source: 'ai_generated'
          };
        }
      }

      return {
        ok: false,
        scene,
        label,
        prompt,
        category,
        status: response.status,
        error: data?.error || `HTTP ${response.status}`
      };
    } catch (err) {
      return {
        ok: false,
        scene,
        label,
        prompt,
        category,
        status: 0,
        error: err?.message || 'Koneksi ke server generate gambar gagal.'
      };
    }
  }

  return {
    ok: false,
    scene,
    label,
    prompt,
    category,
    status: 503,
    error: 'Generator gambar AI belum tersedia.'
  };
}

/**
 * Generates 3 distinct AI scenes for a product (main, usage, lifestyle).
 * Reuses any already-cached scene blobs passed in `existingScenes` to avoid wasting quota.
 */
export async function generateAiProductScenes(row, existingScenes = {}, options = {}) {
  const specs = buildThreeScenePrompts(row);
  const category = detectProductCategory(row?.title, row?.category);
  const baseSeed = Math.abs(
    String(row?.id || row?.title || '')
      .split('')
      .reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) | 0, 1007)
  ) % 80000 + 1000;

  const results = {};
  const errors = [];

  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    const cached = existingScenes?.[spec.scene];
    if (cached instanceof Blob && cached.size > 1024 && !options.forceRegenerate) {
      results[spec.scene] = {
        ok: true,
        blob: cached,
        scene: spec.scene,
        label: spec.label,
        prompt: spec.prompt,
        category,
        provider: 'cached',
        image_source: 'ai_generated'
      };
      continue;
    }

    const res = await generateSingleAiScene(row, spec, baseSeed + i * 137, options);
    if (res.ok && res.blob) {
      results[spec.scene] = res;
    } else {
      errors.push(`${spec.scene}: ${res.error}`);
    }
  }

  const generatedList = specs.map((s) => results[s.scene]).filter(Boolean);
  return {
    ok: generatedList.length === 3,
    partialCount: generatedList.length,
    category,
    scenes: results,
    prompts: specs,
    errors,
    image_source: generatedList.length > 0 ? 'ai_generated' : 'failed'
  };
}

export async function generateAiProductImage(row, options = {}) {
  const specs = buildThreeScenePrompts(row);
  return generateSingleAiScene(row, specs[0], 1011, options);
}
