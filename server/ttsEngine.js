import crypto from 'node:crypto';
import WebSocket from 'ws';

const TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const WSS_URL = 'wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1';
const EDGE_COPYRIGHT = 'Copyright (C) Microsoft Corporation. All rights reserved.';

const SWAP_FIRST_WORD = { swappedWord: 0xef0569fb, swappedSum: 0x76f50f34, swappedProduct: 0xc3efea97 };
const SWAP_SECOND_WORD = { swappedWord: 0xc31713db, swappedSum: 0x1881ce3c, swappedProduct: 0x35bd1ec9 };
const MIX_FIRST_WORD = [0xcf98b111, 0x87085b9f, 0x12ceb96d, 0x257e1d83];
const MIX_SECOND_WORD = [0xa27416f5, 0xd38396ff, 0x7c932b89, 0xbfa49f69];

let clockOffsetMs = 0;

export const EDGE_FEMALE_VOICES = [
  {
    id: 'id-ID-GadisNeural',
    provider: 'edge-neural',
    gender: 'female',
    lang: 'id-ID',
    label: 'Gadis — Bahasa Indonesia (Perempuan, Natural)',
    accent: 'Indonesia',
    sampleText: 'Halo! Yuk lihat produk pilihan Shopee hari ini dengan detail lengkap dan harga terbaik.'
  },
  {
    id: 'id-ID-ArdiNeural',
    provider: 'edge-neural',
    gender: 'male',
    lang: 'id-ID',
    label: 'Ardi — Bahasa Indonesia (Laki-laki, Tegas)',
    accent: 'Indonesia',
    sampleText: 'Halo! Cek rekomendasi produk Shopee pilihan berikut ini, tautan ada di deskripsi.'
  },
  {
    id: 'en-US-AriaNeural',
    provider: 'edge-neural',
    gender: 'female',
    lang: 'en-US',
    label: 'Aria — US English (Female, Warm & Expressive)',
    accent: 'US English',
    sampleText: "Hello! Welcome to 9Tube Product Video Studio. Let's explore today's featured product."
  },
  {
    id: 'en-US-JennyNeural',
    provider: 'edge-neural',
    gender: 'female',
    lang: 'en-US',
    label: 'Jenny — US English (Female, Clear & Friendly)',
    accent: 'US English',
    sampleText: 'Hi there! Here is a closer look at the verified product details and current price.'
  },
  {
    id: 'en-US-GuyNeural',
    provider: 'edge-neural',
    gender: 'male',
    lang: 'en-US',
    label: 'Guy — US English (Male, Clear & Confident)',
    accent: 'US English',
    sampleText: 'Check out today’s featured Shopee product. The affiliate link is in the description.'
  },
  {
    id: 'en-US-MichelleNeural',
    provider: 'edge-neural',
    label: 'Michelle — US English (Crisp & Professional)',
    accent: 'US English',
    sampleText: 'Discover the verified display specifications and key product highlights in this spotlight.'
  },
  {
    id: 'en-GB-SoniaNeural',
    provider: 'edge-neural',
    label: 'Sonia — UK English (Polished British)',
    accent: 'UK English',
    sampleText: 'Welcome! Check the product link in the description for current pricing and availability.'
  },
  {
    id: 'en-AU-NatashaNeural',
    provider: 'edge-neural',
    label: 'Natasha — AU English (Bright Australian)',
    accent: 'AU English',
    sampleText: 'Thanks for watching! Please note that pricing and availability may change over time.'
  },
  {
    id: 'pt-BR-FranciscaNeural',
    provider: 'edge-neural',
    label: 'Francisca — Português Brasil (Natural & Warm)',
    accent: 'PT-BR',
    sampleText: 'Olá! Confira os detalhes verificados e o preço atual deste produto em destaque.'
  },
  {
    id: 'pt-BR-ThalitaNeural',
    provider: 'edge-neural',
    label: 'Thalita — Português Brasil (Clear & Expressive)',
    accent: 'PT-BR',
    sampleText: 'Veja mais informações no link da descrição para disponibilidade e preço atualizados.'
  },
  {
    id: 'pt-BR-GiovannaNeural',
    provider: 'edge-neural',
    label: 'Giovanna — Português Brasil (Bright & Friendly)',
    accent: 'PT-BR',
    sampleText: 'Obrigado por assistir! Os preços e a disponibilidade podem mudar a qualquer momento.'
  }
];

