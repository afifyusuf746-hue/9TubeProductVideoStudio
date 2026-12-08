import { EDGE_FEMALE_VOICES, GEMINI_FEMALE_VOICES, getServerGeminiKey } from '../server/ttsEngine.js';

export async function GET() {
  try {
    const geminiConfigured = Boolean(getServerGeminiKey());

    const voices = [
      ...EDGE_FEMALE_VOICES.map((v) => ({
        ...v,
        available: true
      })),
      ...GEMINI_FEMALE_VOICES.map((v) => ({
        ...v,
        available: geminiConfigured
      }))
    ];

    return Response.json(
      {
        ok: true,
        geminiConfigured,
        requiredEnvVars: {
          geminiScriptAndTts: 'GEMINI_API_KEY'
        },
        providers: [
          {
            id: 'edge-neural',
            name: 'Microsoft Edge Neural English Female TTS',
            available: true
          },
          {
            id: 'gemini-tts',
            name: 'Google Gemini Native Audio TTS',
            available: geminiConfigured
          }
        ],
        voices
      },
      {
        headers: {
          'Cache-Control': 'no-store'
        }
      }
    );
  } catch (error) {
    console.error('[api/status] Failed to check service status:', error?.message);
    return Response.json(
      {
        ok: false,
        error: 'Gagal memeriksa status layanan server.'
      },
      { status: 500 }
    );
  }
}
