// Buddy main process: windows, tray, timers. Everything stays on this PC.
const { app, BrowserWindow, Tray, Menu, ipcMain, screen, powerMonitor, nativeImage, session, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const settingsLib = require('./settings');
const { Brain } = require('./brain');
const { makeProvider, isLoopback } = require('./model');
const { makeVoice } = require('./voice');
const { PERSONALITIES } = require('../shared/actions');
const fx = require('../shared/voicefx');

const ROOT = path.join(__dirname, '..', '..');
const TICK_MS = 30e3;              // how often the brain gets a chance to act
const AWAY_AFTER_S = 30 * 60;      // no input for 30 min = away (no ambient visits)
const OVERLAY = { w: 200, h: 130 };
const DESKTOP_ACTIONS = new Set(['peek', 'wave', 'glitch', 'walk', 'turn_to_pointer', 'idle']);

const SCENES = ['bedroom', 'hallway', 'field'];
const MUSIC_DIR = path.join(ROOT, 'assets/music');

let settings, settingsFile, brain, voice, home, overlay, tray;
let overlayShowing = false, overlayEdge = 'right';
let wasQuiet = false, wasSnoozed = false, awaySince = 0;

const isQuiet = () => settingsLib.isQuietTime(settings.quietHours, new Date());
const alive = (w) => w && !w.isDestroyed();
// Tracks dropped into assets/music (played on a loop, first one only for now).
function musicFiles() {
  try { return fs.readdirSync(MUSIC_DIR).filter((f) => /\.(mp3|ogg|wav|m4a|flac)$/i.test(f)).sort(); }
  catch { return []; }
}
const state = () => ({ settings, quiet: isQuiet(), snoozed: settings.snoozeUntil > Date.now(), music: musicFiles() });

function broadcast() {
  if (alive(home)) home.webContents.send('companion:state', state());
  refreshTray();
}

function update(patch) {
  settings = settingsLib.merge({ ...settings, ...patch });
  settingsLib.save(settingsFile, settings);
  brain.setProvider(makeProvider(settings.model));
  voice = makeVoice(settings.voice);
  if (settings.paused || settings.snoozeUntil > Date.now()) hideOverlay();
  broadcast();
}

// Only accept known keys and sane values from the settings panel.
function cleanPatch(p) {
  const out = {};
  if (PERSONALITIES.includes(p.personality)) out.personality = p.personality;
  if (typeof p.desktopMode === 'boolean') out.desktopMode = p.desktopMode;
  if (p.unsnooze === true) out.snoozeUntil = 0;
  if (p.quietHours) {
    const q = { ...settings.quietHours };
    if (typeof p.quietHours.enabled === 'boolean') q.enabled = p.quietHours.enabled;
    for (const k of ['start', 'end']) if (/^\d{1,2}:\d{2}$/.test(p.quietHours[k] || '')) q[k] = p.quietHours[k];
    out.quietHours = q;
  }
  if (SCENES.includes(p.scene)) out.scene = p.scene;
  if (p.sound) {
    const snd = { ...settings.sound };
    if (typeof p.sound.muted === 'boolean') snd.muted = p.sound.muted;
    for (const k of ['voice', 'music']) {
      const v = Number(p.sound[k]);
      if (p.sound[k] !== undefined && Number.isFinite(v)) snd[k] = Math.max(0, Math.min(100, Math.round(v)));
    }
    out.sound = snd;
  }
  if (p.voice) {
    const v = { ...settings.voice };
    if (typeof p.voice.enabled === 'boolean') v.enabled = p.voice.enabled;
    if (fx.PRESET_VOICES.includes(p.voice.name)) v.name = p.voice.name;
    if (p.voice.pitch !== undefined) v.pitch = fx.clampPitch(p.voice.pitch);
    if (p.voice.speed !== undefined) v.speed = fx.clampSpeed(p.voice.speed);
    if (p.voice.clearRef === true) v.ref = ''; // a new file only comes from the picker below
    out.voice = v;
  }
  if (p.model) {
    const m = { ...settings.model };
    if (typeof p.model.enabled === 'boolean') m.enabled = p.model.enabled;
    if (typeof p.model.url === 'string' && isLoopback(p.model.url)) m.url = p.model.url;
    out.model = m;
  }
  return out;
}

// ---- windows ---------------------------------------------------------------
const webPrefs = () => ({
  preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true,
});

function createHome() {
  home = new BrowserWindow({
    width: 300, height: 440, frame: false, transparent: true, resizable: false, maximizable: false,
    fullscreenable: false, show: false, title: 'Buddy',
    icon: path.join(ROOT, 'assets/icon.png'), webPreferences: { ...webPrefs(), backgroundThrottling: false },
  });
  home.loadFile(path.join(ROOT, 'src/renderer/home.html'));
  home.once('ready-to-show', () => home.show());
  home.on('close', (e) => { if (!app.isQuitting) { e.preventDefault(); home.hide(); } });
}

function createOverlay() {
  overlay = new BrowserWindow({
    width: OVERLAY.w, height: OVERLAY.h, transparent: true, frame: false, resizable: false, movable: false,
    alwaysOnTop: true, skipTaskbar: true, focusable: false, hasShadow: false, show: false,
    webPreferences: webPrefs(),
  });
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.setIgnoreMouseEvents(true, { forward: true }); // clicks pass through except on Buddy
  overlay.loadFile(path.join(ROOT, 'src/renderer/overlay.html'));
}

function placeOverlay(edge) {
  const wa = screen.getPrimaryDisplay().workArea;
  const along = 0.25 + Math.random() * 0.5;
  let x, y;
  if (edge === 'left') { x = wa.x; y = wa.y + Math.round((wa.height - OVERLAY.h) * along); }
  else if (edge === 'right') { x = wa.x + wa.width - OVERLAY.w; y = wa.y + Math.round((wa.height - OVERLAY.h) * along); }
  else { x = wa.x + Math.round((wa.width - OVERLAY.w) * along); y = wa.y + wa.height - OVERLAY.h; }
  overlay.setBounds({ x, y, width: OVERLAY.w, height: OVERLAY.h });
}

function hideOverlay() {
  if (!alive(overlay)) return;
  overlay.setIgnoreMouseEvents(true, { forward: true });
  overlay.hide();
  overlayShowing = false;
}

// ---- acting on a decision -------------------------------------------------
// origin: 'home' (clicked in the room), 'overlay' (clicked on the desktop), 'ambient'
function act(decision, origin) {
  if (!decision || decision.action === 'none') return;
  decision = { ...decision, personality: settings.personality };
  const homeVisible = alive(home) && home.isVisible() && !home.isMinimized();
  if (alive(home)) home.webContents.send('companion:act', decision);
  speak(decision.line);
  if (origin === 'home' || !settings.desktopMode || !alive(overlay)) return;

  if (origin === 'overlay' || overlayShowing) {
    overlay.webContents.send('overlay:play', { ...decision, edge: overlayEdge });
    return;
  }
  // On their own, Buddy stays in the room while it's open, and peeks from the edges when it's closed.
  if (homeVisible || !DESKTOP_ACTIONS.has(decision.action)) return;
  overlayEdge = ['left', 'right', 'bottom'][Math.floor(Math.random() * 3)];
  placeOverlay(overlayEdge);
  overlayShowing = true;
  overlay.showInactive(); // never steals focus
  overlay.webContents.send('overlay:play', { ...decision, edge: overlayEdge });
}

async function speak(line) {
  if (!line || settings.sound.muted || settings.sound.voice === 0 || !alive(home)) return;
  const audio = await voice.speak(line);
  if (audio && alive(home)) home.webContents.send('companion:voice', audio);
}

async function fire(evt, origin = 'ambient') {
  try { act(await brain.onEvent(evt), origin); }
  catch (err) { console.error('brain error', err); }
}

function tick() {
  const now = Date.now();
  const quiet = isQuiet();
  const snoozed = settings.snoozeUntil > now;
  if (wasQuiet !== quiet || wasSnoozed !== snoozed) broadcast();
  if (wasQuiet && !quiet) fire({ type: 'quiet_ended' });
  if (wasSnoozed && !snoozed) { update({ snoozeUntil: 0 }); fire({ type: 'snooze_ended' }); }
  wasQuiet = quiet; wasSnoozed = snoozed;

  const idleS = powerMonitor.getSystemIdleTime();
  if (idleS >= AWAY_AFTER_S) { if (!awaySince) awaySince = now - idleS * 1000; return; }
  if (awaySince) {
    const hours = (now - awaySince) / 3600e3;
    awaySince = 0;
    if (hours >= 1) return fire({ type: 'returned', hours: Math.floor(hours) });
  }
  fire({ type: 'tick' });
}

// ---- tray -----------------------------------------------------------------
function showHome() {
  if (!alive(home)) createHome();
  home.show(); home.focus();
  fire({ type: 'shown' }, 'home');
}

function hideForAnHour() {
  fire({ type: 'hidden' }); // Buddy says bye and retreats, no pushback
  setTimeout(() => update({ snoozeUntil: Date.now() + 3600e3 }), 1500);
}

function refreshTray() {
  if (!tray) return;
  const snoozed = settings.snoozeUntil > Date.now();
  tray.setToolTip(`Buddy · ${settings.personality}${settings.paused ? ' · paused' : ''}${snoozed ? ' · hidden' : ''}${isQuiet() ? ' · quiet hours' : ''}`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show Buddy', click: showHome },
    { label: 'Pause', type: 'checkbox', checked: settings.paused, click: () => update({ paused: !settings.paused }) },
    snoozed ? { label: 'Unhide now', click: () => update({ snoozeUntil: 0 }) }
      : { label: 'Hide for 1 hour', click: hideForAnHour },
    { label: 'Settings…', click: () => { showHome(); home.webContents.send('companion:open-settings'); } },
    { type: 'separator' },
    { label: 'Exit', click: () => { app.isQuitting = true; app.quit(); } },
  ]));
}

