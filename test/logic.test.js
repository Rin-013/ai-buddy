// Logic tests that run without Electron: node --test test/
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const { parseReply, systemPrompt, allowedActions, PERSONALITIES } = require('../src/shared/actions');
const { isQuietTime, merge } = require('../src/main/settings');
const { Brain, eventText } = require('../src/main/brain');
const { LocalModelProvider, makeProvider, NullProvider } = require('../src/main/model');
const art = require('../src/renderer/pixelart');
const { PocketTtsVoice, makeVoice, NoVoice, speakable } = require('../src/main/voice');

const lines = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/lines.json'), 'utf8'));
const at = (h, m = 0) => new Date(2026, 10, 25, h, m);

test('parser keeps allowlisted tags only', () => {
  assert.deepStrictEqual(parseReply('[peek] still here.', 'cozy'), { action: 'peek', line: 'still here.' });
  assert.deepStrictEqual(parseReply('[none]', 'sassy'), { action: 'none', line: '' });
  assert.strictEqual(parseReply('[glitch] hi', 'cozy'), null);          // glitch only for chaotic
  assert.ok(parseReply('[glitch] hi', 'chaotic'));
  assert.strictEqual(parseReply('[delete_files] lol', 'chaotic'), null);
  assert.strictEqual(parseReply('no tag here', 'cozy'), null);
  assert.strictEqual(parseReply('[idle] ' + 'word '.repeat(17), 'cozy'), null);
});

test('system prompt names the personality and the allowed actions', () => {
  assert.strictEqual(systemPrompt('shy', 'evening'),
    'You are Buddy, a small, friendly desktop companion. Answer with one action tag and at most one short line.\n' +
    'Actions: peek, hide, idle, walk, turn_to_pointer, react_to_click, wave, retreat, none\npersonality: shy\ntime: evening');
  assert.ok(allowedActions('chaotic').includes('glitch'));
});

test('quiet hours handle midnight', () => {
  const q = { enabled: true, start: '23:00', end: '08:00' };
  assert.strictEqual(isQuietTime(q, at(23, 30)), true);
  assert.strictEqual(isQuietTime(q, at(3)), true);
  assert.strictEqual(isQuietTime(q, at(8)), false);
  assert.strictEqual(isQuietTime(q, at(15)), false);
  assert.strictEqual(isQuietTime({ ...q, enabled: false }, at(3)), false);
  assert.strictEqual(isQuietTime({ enabled: true, start: '13:00', end: '14:00' }, at(13, 30)), true);
  assert.strictEqual(merge({ personality: 'nope' }).personality, 'cozy');
  assert.deepStrictEqual(merge({ sound: { muted: true } }).sound, { muted: true, voice: 80, music: 50 });
});

test('event text matches the line pool events', () => {
  assert.strictEqual(eventText({ type: 'clicked', count: 4 }), 'clicked 4 times fast');
  assert.strictEqual(eventText({ type: 'tick' }, 90), 'idle 1h');
  assert.strictEqual(eventText({ type: 'returned', hours: 3 }), 'returned after 3h');
});

test('line pool covers every personality and parses cleanly', () => {
  for (const lvl of PERSONALITIES) {
    const all = Object.values(lines[lvl]).flat();
    assert.ok(all.length > 40, lvl);
    for (const l of all) assert.ok(parseReply(l, lvl), `${lvl}: ${l}`);
  }
  for (const lvl of PERSONALITIES.filter((p) => p !== 'chaotic')) {
    assert.ok(!Object.values(lines[lvl]).flat().some((l) => l.startsWith('[glitch]')));
  }
});

function makeBrain(over = {}) {
  let t = Date.UTC(2026, 10, 25, 20);
  const settings = { personality: 'cozy', paused: false, snoozeUntil: 0, ...over.settings };
  const brain = new Brain({
    lines, provider: over.provider || new NullProvider(), getSettings: () => settings,
    isQuiet: () => !!over.quiet, now: () => t, rng: over.rng || (() => 0),
  });
  return { brain, settings, advance: (ms) => { t += ms; } };
}

test('brain respects the ambient budget', async () => {
  const { brain, advance } = makeBrain();
  assert.strictEqual(await brain.onEvent({ type: 'tick' }), null); // too soon after start
  advance(16 * 60e3);
  const d = await brain.onEvent({ type: 'tick' });
  assert.ok(d && d.source === 'script');
  advance(60e3);
  assert.strictEqual(await brain.onEvent({ type: 'tick' }), null); // gap not met
  advance(16 * 60e3); assert.ok(await brain.onEvent({ type: 'tick' }));
  advance(16 * 60e3); assert.strictEqual(await brain.onEvent({ type: 'tick' }), null); // 2 per hour on cozy
});

test('brain stays silent when paused, snoozed or in quiet hours', async () => {
  for (const over of [{ settings: { paused: true } }, { settings: { snoozeUntil: Infinity } }, { quiet: true }]) {
    const { brain } = makeBrain(over);
    assert.strictEqual(await brain.onEvent({ type: 'clicked', count: 1 }), null);
  }
});