export const GEMINI_FEMALE_VOICES = [
  {
    id: 'gemini:Aoede',
    geminiVoice: 'Aoede',
    provider: 'gemini-tts',
    label: 'Aoede — Gemini AI (Breezy & Natural)',
    accent: 'US English',
    sampleText: 'Hello! Welcome to 9Tube Product Video Studio.'
  },
  {
    id: 'gemini:Kore',
    geminiVoice: 'Kore',
    provider: 'gemini-tts',
    label: 'Kore — Gemini AI (Clear & Confident)',
    accent: 'US English',
    sampleText: 'Discover the verified features of today’s spotlight product.'
  },
  {
    id: 'gemini:Leda',
    geminiVoice: 'Leda',
    provider: 'gemini-tts',
    label: 'Leda — Gemini AI (Youthful & Warm)',
    accent: 'US English',
    sampleText: 'Check the link in the description for official listing details.'
  },
  {
    id: 'gemini:Zephyr',
    geminiVoice: 'Zephyr',
    provider: 'gemini-tts',
    label: 'Zephyr — Gemini AI (Bright & Engaging)',
    accent: 'US English',
    sampleText: 'Thanks for watching this product spotlight!'
  }
];

export function sanitizeErrorMessage(rawMessage) {
  if (!rawMessage) return 'Terjadi kesalahan pada layanan eksternal.';
  return String(rawMessage)
    .replace(/AIza[0-9A-Za-z_-]{15,}/g, '[REDACTED_KEY]')
    .replace(/([?&]key=)[^&\s]+/gi, '$1[REDACTED]')
    .slice(0, 400);
}

