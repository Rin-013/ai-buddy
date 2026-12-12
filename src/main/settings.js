// Settings: stored as JSON in Electron's userData folder. Local only.
const fs = require('fs');
const path = require('path');
const { PERSONALITIES } = require('../shared/actions');
const fx = require('../shared/voicefx');

const DEFAULTS = {
  personality: 'cozy',       // cozy | cheerful | shy | sassy | chaotic
  desktopMode: true,         // let Buddy peek from the screen edges
  paused: false,
  snoozeUntil: 0,            // epoch ms; "Hide for 1 hour"
  quietHours: { enabled: true, start: '23:00', end: '08:00' },
  model: { enabled: true, url: 'http://127.0.0.1:8080' },
  scene: 'bedroom',          // bedroom | hallway | field
  sound: { muted: false, voice: 80, music: 50 }, // volumes 0-100
  // Pocket TTS. name: a built-in voice; ref: a custom voice file (wins over name);
  // pitch in semitones, speed 1 = as generated.
  voice: { enabled: true, url: 'http://127.0.0.1:8000', name: '', ref: '', pitch: 0, speed: 1 },
};

function merge(saved) {
  const s = { ...DEFAULTS, ...saved };
  s.quietHours = { ...DEFAULTS.quietHours, ...(saved && saved.quietHours) };
  s.model = { ...DEFAULTS.model, ...(saved && saved.model), enabled: true }; // always on: falls back to lines when no model runs
  s.sound = { ...DEFAULTS.sound, ...(saved && saved.sound) };
  s.voice = { ...DEFAULTS.voice, ...(saved && saved.voice) };
  if (!fx.PRESET_VOICES.includes(s.voice.name)) s.voice.name = '';
  if (typeof s.voice.ref !== 'string' || (s.voice.ref && !fx.isVoiceFile(s.voice.ref))) s.voice.ref = '';
  s.voice.pitch = fx.clampPitch(s.voice.pitch);
  s.voice.speed = fx.clampSpeed(s.voice.speed);
  if (!PERSONALITIES.includes(s.personality)) s.personality = DEFAULTS.personality;
  return s;
}

function load(file) {
  try { return merge(JSON.parse(fs.readFileSync(file, 'utf8'))); }
  catch { return merge({}); }
}

function save(file, settings) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(settings, null, 2));
}

function minutesOf(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || '');
  return m ? (Number(m[1]) % 24) * 60 + Number(m[2]) : null;
}

// True when `date` falls inside quiet hours. Handles ranges past midnight.
function isQuietTime(quietHours, date) {
  if (!quietHours || !quietHours.enabled) return false;
  const start = minutesOf(quietHours.start);
  const end = minutesOf(quietHours.end);
  if (start === null || end === null || start === end) return false;
  const now = date.getHours() * 60 + date.getMinutes();
  return start < end ? now >= start && now < end : now >= start || now < end;
}

module.exports = { DEFAULTS, merge, load, save, isQuietTime };