function createTray() {
  const img = nativeImage.createFromPath(path.join(ROOT, 'assets/tray.png'));
  tray = new Tray(img);
  tray.on('click', showHome);
  refreshTray();
}

// ---- ipc ------------------------------------------------------------------
ipcMain.handle('companion:get-state', () => state());
ipcMain.handle('companion:set-settings', (_e, patch) => { update(cleanPatch(patch || {})); return state(); });
// Custom voice: the file picker is the only way a path gets into settings.
ipcMain.handle('companion:pick-voice-file', async () => {
  const res = await dialog.showOpenDialog(alive(home) ? home : undefined, {
    title: 'Pick a voice clip for Buddy',
    properties: ['openFile'],
    filters: [{ name: 'Voice clip', extensions: fx.VOICE_FILE_TYPES }],
  });
  const file = !res.canceled && res.filePaths && res.filePaths[0];
  if (file && fx.isVoiceFile(file)) update({ voice: { ...settings.voice, ref: file } });
  return state();
});
ipcMain.handle('companion:toggle-pause', () => { update({ paused: !settings.paused }); return state(); });
ipcMain.on('companion:try-voice', () => speak("it's late. sleep soon, okay? i want you rested."));
ipcMain.on('companion:minimize', () => alive(home) && home.hide());
ipcMain.on('companion:snooze', hideForAnHour);
ipcMain.on('companion:quit', () => { app.isQuitting = true; app.quit(); });
// The chat box: one typed message in, Buddy's reply out (acted out too).
ipcMain.handle('companion:chat', async (_e, text) => {
  const clean = String(text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 300);
  if (!clean || !brain) return null;
  const reply = await brain.chat(clean);
  act(reply, 'home');
  return reply;
});
ipcMain.on('companion:home-clicked', (_e, count) => fire({ type: 'clicked', count: Number(count) || 1 }, 'home'));
ipcMain.on('overlay:interactive', (_e, on) => alive(overlay) && overlay.setIgnoreMouseEvents(!on, { forward: true }));
ipcMain.on('overlay:clicked', (_e, count) => fire({ type: 'clicked', count: Number(count) || 1 }, 'overlay'));
ipcMain.on('overlay:pointer-near', () => fire({ type: 'pointer_near' }, 'overlay'));
ipcMain.on('overlay:done', hideOverlay);

// ---- start ----------------------------------------------------------------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showHome);
  app.whenReady().then(() => {
    // Local only: block every network request that isn't a local file or this PC.
    session.defaultSession.webRequest.onBeforeRequest((d, cb) => {
      const ok = d.url.startsWith('file:') || d.url.startsWith('devtools:') || isLoopback(d.url);
      cb({ cancel: !ok });
    });
    settingsFile = path.join(app.getPath('userData'), 'settings.json');
    settings = settingsLib.load(settingsFile);
    const lines = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/lines.json'), 'utf8'));
    voice = makeVoice(settings.voice);
    let chatLines = {};
    try { chatLines = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/chat.json'), 'utf8')); } catch { /* chat falls back to idle lines */ }
    brain = new Brain({ lines, chatLines, provider: makeProvider(settings.model), getSettings: () => settings, isQuiet: () => isQuiet() });
    wasQuiet = isQuiet(); wasSnoozed = settings.snoozeUntil > Date.now();
    createHome();
    createOverlay();
    createTray();
    setTimeout(() => fire({ type: 'app_started' }), 2500);
    setInterval(tick, TICK_MS);
  });
  app.on('window-all-closed', () => {}); // keep living in the tray
}
