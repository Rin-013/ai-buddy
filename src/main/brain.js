// Buddy's brain: decides IF Buddy shows up and WHAT they do.
//
// Event-driven. The app feeds it things it can actually observe (a timer
// tick, a click, the pointer coming close, the user coming back). The brain
// keeps appearances rare with per-personality budgets, cooldowns and randomness,
// avoids repeating itself, and asks the provider (the local model, later)
// for "[action] line". Anything off the allowlist falls back to the
// scripted pool. Silence is a perfectly good answer.
const { parseReply, timeBucket } = require('../shared/actions');

// How often Buddy may appear on their own, per personality.
const PROFILES = {
  cozy:     { perHour: 2,  gapMin: 15, chance: 0.10 },
  cheerful: { perHour: 6,  gapMin: 5,  chance: 0.20 },
  shy:      { perHour: 1,  gapMin: 25, chance: 0.06 },
  sassy:    { perHour: 5,  gapMin: 6,  chance: 0.18 },
  chaotic:  { perHour: 10, gapMin: 3,  chance: 0.28 },
};

// Per-action cooldowns (ms). Keeps the loud stuff rare.
const ACTION_COOLDOWN = { glitch: 5 * 60e3, wave: 60e3 };
// Per-event cooldowns (ms) for things the user does.
const EVENT_COOLDOWN = { clicked: 1500, pointer_near: 20e3, shown: 10e3 };
// Events that are answers to the user, so they skip the ambient budget.
const USER_EVENTS = new Set(['clicked', 'pointer_near', 'shown', 'hidden',
  'app_started', 'returned', 'snooze_ended', 'quiet_ended', 'dragged']);
const RECENT_LINES = 25;
// Asking Buddy to stop or go always makes them back off, whatever they say.
const STOP_WORDS = /\b(stop|go away|leave me alone|be quiet|shut up|not now|enough)\b/i;

