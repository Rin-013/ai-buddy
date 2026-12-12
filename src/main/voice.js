// Buddy's voice: where Pocket TTS (Kyutai's small CPU text-to-speech) plugs in.
//
// A voice has one method: speak(text) -> Promise<Buffer|null> (audio bytes,
// WAV). The home window plays them at the voice volume, unless muted.
//
// PocketTtsVoice talks to `pocket-tts serve` running on this PC: POST /tts
// with a `text` form field, plus either `voice_url` (a built-in voice name)
// or `voice_wav` (an uploaded voice file); the reply is a WAV stream.
//
// A custom voice file (`ref`) is sent as voice_wav. A .wav clip is re-read by
// the server on every line (slow, a few seconds); a .safetensors made with
// `pocket-tts export-voice clip.wav voice.safetensors` loads almost instantly.
// Either way the server needs Pocket TTS's voice cloning weights, which need
// accepting Kyutai's terms on Hugging Face and `hf auth login` once.
const fs = require('fs');
const path = require('path');
const { isVoiceFile } = require('../shared/voicefx');

class NoVoice {
  async speak() { return null; }
}

function isLoopback(url) {
  try {
    const { hostname } = new URL(url);
    return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]';
  } catch { return false; }
}

// Glitchy lines carry combining marks (z̴a̴l̴g̴o̴); speak the plain letters.
function speakable(text) {
  return String(text || '').normalize('NFD').replace(/[̀-ͯ҃-҉᪰-᫿⃐-⃿]/g, '')
    .replace(/\s+/g, ' ').trim();
}

class PocketTtsVoice {
  constructor({ url, name = '', ref = '', timeoutMs, fetchImpl = globalThis.fetch, readFile = fs.promises.readFile }) {
    if (!isLoopback(url)) throw new Error('Buddy only talks to a voice server on this PC');
    this.url = url.replace(/\/+$/, '');
    this.name = name;
    this.ref = ref && isVoiceFile(ref) ? ref : '';
    // Cloning from a raw clip takes the server a few seconds per line.
    this.timeoutMs = timeoutMs || (this.ref && !/\.safetensors$/i.test(this.ref) ? 30000 : 8000);
    this.fetch = fetchImpl;
    this.readFile = readFile;
  }

  async voiceFile() {
    try {
      const bytes = await this.readFile(this.ref);
      return bytes && bytes.length && bytes.length < 50e6 ? bytes : null;
    } catch { return null; }
  }

  async speak(text) {
    const words = speakable(text);
    if (!words) return null;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      const form = new FormData();
      form.append('text', words);
      const file = this.ref ? await this.voiceFile() : null;
      if (file) form.append('voice_wav', new Blob([file]), path.basename(this.ref));
      else if (this.name) form.append('voice_url', this.name); // missing file: fall back
      const res = await this.fetch(this.url + '/tts', { method: 'POST', body: form, signal: ctrl.signal });
      if (!res.ok) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      return buf.length ? buf : null;
    } catch {
      return null; // server off or slow: Buddy just stays silent
    } finally {
      clearTimeout(timer);
    }
  }
}

function makeVoice(voiceSettings) {
  if (voiceSettings && voiceSettings.enabled && isLoopback(voiceSettings.url)) {
    return new PocketTtsVoice({ url: voiceSettings.url, name: voiceSettings.name, ref: voiceSettings.ref });
  }
  return new NoVoice();
}

module.exports = { NoVoice, PocketTtsVoice, makeVoice, speakable };