test('hidden by user always retreats', async () => {
  const { brain } = makeBrain({ settings: { personality: 'chaotic' } });
  const d = await brain.onEvent({ type: 'hidden' });
  assert.strictEqual(d.action, 'retreat');
});

test('brain avoids repeating lines', async () => {
  let i = 0;
  const { brain, advance } = makeBrain({ rng: () => ((i = (i * 9301 + 49297) % 233280) / 233280) });
  const seen = [];
  for (let n = 0; n < 6; n++) {
    advance(5e3);
    const d = await brain.onEvent({ type: 'clicked', count: 1 });
    if (d.line) seen.push(d.line);
  }
  assert.strictEqual(new Set(seen).size, seen.length);
});

test('model output is checked against the allowlist', async () => {
  const fake = (text) => ({ reply: async () => text });
  let b = makeBrain({ provider: fake('[wave] hi hi'), settings: { personality: 'shy' } }).brain;
  assert.deepStrictEqual(await b.onEvent({ type: 'shown' }),
    { action: 'wave', line: 'hi hi', event: 'shown', source: 'model' });
  b = makeBrain({ provider: fake('[glitch] e̷e̷e̷'), settings: { personality: 'shy' } }).brain;
  const d = await b.onEvent({ type: 'shown' });
  assert.strictEqual(d.source, 'script');
  assert.notStrictEqual(d.action, 'glitch');
});

test('local model provider only talks to this PC', async () => {
  assert.throws(() => new LocalModelProvider({ url: 'https://example.com' }));
  assert.ok(makeProvider({ enabled: true, url: 'http://10.0.0.5:8080' }) instanceof NullProvider);
  let sent;
  const p = new LocalModelProvider({
    url: 'http://127.0.0.1:8080/',
    fetchImpl: async (u, o) => { sent = { u, body: JSON.parse(o.body) };
      return { ok: true, json: async () => ({ choices: [{ message: { content: '[peek] boo.' } }] }) }; },
  });
  assert.strictEqual(await p.reply({ event: 'pointer near', personality: 'sassy', bucket: 'evening' }), '[peek] boo.');
  assert.strictEqual(sent.u, 'http://127.0.0.1:8080/v1/chat/completions');
  assert.strictEqual(sent.body.messages[1].content, '[event] pointer near');
  const down = new LocalModelProvider({ url: 'http://127.0.0.1:1', fetchImpl: async () => { throw new Error('refused'); } });
  assert.strictEqual(await down.reply({ event: 'shown', personality: 'cozy', bucket: 'morning' }), null);
});

test('sprites share one size and use known colours', () => {
  for (const [name, frames] of Object.entries(art.SPRITES)) {
    for (const f of frames) {
      assert.strictEqual(f.length, art.H, name);
      for (const r of f) assert.match(r, new RegExp(`^[.#sbrhpcdkt]{${art.W}}$`), name);
    }
  }
  const g = art.glitchFrame(art.SPRITES.idle[0], Math.random);
  assert.strictEqual(g.length, art.H);
  for (const r of g) assert.strictEqual(r.length, art.W);
});