export function getServerGeminiKey() {
  return (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
}

function swapHalves(value) {
  return ((value << 16) | (value >>> 16)) >>> 0;
}

function swapTerm(word, key, multipliers) {
  const sum = Math.imul(word, key) + Math.imul(swapHalves(word), multipliers.swappedWord);
  const product = Math.imul(swapHalves(sum), multipliers.swappedSum) >>> 0;
  return (Math.imul(swapHalves(product), multipliers.swappedProduct) + product) >>> 0;
}

function swapAndMultiply(value, multipliers) {
  let current = value;
  for (const multiplier of multipliers) {
    current = Math.imul(swapHalves(current), multiplier) >>> 0;
  }
  return current;
}

function toUpperHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function cs64(message, digest) {
  const digestView = new DataView(digest.buffer, digest.byteOffset, digest.byteLength);
  const firstKey = (digestView.getUint32(0, true) | 1) >>> 0;
  const secondKey = (digestView.getUint32(4, true) | 1) >>> 0;
  const padded = new Uint8Array(Math.ceil(message.length / 8) * 8);
  padded.set(message);
  const words = new DataView(padded.buffer);
  let swapSum = 0;
  let lastSwap = 0;
  let mix = 0;
  let mixSum = 0;
  for (let offset = 0; offset < padded.length; offset += 8) {
    const firstWord = words.getUint32(offset, true);
    const secondWord = words.getUint32(offset + 4, true);
    const firstSwap = swapTerm(firstWord, firstKey, SWAP_FIRST_WORD);
    lastSwap = swapTerm(secondWord, secondKey, SWAP_SECOND_WORD);
    swapSum = (swapSum + firstSwap + lastSwap) >>> 0;
    mix = swapAndMultiply(Math.imul(mix + firstWord, firstKey), MIX_FIRST_WORD);
    mixSum = (mixSum + mix) >>> 0;
    mix = swapAndMultiply(Math.imul(mix + secondWord, secondKey), MIX_SECOND_WORD);
    mixSum = (mixSum + mix) >>> 0;
  }
  const checksum = new Uint8Array(8);
  const checksumView = new DataView(checksum.buffer);
  checksumView.setUint32(0, lastSwap ^ mix, true);
  checksumView.setUint32(4, swapSum ^ mixSum, true);
  return checksum;
}

function generateSecMsGec() {
  const ticks = Math.floor((Date.now() + clockOffsetMs) / 1000) + 11644473600;
  const rounded = ticks - (ticks % 300);
  const windowsTicks = rounded * 10000000;
  const message = new TextEncoder().encode(`${EDGE_COPYRIGHT}${windowsTicks}${TRUSTED_CLIENT_TOKEN}`);
  const digestBuf = crypto.createHash('sha256').update(message).digest();
  const digest = new Uint8Array(digestBuf.buffer, digestBuf.byteOffset, digestBuf.byteLength);
  return `${toUpperHex(cs64(message, digest))}-${toUpperHex(digest)}`;
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatProsodyRate(speechRate = 1.0) {
  const numeric = Math.min(Math.max(Number(speechRate) || 1.0, 0.75), 1.35);
  const pct = Math.round((numeric - 1.0) * 100);
  return pct >= 0 ? `+${pct}%` : `${pct}%`;
}

function runSingleEdgeAttempt({ text, voiceName, speechRate }) {
  return new Promise((resolve, reject) => {
    const connId = crypto.randomUUID().replace(/-/g, '');
    const requestId = crypto.randomBytes(16).toString('hex');
    const secMsGec = generateSecMsGec();
    const url = `${WSS_URL}?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}&Sec-MS-GEC=${secMsGec}&Sec-MS-GEC-Version=2-143.0.3650.96&ConnectionId=${connId}`;

    const localeMatch = /\b[a-z]{2,}-[A-Z]{2}\b/.exec(voiceName);
    const voiceLocale = localeMatch ? localeMatch[0] : 'en-US';
    const rateAttr = formatProsodyRate(speechRate);

    const ws = new WebSocket(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0',
        Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold'
      },
      handshakeTimeout: 12000
    });

    const audioChunks = [];
    const cues = [];
    let settled = false;

    const finish = (err, result) => {
      if (settled) return;
      settled = true;
      try {
        ws.close();
      } catch {}
      if (err) reject(err);
      else resolve(result);
    };

    ws.once('unexpected-response', (req, res) => {
      const err = new Error(`Edge TTS handshake HTTP ${res.statusCode}`);
      err.statusCode = res.statusCode;
      err.serverDate = res.headers?.date;
      req.destroy();
      res.destroy();
      finish(err);
    });

    ws.on('open', () => {
      const configPayload =
        `Content-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n` +
        JSON.stringify({
          context: {
            synthesis: {
              audio: {
                metadataoptions: {
                  sentenceBoundaryEnabled: 'true',
                  wordBoundaryEnabled: 'false'
                },
                outputFormat: 'audio-24khz-96kbitrate-mono-mp3'
              }
            }
          }
        });

      const ssml =
        `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="${voiceLocale}">` +
        `<voice name="${escapeXml(voiceName)}">` +
        `<prosody pitch="+0Hz" rate="${rateAttr}" volume="+0%">${escapeXml(text)}</prosody>` +
        `</voice></speak>`;

      const ssmlPayload = `X-RequestId:${requestId}\r\nContent-Type:application/ssml+xml\r\nPath:ssml\r\n\r\n${ssml}`;

      ws.send(configPayload, (err1) => {
        if (err1) return finish(err1);
        ws.send(ssmlPayload, (err2) => {
          if (err2) return finish(err2);
        });
      });
    });

    ws.on('message', (data, isBinary) => {
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
      if (isBinary) {
        const delim = Buffer.from('Path:audio\r\n');
        const idx = buf.indexOf(delim);
        if (idx !== -1) {
          const audioSlice = buf.subarray(idx + delim.length);
          if (audioSlice.length > 0) audioChunks.push(audioSlice);
        }
        return;
      }

      const str = buf.toString('utf8');
      if (str.includes('Path:audio.metadata')) {
        const delimIdx = str.indexOf('\r\n\r\n');
        if (delimIdx !== -1) {
          try {
            const parsed = JSON.parse(str.slice(delimIdx + 4));
            if (Array.isArray(parsed?.Metadata)) {
              for (const item of parsed.Metadata) {
                if (item?.Type === 'SentenceBoundary' && item?.Data) {
                  cues.push({
                    text: item.Data.text?.Text || '',
                    startSec: (Number(item.Data.Offset) || 0) / 10000000,
                    durationSec: (Number(item.Data.Duration) || 0) / 10000000
                  });
                }
              }
            }
          } catch {}
        }
      } else if (str.includes('Path:turn.end')) {
        const combined = Buffer.concat(audioChunks);
        if (combined.length === 0) {
          finish(new Error('Layanan Edge Neural TTS tidak mengembalikan data audio.'));
        } else {
          finish(null, {
            audioBuffer: combined,
            mimeType: 'audio/mpeg',
            extension: 'mp3',
            provider: 'edge-neural',
            cues
          });
        }
      }
    });

    ws.on('error', (err) => finish(err));
    ws.on('close', () => {
      if (!settled) {
        finish(new Error('Koneksi TTS tertutup sebelum sintesis suara selesai.'));
      }
    });
  });
}

