// Mixes narration AudioBuffer with a gentle, low-pass-filtered ambient background pad
// so music stays soft and never masks the female English narrator voice.

export async function decodeAudioBlob(blob) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    return decoded;
  } finally {
    try {
      await ctx.close();
    } catch {}
  }
}

export async function buildMixedSoundtrack({
  narrationBuffer,
  leadInSec = 0.75,
  tailOutSec = 1.5,
  bgMusicEnabled = true,
  bgMusicVolume = 0.08
}) {
  const sampleRate = 48000;
  const channels = 2;
  const narrationDuration = narrationBuffer.duration;
  const totalDurationSec = Math.max(leadInSec + narrationDuration + tailOutSec, 4);
  const totalFrames = Math.ceil(totalDurationSec * sampleRate);

  const offlineCtx = new OfflineAudioContext(channels, totalFrames, sampleRate);

  // 1. Primary Narrator Track (Crisp, Centered, Gain = 1.0)
  const voiceSource = offlineCtx.createBufferSource();
  voiceSource.buffer = narrationBuffer;
  const voiceGain = offlineCtx.createGain();
  voiceGain.gain.setValueAtTime(1.0, 0);
  voiceSource.connect(voiceGain);
  voiceGain.connect(offlineCtx.destination);
  voiceSource.start(leadInSec);

  // 2. Soft Procedural Ambient Background Pad (Warm low-passed chords well below voice)
  if (bgMusicEnabled && bgMusicVolume > 0.001) {
    const clampedVol = Math.min(Math.max(Number(bgMusicVolume) || 0.08, 0), 0.22);
    const musicMaster = offlineCtx.createGain();

    // Smooth fade-in, duck slightly while narrator speaks, gentle swell on outro, fade-out
    musicMaster.gain.setValueAtTime(0.0001, 0);
    musicMaster.gain.linearRampToValueAtTime(clampedVol * 1.15, Math.min(0.65, leadInSec));
    musicMaster.gain.linearRampToValueAtTime(clampedVol * 0.85, leadInSec + 0.35);
    musicMaster.gain.setValueAtTime(clampedVol * 0.85, leadInSec + narrationDuration);
    musicMaster.gain.linearRampToValueAtTime(
      clampedVol * 1.1,
      Math.min(leadInSec + narrationDuration + 0.4, totalDurationSec - 0.5)
    );
    musicMaster.gain.linearRampToValueAtTime(0.0001, totalDurationSec - 0.05);

    // Warm 750Hz low-pass filter keeps vocal clarity frequencies (1kHz - 4.5kHz) completely clear
    const lowPass = offlineCtx.createBiquadFilter();
    lowPass.type = 'lowpass';
    lowPass.frequency.setValueAtTime(750, 0);
    lowPass.Q.setValueAtTime(0.7, 0);

    lowPass.connect(musicMaster);
    musicMaster.connect(offlineCtx.destination);

    // Warm calm spotlight chord progression (Cmaj7 -> Am7 -> Fmaj7 -> G6)
    const chords = [
      [130.81, 196.0, 246.94, 329.63], // C3, G3, B3, E4
      [110.0, 164.81, 220.0, 261.63],  // A2, E3, A3, C4
      [174.61, 220.0, 261.63, 329.63], // F3, A3, C4, E4
      [196.0, 246.94, 293.66, 329.63]  // G3, B3, D4, E4
    ];

    const chordDuration = 4.0;
    let cursor = 0;
    let chordIdx = 0;

    while (cursor < totalDurationSec) {
      const notes = chords[chordIdx % chords.length];
      const segEnd = Math.min(cursor + chordDuration, totalDurationSec);
      const segLen = segEnd - cursor;
      if (segLen > 0.25) {
        notes.forEach((freq, idx) => {
          const osc = offlineCtx.createOscillator();
          osc.type = idx === 0 ? 'sine' : 'triangle';
          osc.frequency.setValueAtTime(freq, cursor);
          // Subtle detune for warm stereo pad feel
          osc.detune.setValueAtTime((idx - 1.5) * 3.5, cursor);

          const noteGain = offlineCtx.createGain();
          const perNotePeak = idx === 0 ? 0.34 : 0.19;
          noteGain.gain.setValueAtTime(0.0001, cursor);
          noteGain.gain.linearRampToValueAtTime(perNotePeak, cursor + Math.min(0.65, segLen * 0.3));
          noteGain.gain.setValueAtTime(perNotePeak, Math.max(cursor + 0.65, segEnd - 0.65));
          noteGain.gain.linearRampToValueAtTime(0.0001, segEnd);

          osc.connect(noteGain);
          noteGain.connect(lowPass);
          osc.start(cursor);
          osc.stop(segEnd + 0.02);
        });
      }
      cursor += chordDuration;
      chordIdx += 1;
    }
  }

  const mixedBuffer = await offlineCtx.startRendering();
  return {
    mixedBuffer,
    totalDurationSec: mixedBuffer.duration,
    leadInSec
  };
}
