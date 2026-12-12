// Buddy's action allowlist, personalities and reply parser.
// Shared by the main process, the renderer and the tests.
(function (root) {
  const BASE_ACTIONS = ['peek', 'hide', 'idle', 'walk', 'turn_to_pointer',
    'react_to_click', 'wave', 'retreat', 'none'];
  const CHAOS_ACTIONS = [...BASE_ACTIONS, 'glitch'];
  // The personalities the menu offers, in slider order.
  const PERSONALITIES = ['cozy', 'cheerful', 'shy', 'sassy', 'chaotic'];
  // Only chaotic may use the glitch effect.
  const CHAOS_PERSONALITIES = ['chaotic'];
  const MAX_WORDS = 16;

  function allowedActions(personality) {
    return CHAOS_PERSONALITIES.includes(personality) ? CHAOS_ACTIONS : BASE_ACTIONS;
  }

  // Parse "[action] line". Returns {action, line} or null when the tag is
  // unknown for this personality, missing, or the line is too long.
  function parseReply(text, personality) {
    const m = /^\s*\[([a-z_]+)\]\s*([^\n]*)/.exec(text || '');
    if (!m) return null;
    const action = m[1];
    const line = m[2].trim();
    if (!allowedActions(personality).includes(action)) return null;
    if (line.split(/\s+/).filter(Boolean).length > MAX_WORDS) return null;
    return { action, line };
  }

  function timeBucket(date) {
    const h = date.getHours();
    if (h >= 5 && h < 12) return 'morning';
    if (h >= 12 && h < 17) return 'afternoon';
    if (h >= 17 && h < 22) return 'evening';
    return 'late night';
  }

  // The system prompt a local model gets with every message.
  function systemPrompt(personality, bucket) {
    return 'You are Buddy, a small, friendly desktop companion. ' +
      'Answer with one action tag and at most one short line.\n' +
      'Actions: ' + allowedActions(personality).join(', ') + '\n' +
      'personality: ' + personality + '\n' +
      'time: ' + bucket;
  }

  const api = { BASE_ACTIONS, CHAOS_ACTIONS, PERSONALITIES, CHAOS_PERSONALITIES, MAX_WORDS,
    allowedActions, parseReply, timeBucket, systemPrompt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CompanionActions = api;
})(this);