test('every scene draws at every time of day', () => {
  for (const scene of art.SCENES) for (const phase of art.PHASES) {
    let n = 0;
    const ctx = { fillStyle: '', fillRect(x, y, w, h) {
      assert.ok(Number.isFinite(x + y + w + h)); assert.match(this.fillStyle, /^#[0-9a-f]{6}$/); n++; } };
    art.drawScene(ctx, scene, phase, 0);
    assert.ok(n > 100, scene + ' ' + phase);
  }
  assert.strictEqual(art.phaseAt(at(6)), 'dawn');
  assert.strictEqual(art.phaseAt(at(12)), 'day');
  assert.strictEqual(art.phaseAt(at(18, 30)), 'sunset');
  assert.strictEqual(art.phaseAt(at(23)), 'night');
  assert.strictEqual(art.phaseAt(at(3)), 'night');
});

test('voice only talks to this PC and speaks plain letters', async () => {
  assert.throws(() => new PocketTtsVoice({ url: 'https://example.com' }));
  assert.ok(makeVoice({ enabled: false, url: 'http://127.0.0.1:8000' }) instanceof NoVoice);
  assert.strictEqual(speakable('h̸̛e̵l̴l̷o̶  there'), 'hello there');
  let sent;
  const v = new PocketTtsVoice({ url: 'http://127.0.0.1:8000', fetchImpl: async (u, o) => {
    sent = { u, text: o.body.get('text') };
    return { ok: true, arrayBuffer: async () => new Uint8Array([82, 73, 70, 70]).buffer }; } });
  const buf = await v.speak('h̸i there');
  assert.strictEqual(sent.u, 'http://127.0.0.1:8000/tts');
  assert.strictEqual(sent.text, 'hi there');
  assert.strictEqual(buf.length, 4);
  const off = new PocketTtsVoice({ url: 'http://127.0.0.1:1', fetchImpl: async () => { throw new Error('off'); } });
  assert.strictEqual(await off.speak('hi'), null);
});

test('every action and personality gets an animation that exists', () => {
  const { BASE_ACTIONS, CHAOS_ACTIONS } = require('../src/shared/actions');
  for (const lvl of PERSONALITIES) for (const a of [...BASE_ACTIONS, ...CHAOS_ACTIONS, 'sleep']) {
    for (const ev of ['', 'clicked 3 times fast', 'hidden by user', 'returned after 2h']) {
      assert.ok(art.SPRITES[art.animFor(a, lvl, ev)], `${a} ${lvl} ${ev}`);
    }
  }
  assert.strictEqual(art.animFor('react_to_click', 'cozy', 'clicked'), 'happy');
  assert.strictEqual(art.animFor('peek', 'sassy'), 'sly');
  assert.strictEqual(art.animFor('retreat', 'shy', 'hidden by user'), 'sad');
  assert.strictEqual(Object.keys(art.FACES).length >= 10, true);
});

test('voice: presets, custom file, pitch and speed stay sane', async () => {
  const fx = require('../src/shared/voicefx');
  const v = merge({ voice: { name: 'nobody', ref: 'C:\\evil.exe', pitch: -40, speed: 9 } }).voice;
  assert.deepStrictEqual([v.name, v.ref, v.pitch, v.speed], ['', '', -6, 1.2]);
  assert.strictEqual(merge({ voice: { name: 'alba', ref: 'D:\\voices\\clip.wav', pitch: -2.3 } }).voice.pitch, -2.5);
  assert.ok(fx.isVoiceFile('voice.SAFETENSORS') && !fx.isVoiceFile('voice.txt'));

  assert.ok(fx.playbackPlan(0, 1).plain);
  const plan = fx.playbackPlan(-2, 0.92);
  assert.ok(Math.abs(plan.resampleRate - 0.8909) < 1e-3);           // two semitones down
  assert.ok(Math.abs(plan.resampleRate * plan.playbackRate - 0.92) < 1e-9); // net speed

  const wav = new DataView(fx.encodeWav([new Float32Array([0, 1, -1])], 24000));
  assert.strictEqual(wav.getUint32(24, true), 24000);
  assert.strictEqual(wav.getUint32(40, true), 6);
  assert.strictEqual(wav.getInt16(46, true), 32767);

  // A custom file goes up as voice_wav and wins over the preset name.
  let sent;
  const custom = new PocketTtsVoice({ url: 'http://127.0.0.1:8000', name: 'alba', ref: '/x/voice.safetensors',
    readFile: async () => Buffer.from([1, 2, 3]),
    fetchImpl: async (u, o) => { sent = o.body; return { ok: true, arrayBuffer: async () => new Uint8Array([1]).buffer }; } });
  await custom.speak('hi');
  assert.strictEqual(sent.get('voice_wav').name, 'voice.safetensors');
  assert.strictEqual(sent.get('voice_url'), null);
  // File gone: falls back to the preset instead of going silent.
  const gone = new PocketTtsVoice({ url: 'http://127.0.0.1:8000', name: 'alba', ref: '/x/gone.wav',
    readFile: async () => { throw new Error('ENOENT'); },
    fetchImpl: async (u, o) => { sent = o.body; return { ok: true, arrayBuffer: async () => new Uint8Array([1]).buffer }; } });
  await gone.speak('hi');
  assert.strictEqual(sent.get('voice_url'), 'alba');
  assert.strictEqual(gone.timeoutMs, 30000);
});

test('chat box: Buddy answers what you type, backs off when asked', async () => {
  const lines = require('../data/lines.json');
  const chatLines = require('../data/chat.json');
  const settings = { personality: 'cozy', paused: true, snoozeUntil: 0 };
  const brain = new Brain({ lines, chatLines, provider: new NullProvider(), getSettings: () => settings, isQuiet: () => false });
  const hi = await brain.chat('hi buddy!');
  assert.ok(hi.line && hi.line.length > 0, 'answers even while paused');
  const pool = chatLines.cozy.find(([q]) => q === 'hi buddy')[1].map((r) => r.replace(/^\[[a-z_]+\]\s*/, ''));
  assert.ok(pool.includes(hi.line), 'scripted reply comes from the closest prompt');
  const stop = await brain.chat('please stop');
  assert.strictEqual(stop.action, 'retreat');
  const odd = await brain.chat('zxqv blorp');
  assert.ok(odd.line, 'something quiet when nothing matches');

  let sent;
  const model = new LocalModelProvider({ url: 'http://127.0.0.1:8080', fetchImpl: async (_u, o) => {
    sent = JSON.parse(o.body);
    return { ok: true, json: async () => ({ choices: [{ message: { content: '[peek] hello again.' } }] }) };
  } });
  brain.setProvider(model);
  const r = await brain.chat('hello');
  assert.deepStrictEqual([r.action, r.line, r.source], ['peek', 'hello again.', 'model']);
  assert.strictEqual(sent.messages.at(-1).content, 'hello');
  assert.ok(sent.messages.length > 3, 'earlier turns go along as history');
  brain.setProvider({ chat: async () => '[glitch] no', reply: async () => null });
  const bad = await brain.chat('hey');
  assert.notStrictEqual(bad.action, 'glitch', 'off-list actions fall back to scripted lines');
});
