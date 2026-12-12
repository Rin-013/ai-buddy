// The only bridge between Buddy's windows and the main process.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('companion', {
  // home window
  getState: () => ipcRenderer.invoke('companion:get-state'),
  setSettings: (patch) => ipcRenderer.invoke('companion:set-settings', patch),
  pickVoiceFile: () => ipcRenderer.invoke('companion:pick-voice-file'),
  tryVoice: () => ipcRenderer.send('companion:try-voice'),
  togglePause: () => ipcRenderer.invoke('companion:toggle-pause'),
  minimize: () => ipcRenderer.send('companion:minimize'),
  snooze: () => ipcRenderer.send('companion:snooze'),
  quit: () => ipcRenderer.send('companion:quit'),
  homeClicked: (count) => ipcRenderer.send('companion:home-clicked', count),
  chat: (text) => ipcRenderer.invoke('companion:chat', text),
  onState: (fn) => ipcRenderer.on('companion:state', (_e, s) => fn(s)),
  onAct: (fn) => ipcRenderer.on('companion:act', (_e, d) => fn(d)),
  onVoice: (fn) => ipcRenderer.on('companion:voice', (_e, bytes) => fn(bytes)),
  onOpenSettings: (fn) => ipcRenderer.on('companion:open-settings', () => fn()),
  // desktop overlay
  onPlay: (fn) => ipcRenderer.on('overlay:play', (_e, d) => fn(d)),
  setInteractive: (on) => ipcRenderer.send('overlay:interactive', !!on),
  overlayClicked: (count) => ipcRenderer.send('overlay:clicked', count),
  pointerNear: () => ipcRenderer.send('overlay:pointer-near'),
  overlayDone: () => ipcRenderer.send('overlay:done'),
});
