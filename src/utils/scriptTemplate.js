export const AFFILIATE_AND_PRICE_NOTICE_ID =
  'Pemberitahuan: Harga dan ketersediaan produk dapat berubah sewaktu-waktu. Tautan produk yang ditampilkan dapat berupa affiliate link.';

export const AFFILIATE_AND_PRICE_NOTICE_EN =
  'Please note: Pricing and availability are subject to change. Product links may be affiliate links, and a commission may be earned at no extra cost to you.';

export const INITIAL_DEMO_PROJECT = {
  id: 'demo-ayn-thor-001',
  status: 'Draft',
  createdAt: '2026-11-26T00:00:00.000Z',
  updatedAt: '2026-11-26T00:00:00.000Z',
  productName: 'AYN Thor Android Handheld Dual Screen Clamshell',
  specifications: '6-inch AMOLED screen, 1080p',
  price: '359.48',
  currency: 'USD',
  affiliateLink: 'https://s.click.aliexpress.com/e/_c30DjTNX',
  promotion: '',
  duration: 105,
  aspectRatio: '16:9',
  resolution: '1080p',
  voiceName: 'en-US-AriaNeural',
  speechRate: 0.95,
  bgMusicEnabled: true,
  bgMusicVolume: 0.08,
  media: [],
  script: {
    intro:
      "Welcome to today's product spotlight. If you are exploring portable handheld hardware with a foldable dual-display form factor, meet the AYN Thor Android Handheld Dual Screen Clamshell. Let's walk through the verified listing details supplied for this device.",
    body:
      'As highlighted directly in its official product name, the AYN Thor features an Android handheld dual-screen clamshell layout, combining a portable handheld build with a hinged dual-screen clamshell design. Looking at the supplied display specifications, this handheld is equipped with a 6-inch AMOLED screen paired with full 1080p resolution. Together, the 6-inch screen size, AMOLED display panel, and crisp 1080p resolution form the core visual specifications highlighted for the AYN Thor Android Handheld Dual Screen Clamshell. Based on the current product listing, it is priced at USD 359.48.',
    cta:
      'Please keep in mind that product pricing and availability can change at any time after this video is published. To view the latest listing details, current stock, and updated pricing, check the product link in the description below. Please note that the link may be an affiliate link, which means a small commission may be earned at no additional cost to you.',
    outro:
      'Thank you for watching this factual spotlight overview of the AYN Thor Android Handheld Dual Screen Clamshell. Check the description for the direct product link, and see you in the next product spotlight.'
  },
  metadata: {
    title: 'AYN Thor Android Handheld Dual Screen Clamshell | 6-Inch AMOLED 1080p Spotlight',
    description:
      'Product Spotlight: AYN Thor Android Handheld Dual Screen Clamshell\n\nSupplied Details:\n- 6-inch AMOLED screen\n- 1080p resolution\n- Listed Price: USD 359.48\n\nProduct Link: https://s.click.aliexpress.com/e/_c30DjTNX\n\nNotice: Price and availability are subject to change at any time. This description may contain affiliate links, meaning I may earn a commission at no extra cost to you.',
    tags: 'AYN Thor, Android Handheld, Dual Screen Clamshell, 6-inch AMOLED, 1080p Handheld, Product Spotlight',
    thumbnailText: 'AYN THOR • 6" AMOLED 1080P',
    disclosure: AFFILIATE_AND_PRICE_NOTICE_EN
  },
  subtitleCues: [],
  audioUrl: null,
  audioBlob: null,
  audioMimeType: 'audio/mpeg',
  audioExtension: 'mp3',
  audioDuration: 0,
  audioScriptHash: '',
  videoUrl: null,
  videoBlob: null,
  videoMimeType: 'video/mp4',
  videoExtension: 'mp4',
  videoResolutionLabel: '',
  errorLog: null
};

export function buildFullScriptText(script) {
  if (!script) return '';
  return [script.intro, script.body, script.cta, script.outro]
    .map((part) => String(part || '').trim())
    .filter(Boolean)
    .join(' ');
}

export function computeScriptSignature(project) {
  return JSON.stringify({
    text: buildFullScriptText(project?.script),
    voiceName: project?.voiceName || 'en-US-AriaNeural',
    speechRate: Number(project?.speechRate) || 1.0
  });
}

export function buildFactualScriptTemplate(project) {
  const name = String(project.productName || '').trim() || 'Featured Product';
  const specsRaw = String(project.specifications || '').trim();
  const specItems = specsRaw
    .split(/[;\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const priceText = project.price
    ? `${project.currency || 'USD'} ${String(project.price).trim()}`
    : null;
  const promoText = String(project.promotion || '').trim();
  const linkText = String(project.affiliateLink || '').trim();

  const intro = `Welcome to today's product spotlight. In this video, we are taking a clear, factual look at the ${name}, focusing strictly on its supplied product specifications and current listing information.`;

  const specSentence =
    specItems.length > 0
      ? `According to the supplied product details, the ${name} features ${specItems.join(', ')}. Each of these verified details defines the core product configuration highlighted in the current listing.`
      : `This spotlight highlights the official listing overview for the ${name}.`;

  const priceSentence = priceText
    ? `Looking at the current listing information, the ${name} is listed at ${priceText}.${
        promoText ? ` There is also an optional promotion noted: ${promoText}.` : ''
      }`
    : promoText
    ? `The current listing also notes the following promotion: ${promoText}.`
    : '';

  const body = [
    `Let's review the key details supplied for the ${name}.`,
    specSentence,
    priceSentence
  ]
    .filter(Boolean)
    .join(' ');

  const cta = `Please remember that pricing, stock, and availability are subject to change at any time. For the latest official listing details and current price, please visit the product link provided in the description.${
    linkText ? '' : ''
  } Please note that product links may be affiliate links, and a commission may be earned at no extra cost to you.`;

  const outro = `Thank you for watching this spotlight overview of the ${name}. Check the video description for full link information, and see you in our next product spotlight.`;

  const descLines = [
    `Product Spotlight: ${name}`,
    '',
    ...(specItems.length > 0 ? ['Supplied Product Details:', ...specItems.map((s) => `- ${s}`), ''] : []),
    ...(priceText ? [`Listed Price: ${priceText}`, ''] : []),
    ...(linkText ? [`Product Link: ${linkText}`, ''] : []),
    `Notice: ${AFFILIATE_AND_PRICE_NOTICE_EN}`
  ];

  return {
    script: {
      intro,
      body,
      cta,
      outro
    },
    metadata: {
      title: `${name} | Product Spotlight Overview`.slice(0, 95),
      description: descLines.join('\n'),
      tags: [name, ...specItems.slice(0, 4), 'Product Spotlight'].join(', '),
      thumbnailText: name.split(' ').slice(0, 3).join(' ').toUpperCase(),
      disclosure: AFFILIATE_AND_PRICE_NOTICE_EN
    }
  };
}
