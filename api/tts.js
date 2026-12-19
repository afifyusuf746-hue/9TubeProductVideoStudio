import { metric } from '@vercel/functions';
import {
  EDGE_FEMALE_VOICES,
  GEMINI_FEMALE_VOICES,
  getServerGeminiKey,
  sanitizeErrorMessage,
  synthesizeEdgeNeural,
  synthesizeGeminiTTS
} from '../server/ttsEngine.js';

export const maxDuration = 60;

export async function POST(request) {
  const startedAt = performance.now();

  try {
    const body = await request.json().catch(() => null);
    const text = String(body?.text || '').trim();
    const voiceId = String(body?.voiceId || 'en-US-AriaNeural').trim();
    const speechRate = Math.min(Math.max(Number(body?.speechRate) || 1.0, 0.75), 1.3);

    if (!text) {
      return Response.json(
        {
          ok: false,
          code: 'EMPTY_SCRIPT',
          error: 'Teks naskah kosong. Harap isi naskah bahasa Inggris terlebih dahulu sebelum membuat suara.'
        },
        { status: 400 }
      );
    }

    if (text.length > 5000) {
      return Response.json(
        {
          ok: false,
          code: 'SCRIPT_TOO_LONG',
          error: 'Naskah terlalu panjang (maksimal 5.000 karakter). Silakan ringkas naskah Anda.'
        },
        { status: 400 }
      );
    }

    if (voiceId.startsWith('gemini:')) {
      const geminiVoiceObj = GEMINI_FEMALE_VOICES.find((v) => v.id === voiceId);
      if (!geminiVoiceObj) return Response.json({ ok:false, code:'INVALID_VOICE', error:'Pilihan suara Gemini tidak didukung.' }, { status:400 });
      const apiKey = getServerGeminiKey();
      if (!apiKey) {
        metric('tts.synthesize', 1, { provider: 'gemini-tts', outcome: 'not_configured' });
        return Response.json(
          {
            ok: false,
            code: 'GEMINI_TTS_NOT_CONFIGURED',
            error:
              'Suara Gemini TTS memerlukan GEMINI_API_KEY di server Vercel. Silakan pilih salah satu suara Edge Neural (misalnya Aria, Jenny, Michelle, Sonia, atau Natasha) yang langsung siap digunakan.'
          },
          { status: 503 }
        );
      }

      const result = await synthesizeGeminiTTS({
        text,
        geminiVoice: geminiVoiceObj.geminiVoice,
        apiKey
      });

      metric('tts.synthesize', 1, { provider: 'gemini-tts', outcome: 'success' });
      return Response.json({
        ok: true,
        provider: result.provider,
        voiceId: geminiVoiceObj.id,
        voiceLabel: geminiVoiceObj.label,
        mimeType: result.mimeType,
        extension: result.extension,
        audioBase64: result.audioBuffer.toString('base64'),
        cues: result.cues
      });
    }

    const edgeVoiceObj = EDGE_FEMALE_VOICES.find((v) => v.id === voiceId);
    if (!edgeVoiceObj) return Response.json({ ok:false, code:'INVALID_VOICE', error:'Pilihan suara TTS tidak didukung.' }, { status:400 });
    const result = await synthesizeEdgeNeural({
      text,
      voiceName: edgeVoiceObj.id,
      speechRate
    });

    metric('tts.synthesize', 1, { provider: 'edge-neural', outcome: 'success' });
    return Response.json({
      ok: true,
      provider: result.provider,
      voiceId: edgeVoiceObj.id,
      voiceLabel: edgeVoiceObj.label,
      mimeType: result.mimeType,
      extension: result.extension,
      audioBase64: result.audioBuffer.toString('base64'),
      cues: result.cues
    });
  } catch (error) {
    const cleanMsg = sanitizeErrorMessage(error?.message);
    console.error('[api/tts] TTS synthesis failed:', cleanMsg);
    metric('tts.synthesize', 1, { outcome: 'error' });

    const status = error?.status === 403 ? 403 : error?.status === 429 ? 429 : 502;
    return Response.json(
      {
        ok: false,
        code: 'TTS_SYNTHESIS_FAILED',
        error: `Gagal membuat audio narasi TTS: ${cleanMsg}`
      },
      { status }
    );
  } finally {
    metric('tts.synthesize.duration_ms', Math.round(performance.now() - startedAt), {
      unit: 'milliseconds'
    });
  }
}
