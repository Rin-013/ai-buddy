// Voice options: preset names, pitch and speed, and a tiny WAV encoder.
// Shared by the main process, the renderer and the tests.
(function (root) {
  // Pocket TTS built-in English voices ('' = the server's default).
  const PRESET_VOICES = ['', 'alba', 'marius', 'javert', 'jean', 'fantine', 'cosette',
    'eponine', 'azelma', 'caro_davy', 'anna', 'vera', 'mary', 'jane', 'eve'];
  // A custom voice: a clean 10-30 s clip, or a .safetensors made by `pocket-tts export-voice`.
  const VOICE_FILE_TYPES = ['wav', 'mp3', 'flac', 'ogg', 'safetensors'];
  const PITCH = { min: -6, max: 3, step: 0.5 };   // semitones
  const SPEED = { min: 0.8, max: 1.2, step: 0.02 }; // 1 = as generated

  function clamp(v, lo, hi, dflt) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt;
  }
  const clampPitch = (v) => Math.round(clamp(v, PITCH.min, PITCH.max, 0) * 2) / 2;
  const clampSpeed = (v) => Math.round(clamp(v, SPEED.min, SPEED.max, 1) * 100) / 100;

  function isVoiceFile(p) {
    const m = /\.([a-z0-9]+)$/i.exec(String(p || ''));
    return !!m && VOICE_FILE_TYPES.includes(m[1].toLowerCase());
  }

  // How to play a clip with its own pitch and speed. Resampling by `rate`
  // shifts pitch and speed together; the player then fixes the speed back
  // with preservesPitch on, so the two knobs stay independent.
  function playbackPlan(pitch, speed) {
    const p = clampPitch(pitch);
    const s = clampSpeed(speed);
    const rate = Math.pow(2, p / 12);
    return { plain: p === 0 && s === 1, resampleRate: rate, playbackRate: s / rate };
  }

  // 16-bit PCM WAV from Float32Array channels.
  function encodeWav(channels, sampleRate) {
    const n = channels[0].length, ch = channels.length;
    const buf = new ArrayBuffer(44 + n * ch * 2);
    const dv = new DataView(buf);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); dv.setUint32(4, 36 + n * ch * 2, true); str(8, 'WAVE');
    str(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, ch, true);
    dv.setUint32(24, sampleRate, true); dv.setUint32(28, sampleRate * ch * 2, true);
    dv.setUint16(32, ch * 2, true); dv.setUint16(34, 16, true);
    str(36, 'data'); dv.setUint32(40, n * ch * 2, true);
    let o = 44;
    for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++, o += 2) {
      const x = Math.max(-1, Math.min(1, channels[c][i]));
      dv.setInt16(o, x < 0 ? x * 0x8000 : x * 0x7fff, true);
    }
    return buf;
  }

  const api = { PRESET_VOICES, VOICE_FILE_TYPES, PITCH, SPEED, clampPitch, clampSpeed,
    isVoiceFile, playbackPlan, encodeWav };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CompanionVoiceFx = api;
})(this);
