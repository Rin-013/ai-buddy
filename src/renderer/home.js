// Home window: just Buddy, their text box, and the waffle menu.
/* global CompanionArt, CompanionActions, companion */
(() => {
  const { SPRITES, animFor, SCENE_W, SCENE_H, CHAR_X, CHAR_Y, W, H, drawSprite, glitchFrame, drawScene, phaseAt } = CompanionArt;
  const { PERSONALITIES } = CompanionActions;
  const $ = (id) => document.getElementById(id);
  const cv = $('mal');
  const ctx = cv.getContext('2d');
  const bgCtx = $('bg').getContext('2d');
  let drawnBg = '';

  // The background redraws when the place or the time of day changes, and
  // once a minute so the stars can twinkle.
  function renderBg(force) {
    if (!state) return;
    const key = state.settings.scene + phaseAt(new Date()) + Math.floor(Date.now() / 60e3);
    if (!force && key === drawnBg) return;
    drawnBg = key;
    drawScene(bgCtx, state.settings.scene, phaseAt(new Date()), Date.now());
  }
  setInterval(renderBg, 10e3);

  let state = null;
  let action = 'idle', anim = 'idle', lastAct = 0, until = 0, glitchUntil = 0, facing = false, saidAt = 0;

  const asleep = () => state && (state.settings.paused || state.quiet || state.snoozed);

  // ---- drawing ----------------------------------------------------------
  function render() {
    const t = performance.now();
    const mood = state ? state.settings.personality : 'cozy';
    if (t > until) setAction('idle', idleAnim(mood, t));
    const list = SPRITES[asleep() ? 'sleep' : anim] || SPRITES.idle;
    let f = list[Math.floor(t / 500) % list.length];
    if ((anim === 'idle' || anim === 'stare') && (t % 5200) < 160 && !asleep()) f = SPRITES.blink[0];
    const ambientGlitch = mood === 'chaotic' && Math.random() < 0.008;
    if (t < glitchUntil || ambientGlitch) f = glitchFrame(f, Math.random);
    ctx.clearRect(0, 0, SCENE_W, SCENE_H);
    drawSprite(ctx, f, CHAR_X, CHAR_Y, facing);
  }
  setInterval(render, 90);

  // Left alone, Buddy fidgets: looks around, then sits down after a while.
  function idleAnim(mood, t) {
    const quiet = (t - lastAct) / 1000;
    if (quiet > 180) return 'sit';
    if (quiet > 25 && Math.floor(t / 7000) % 4 === 1) return mood === 'cheerful' ? 'happy' : mood === 'sassy' ? 'sly' : 'curious';
    return 'idle';
  }

  function setAction(a, name) {
    anim = name || a;
    if (a === action) return;
    action = a;
    cv.classList.toggle('lean', a === 'peek' || a === 'turn_to_pointer');
    cv.classList.toggle('fade', a === 'retreat' || a === 'hide');
    cv.classList.toggle('sway', a === 'walk');
  }

  // ---- Buddy's text box -----------------------------------------------------
  function say(line) {
    if (!line) return;
    const p = $('said');
    p.textContent = line;
    p.classList.remove('new'); void p.offsetWidth; p.classList.add('new');
    saidAt = Date.now();
    stamp();
  }
  function stamp() {
    if (!saidAt) { $('when').textContent = ''; return; }
    const m = Math.floor((Date.now() - saidAt) / 60e3);
    $('when').textContent = m < 1 ? 'now' : m < 60 ? m + 'm ago' : Math.floor(m / 60) + 'h ago';
  }
  setInterval(stamp, 30e3);

  companion.onAct((d) => {
    const now = performance.now();
    until = now + (d.action === 'walk' ? 3000 : 4000);
    if (d.action === 'glitch') glitchUntil = now + 1300;
    lastAct = now;
    setAction(d.action, animFor(d.action, d.personality, d.event));
    say(d.line);
  });

  // ---- poking Buddy -------------------------------------------------------
  let clicks = 0, clickTimer = null;
  cv.addEventListener('click', (e) => {
    const r = cv.getBoundingClientRect();
    const x = (e.clientX - r.left) * SCENE_W / r.width, y = (e.clientY - r.top) * SCENE_H / r.height;
    if (x < CHAR_X || x > CHAR_X + W || y < CHAR_Y || y > CHAR_Y + H) return;
    clicks++;
    clearTimeout(clickTimer);
    clickTimer = setTimeout(() => { companion.homeClicked(clicks); clicks = 0; }, 450);
  });
  document.addEventListener('mousemove', (e) => {
    if (action !== 'turn_to_pointer') return;
    const r = cv.getBoundingClientRect();
    facing = e.clientX > r.left + r.width / 2;
  });

  // ---- sound: Buddy's voice and music ---------------------------------------
  const music = $('music');
  function applySound() {
    const snd = state.settings.sound;
    music.volume = snd.muted ? 0 : snd.music / 100;
    const track = state.music && state.music[0];
    if (track && !music.src.endsWith(encodeURI(track))) music.src = '../../assets/music/' + track;
    if (track && !snd.muted && snd.music > 0) music.play().catch(() => {});
    else music.pause();
  }
  const fx = window.CompanionVoiceFx;
  function playWav(bytes, volume, rate) {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
    const a = new Audio(url);
    a.volume = volume;
    a.preservesPitch = true;     // speed changes keep the pitch
    a.playbackRate = rate || 1;
    a.onended = () => URL.revokeObjectURL(url);
    a.play().catch(() => URL.revokeObjectURL(url));
  }
  // Pitch: resample the clip (lower and slower together), then the player
  // puts the speed back where the Speed slider wants it.
  async function shifted(bytes, plan) {
    const ctx = new AudioContext();
    try {
      const src = await ctx.decodeAudioData(new Uint8Array(bytes).buffer.slice(0));
      const len = Math.ceil(src.length / plan.resampleRate);
      const off = new OfflineAudioContext(src.numberOfChannels, len, src.sampleRate);
      const node = off.createBufferSource();
      node.buffer = src;
      node.playbackRate.value = plan.resampleRate;
      node.connect(off.destination);
      node.start();
      const out = await off.startRendering();
      const chans = [];
      for (let c = 0; c < out.numberOfChannels; c++) chans.push(out.getChannelData(c));
      return fx.encodeWav(chans, out.sampleRate);
    } finally { ctx.close(); }
  }
  companion.onVoice(async (bytes) => {
    const snd = state && state.settings.sound;
    if (!snd || snd.muted) return;
    const v = state.settings.voice;
    const plan = fx.playbackPlan(v.pitch, v.speed);
    if (plan.plain) return playWav(bytes, snd.voice / 100, 1);
    if (plan.resampleRate === 1) return playWav(bytes, snd.voice / 100, plan.playbackRate);
    try { playWav(await shifted(bytes, plan), snd.voice / 100, plan.playbackRate); }
    catch { playWav(bytes, snd.voice / 100, 1); } // odd audio: play it as it came
  });

  // ---- voice menu ---------------------------------------------------
  const vSel = $('voiceName');
  for (const name of fx.PRESET_VOICES) {
    const o = document.createElement('option');
    o.value = name; o.textContent = name ? name.replace('_', ' ') : 'default';
    vSel.appendChild(o);
  }
  Object.assign($('voicePitch'), { min: fx.PITCH.min, max: fx.PITCH.max, step: fx.PITCH.step });
  Object.assign($('voiceSpeed'), { min: fx.SPEED.min, max: fx.SPEED.max, step: fx.SPEED.step });
  const pitchText = (p) => (p > 0 ? '+' : '') + p;

  // ---- menu -------------------------------------------------------------
  function show(s) {
    state = s;
    const st = s.settings;
        $('status').textContent = st.paused ? 'paused' : s.snoozed ? 'hidden for now' : s.quiet ? 'quiet hours: sleeping' : 'awake';
    $('pause').textContent = st.paused ? 'Resume' : 'Pause';
    $('snooze').textContent = s.snoozed ? 'Unhide now' : 'Hide for 1 hour';
    $('personalityLabel').textContent = st.personality;
    $('personalitySlider').value = PERSONALITIES.indexOf(st.personality);
    $('desktop').checked = st.desktopMode;
    $('quiet').checked = st.quietHours.enabled;
    $('qStart').value = st.quietHours.start.padStart(5, '0');
    $('qEnd').value = st.quietHours.end.padStart(5, '0');
    [...$('scenes').children].forEach((b) => b.classList.toggle('on', b.dataset.scene === st.scene));
    $('mute').checked = st.sound.muted;
    $('voiceVol').value = st.sound.voice;
    $('musicVol').value = st.sound.music;
    $('voiceOn').checked = st.voice.enabled;
    vSel.value = st.voice.name;
    vSel.disabled = !!st.voice.ref;
    $('voiceRef').textContent = st.voice.ref ? st.voice.ref.split(/[\\/]/).pop() : 'none';
    $('voiceRef').title = st.voice.ref || '';
    $('clearVoice').disabled = !st.voice.ref;
    $('voicePitch').value = st.voice.pitch;
    $('pitchVal').textContent = pitchText(st.voice.pitch);
    $('voiceSpeed').value = st.voice.speed;
    $('speedVal').textContent = st.voice.speed.toFixed(2);
    renderBg();
    applySound();
    if (asleep() && !saidAt) $('said').textContent = 'zzz';
  }

  const set = (patch) => companion.setSettings(patch).then(show);
  $('personalitySlider').addEventListener('input', (e) => set({ personality: PERSONALITIES[Number(e.target.value)] }));
  $('desktop').addEventListener('change', (e) => set({ desktopMode: e.target.checked }));
  $('quiet').addEventListener('change', (e) => set({ quietHours: { enabled: e.target.checked } }));
  $('qStart').addEventListener('change', (e) => set({ quietHours: { start: e.target.value } }));
  $('qEnd').addEventListener('change', (e) => set({ quietHours: { end: e.target.value } }));
  $('scenes').addEventListener('click', (e) => { if (e.target.dataset.scene) set({ scene: e.target.dataset.scene }); });
  $('mute').addEventListener('change', (e) => set({ sound: { muted: e.target.checked } }));
  $('voiceVol').addEventListener('change', (e) => set({ sound: { voice: Number(e.target.value) } }));
  $('musicVol').addEventListener('input', (e) => { music.volume = state.settings.sound.muted ? 0 : e.target.value / 100; });
  $('musicVol').addEventListener('change', (e) => set({ sound: { music: Number(e.target.value) } }));
  $('voiceOn').addEventListener('change', (e) => set({ voice: { enabled: e.target.checked } }));
  vSel.addEventListener('change', (e) => set({ voice: { name: e.target.value } }));
  $('pickVoice').addEventListener('click', () => companion.pickVoiceFile().then(show));
  $('clearVoice').addEventListener('click', () => set({ voice: { clearRef: true } }));
  $('voicePitch').addEventListener('input', (e) => { $('pitchVal').textContent = pitchText(Number(e.target.value)); });
  $('voicePitch').addEventListener('change', (e) => set({ voice: { pitch: Number(e.target.value) } }));
  $('voiceSpeed').addEventListener('input', (e) => { $('speedVal').textContent = Number(e.target.value).toFixed(2); });
  $('voiceSpeed').addEventListener('change', (e) => set({ voice: { speed: Number(e.target.value) } }));
  $('tryVoice').addEventListener('click', () => companion.tryVoice());
  $('pause').addEventListener('click', () => companion.togglePause().then(show));
  $('snooze').addEventListener('click', () => {
    if (state && state.snoozed) set({ unsnooze: true });
    else companion.snooze();
    $('menu').classList.add('hidden');
  });
  $('toTray').addEventListener('click', () => { $('menu').classList.add('hidden'); companion.minimize(); });
  $('quit').addEventListener('click', () => companion.quit());
  $('menuBtn').addEventListener('click', () => $('menu').classList.toggle('hidden'));
  $('closeMenu').addEventListener('click', () => $('menu').classList.add('hidden'));
  // ---- chat box -----------------------------------------------------------
  const log = $('log');
  function addLine(who, text) {
    const p = document.createElement('p');
    p.className = who;
    p.textContent = text;
    log.appendChild(p);
    while (log.children.length > 60) log.removeChild(log.firstChild);
    log.scrollTop = log.scrollHeight;
    return p;
  }
  function openChat(open) {
    $('chat').classList.toggle('hidden', !open);
    document.querySelector('.msg').classList.toggle('hidden', open);
    $('chatBtn').classList.toggle('on', open);
    if (open) {
      $('menu').classList.add('hidden');
      if (!log.children.length) addLine('buddy', $('said').textContent && $('said').textContent !== '…' ? $('said').textContent : 'hi.');
      $('chatInput').focus();
    }
  }
  $('chatBtn').addEventListener('click', () => openChat($('chat').classList.contains('hidden')));
  $('closeChat').addEventListener('click', () => openChat(false));
  document.querySelector('.msg').addEventListener('click', () => openChat(true));
  let waiting = false;
  $('chatForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = $('chatInput').value.trim();
    if (!text || waiting) return;
    $('chatInput').value = '';
    addLine('you', text);
    waiting = true;
    const dots = addLine('buddy typing', '…');
    try {
      const r = await companion.chat(text);
      dots.remove();
      addLine('buddy', (r && r.line) || '…');
    } catch { dots.remove(); addLine('buddy', '…'); }
    waiting = false;
  });

  companion.onOpenSettings(() => $('menu').classList.remove('hidden'));
  companion.onState(show);
  companion.getState().then(show);
})();