const words = (s) => new Set(String(s).toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').split(/\s+/).filter(Boolean));
function similarity(a, b) {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return 0;
  let both = 0;
  for (const w of A) if (B.has(w)) both++;
  return both / (A.size + B.size - both);
}

function eventText(evt, minutesQuiet) {
  switch (evt.type) {
    case 'tick':
      return minutesQuiet >= 60 ? `idle ${Math.floor(minutesQuiet / 60)}h`
        : `idle ${Math.max(1, Math.round(minutesQuiet))}m`;
    case 'app_started': return 'app started';
    case 'clicked': return evt.count >= 3 ? `clicked ${evt.count} times fast` : 'clicked';
    case 'pointer_near': return 'pointer near';
    case 'returned': return `returned after ${Math.max(1, evt.hours | 0)}h`;
    case 'shown': return 'shown';
    case 'hidden': return 'hidden by user';
    case 'snooze_ended': return 'snooze ended';
    case 'quiet_ended': return 'quiet hours ended';
    case 'dragged': return `dragged to ${evt.edge} edge`;
    default: return null;
  }
}

const FALLBACK_KEYS = {
  'clicked N times fast': ['clicked N times', 'clicked'],
  'clicked N times': ['clicked'],
  'idle Nh': ['idle Nm'],
};

class Brain {
  constructor({ lines, chatLines = {}, provider, getSettings, isQuiet, now = Date.now, rng = Math.random }) {
    this.lines = lines;
    this.chatLines = chatLines;
    this.history = [];            // chat turns, for the model
    this.provider = provider;
    this.getSettings = getSettings;
    this.isQuiet = isQuiet;
    this.now = now;
    this.rng = rng;
    this.appearances = [];        // timestamps of visible actions
    this.lastAppearance = now();
    this.recent = [];             // recently used lines
    this.actionAt = {};           // action -> last time used
    this.eventAt = {};            // event type -> last time handled
  }

  setProvider(provider) { this.provider = provider; }

  blocked() {
    const s = this.getSettings();
    return s.paused || s.snoozeUntil > this.now() || this.isQuiet(new Date(this.now()));
  }

  ambientAllowed(personality) {
    const p = PROFILES[personality] || PROFILES.cozy;
    const t = this.now();
    this.appearances = this.appearances.filter((a) => t - a < 3600e3);
    if (this.appearances.length >= p.perHour) return false;
    if (t - this.lastAppearance < p.gapMin * 60e3) return false;
    return this.rng() < p.chance;
  }

  actionReady(action) {
    const cd = ACTION_COOLDOWN[action];
    return !cd || !this.actionAt[action] || this.now() - this.actionAt[action] >= cd;
  }

  pickScripted(personality, text) {
    const pool = this.lines[personality] || this.lines.cozy || {};
    const key = text.replace(/\d+/g, 'N');
    let cands = pool[key];
    for (const k of FALLBACK_KEYS[key] || []) if (!cands || !cands.length) cands = pool[k];
    if (!cands || !cands.length) cands = pool['idle Nm'] || [];
    const parsed = cands.map((c) => {
      const p = parseReply(c, personality);
      return p && { ...p, raw: c };
    }).filter(Boolean);
    let pick = parsed.filter((p) => !this.recent.includes(p.raw) && this.actionReady(p.action));
    if (!pick.length) pick = parsed.filter((p) => this.actionReady(p.action));
    if (!pick.length) return { action: 'idle', line: '', raw: '[idle]' };
    return pick[Math.floor(this.rng() * pick.length)];
  }

  remember(decision) {
    const t = this.now();
    if (decision.line) {
      this.recent.push(decision.raw || `[${decision.action}] ${decision.line}`);
      if (this.recent.length > RECENT_LINES) this.recent.shift();
    }
    this.actionAt[decision.action] = t;
    if (decision.action !== 'none') {
      this.appearances.push(t);
      this.lastAppearance = t;
    }
  }

  // Scripted reply to typed text: the closest prompt in the line pool to
  // answer, or a quiet line if nothing is close.
  pickChat(personality, text) {
    const pool = this.chatLines[personality] || this.chatLines.cozy || [];
    let best = null, score = 0;
    for (const [q, replies] of pool) {
      const s = similarity(text, q);
      if (s > score) { score = s; best = replies; }
    }
    if (STOP_WORDS.test(text)) {
      const stop = pool.find(([q]) => q === 'stop' || q === 'go away');
      if (stop && score < 0.5) best = stop[1];
    } else if (score < 0.3) {
      best = null;
    }
    const cands = (best || []).map((c) => {
      const p = parseReply(c, personality);
      return p && { ...p, raw: c };
    }).filter(Boolean);
    const fresh = cands.filter((p) => !this.recent.includes(p.raw));
    const pick = fresh.length ? fresh : cands;
    if (pick.length) return pick[Math.floor(this.rng() * pick.length)];
    return this.pickScripted(personality, 'idle 5m');
  }

  // Something the user typed in the chat box. Always answered (it's their
  // turn), even when paused. Returns {action, line, source}.
  async chat(text) {
    const personality = this.getSettings().personality;
    const t = this.now();
    const raw = await this.provider.chat({ text, history: this.history, personality, bucket: timeBucket(new Date(t)) });
    const parsed = raw ? parseReply(raw, personality) : null;
    let decision;
    if (parsed && parsed.line) decision = { ...parsed, raw: raw.trim(), source: 'model' };
    else decision = { ...this.pickChat(personality, text), source: 'script' };
    // Keep the words; if the move is on cooldown (a second glitch), Buddy just stays put.
    if (!this.actionReady(decision.action)) decision.action = 'idle';
    if (STOP_WORDS.test(text)) decision.action = 'retreat';
    this.history.push({ role: 'user', content: text }, { role: 'assistant', content: `[${decision.action}] ${decision.line}`.trim() });
    this.history = this.history.slice(-8);
    this.remember(decision);
    return { action: decision.action, line: decision.line || '…', event: 'chat', source: decision.source };
  }

  // Returns {action, line, event, source} or null for "do nothing".
  async onEvent(evt) {
    const s = this.getSettings();
    const personality = s.personality;
    const t = this.now();
    if (evt.type !== 'hidden' && this.blocked()) return null;

    const cd = EVENT_COOLDOWN[evt.type];
    if (cd && this.eventAt[evt.type] && t - this.eventAt[evt.type] < cd) return null;
    if (!USER_EVENTS.has(evt.type) && !this.ambientAllowed(personality)) return null;
    this.eventAt[evt.type] = t;

    const text = eventText(evt, (t - this.lastAppearance) / 60e3);
    if (!text) return null;

    let decision = null;
    const raw = await this.provider.reply({ event: text, personality, bucket: timeBucket(new Date(t)) });
    const parsed = raw ? parseReply(raw, personality) : null;
    if (parsed && this.actionReady(parsed.action) && !this.recent.includes(raw.trim())) {
      decision = { ...parsed, raw: raw.trim(), source: 'model' };
    } else {
      decision = { ...this.pickScripted(personality, text), source: 'script' };
    }
    // Being hidden always means leaving, whatever the line says.
    if (evt.type === 'hidden') decision.action = 'retreat';
    decision.event = text;
    this.remember(decision);
    return { action: decision.action, line: decision.line, event: text, source: decision.source };
  }
}

module.exports = { Brain, PROFILES, eventText, similarity };
