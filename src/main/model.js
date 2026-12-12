// Where the local model plugs in.
//
// A provider has two methods, both -> Promise<string|null>:
//   reply({ event, personality, bucket })            an app event ("[event] clicked")
//   chat({ text, history, personality, bucket })     something the user typed
// It returns the model's raw text ("[peek] still here.") or null. The brain
// checks every reply against the action allowlist and falls back to the
// scripted pool, so a provider can never make Buddy do something off-list.
//
// LocalModelProvider talks to llama.cpp's llama-server (OpenAI-style
// /v1/chat/completions) running a GGUF model on this PC. It refuses
// any address that is not this machine, so nothing leaves the PC.
const { systemPrompt } = require('../shared/actions');

class NullProvider {
  async reply() { return null; }
  async chat() { return null; }
}

function isLoopback(url) {
  try {
    const { hostname } = new URL(url);
    return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]';
  } catch { return false; }
}

class LocalModelProvider {
  constructor({ url, timeoutMs = 3000, fetchImpl = globalThis.fetch }) {
    if (!isLoopback(url)) throw new Error('Buddy only talks to a model on this PC (127.0.0.1)');
    this.url = url.replace(/\/+$/, '');
    this.timeoutMs = timeoutMs;
    this.fetch = fetchImpl;
  }

  reply({ event, personality, bucket }) {
    return this.complete([
      { role: 'system', content: systemPrompt(personality, bucket) },
      { role: 'user', content: '[event] ' + event },
    ], this.timeoutMs);
  }

  // history: earlier turns as [{ role: 'user'|'assistant', content }], oldest first.
  chat({ text, history = [], personality, bucket }) {
    return this.complete([
      { role: 'system', content: systemPrompt(personality, bucket) },
      ...history.slice(-8),
      { role: 'user', content: text },
    ], this.timeoutMs * 2);
  }

  async complete(messages, timeoutMs) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await this.fetch(this.url + '/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify({ messages, max_tokens: 40, temperature: 0.8 }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      return (data.choices && data.choices[0] && data.choices[0].message.content) || null;
    } catch {
      return null; // server not running, slow, or bad output: use scripted lines
    } finally {
      clearTimeout(timer);
    }
  }
}

function makeProvider(modelSettings) {
  if (modelSettings && modelSettings.enabled && isLoopback(modelSettings.url)) {
    return new LocalModelProvider({ url: modelSettings.url });
  }
  return new NullProvider();
}

module.exports = { NullProvider, LocalModelProvider, makeProvider, isLoopback };