export async function synthesizeEdgeNeural({ text, voiceName = 'en-US-AriaNeural', speechRate = 1.0 }) {
  try {
    return await runSingleEdgeAttempt({ text, voiceName, speechRate });
  } catch (err) {
    if (err?.statusCode === 403 && err?.serverDate) {
      const parsedServerTime = Date.parse(err.serverDate);
      if (Number.isFinite(parsedServerTime)) {
        clockOffsetMs = parsedServerTime - Date.now();
        return await runSingleEdgeAttempt({ text, voiceName, speechRate });
      }
    }
    throw err;
  }
}

function pcm16ToWavBuffer(pcmBuffer, sampleRate = 24000) {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = pcmBuffer.length;
  const header = Buffer.alloc(44);

  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmBuffer]);
}

export async function synthesizeGeminiTTS({ text, geminiVoice = 'Aoede', apiKey }) {
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY belum dikonfigurasi di server.');
    err.code = 'GEMINI_NOT_CONFIGURED';
    throw err;
  }

  const endpoint =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent';

  const response = await fetch(endpoint, {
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
              text: `Read clearly, warmly, and naturally in English like a professional female product spotlight narrator: ${text}`
            }
          ]
        }
      ],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: geminiVoice
            }
          }
        }
      }
    }),
    signal: AbortSignal.timeout(45000)
  });

  if (!response.ok) {
    const errBody = await response.json().catch(() => ({}));
    const rawMsg = errBody?.error?.message || response.statusText;
    const err = new Error(`Gemini TTS gagal (${response.status}): ${sanitizeErrorMessage(rawMsg)}`);
    err.status = response.status;
    throw err;
  }

  const data = await response.json();
  const inlineData = data?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
  if (!inlineData?.data) {
    throw new Error('Gemini TTS tidak mengembalikan data audio.');
  }

  const rateMatch = String(inlineData.mimeType || '').match(/rate=(\d+)/);
  const sampleRate = rateMatch ? parseInt(rateMatch[1], 10) : 24000;
  const pcmBuffer = Buffer.from(inlineData.data, 'base64');
  const wavBuffer = pcm16ToWavBuffer(pcmBuffer, sampleRate);

  return {
    audioBuffer: wavBuffer,
    mimeType: 'audio/wav',
    extension: 'wav',
    provider: 'gemini-tts',
    cues: []
  };
}
