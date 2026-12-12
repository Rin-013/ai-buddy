// Placeholder pixel art for the default companion and their backgrounds.
//
// Buddy, the default character: a small round creature with a big soft
// head, a little antenna, and a cozy blue hoodie with sleeve paws.
// Frames are 24 x 30: a body drawn as a left half and mirrored, a face
// layer for the eyes and mouth (their expressions), then a pose that moves
// rows around. Animations are short loops of pose + face. Swap the grids
// for real art at the same size.
// Key: '.' clear, '#' outline and eyes, 's' antenna, 'b' head and paws,
//      'r' eye glow / accent, 'h' hoodie, 'p' hoodie seam, 'c' feet,
//      'd' head shading, 'k' blush, 't' tears.
//
// Scenes are drawn in code at 75 x 110 and scaled up 4x. Each has a
// window or sky that follows the time of day: dawn, day, sunset, night.
(function (root) {
  const PALETTE = {
    hair: '#26213a', sheen: '#6e64a0', bone: '#ece7f4', red: '#ff7aa2',
    hoodie: '#4f7cc4', pocket: '#3d64a6', legs: '#26213a',
    shade: '#cbc3dc', blush: '#f4a3b8', tear: '#7fb8e0',
  };
  const W = 24, H = 30;
  const SCENE_W = 75, SCENE_H = 110, FLOOR_Y = 80;
  const CHAR_X = Math.round((SCENE_W - W) / 2), CHAR_Y = FLOOR_Y - H;

  // Body: a big round head on a small hoodie, paws at the sides.
  const HALF = [
    '...........r', //  0 antenna tip
    '...........s', //  1 antenna
    '......######', //  2 top of the head
    '....##bbbbbb', //  3
    '...#bbbbbbbb', //  4
    '..#bbbbbbbbb', //  5
    '..#bbbbbbbbb', //  6 eyes (the face layer draws them)
    '.#bbbbbbbbbb', //  7
    '.#bbbbbbbbbb', //  8
    '.#bbbbbbbbbb', //  9
    '.#bbbbbbbbbb', // 10 cheeks
    '.#bbbbbbbbbb', // 11
    '..#bbbbbbbbb', // 12
    '..#bbbbbbbbb', // 13 mouth (the face layer draws it)
    '...#bbbbbbbb', // 14
    '....##bbbbbb', // 15
    '......######', // 16 chin
    '.....#hhhhhh', // 17 hoodie
    '....#hhhhhhh', // 18
    '...#hhhhhhhh', // 19
    '...#hhhhhhhh', // 20
    '..#hhhpppppp', // 21 belly pocket
    '..#bbhphhhhh', // 22 sleeve paws
    '..#bbhphhhhh', // 23
    '...#hhpppppp', // 24
    '...#hhhhhhhh', // 25
    '....#hhhhhhh', // 26
    '.....#######', // 27 hem
    '......cc....', // 28 feet
    '.....ccc....', // 29
  ];
  const mirror = (half) => half.map((r) => r + r.split('').reverse().join(''));
  const patchHalf = (rows) => mirror(HALF.map((r, i) => (rows[i] !== undefined ? rows[i] : r)));
  const BASE = mirror(HALF);
  const BLANK = '.'.repeat(W);
  const setPx = (frame, pts) => frame.map((row, r) => row.split('').map((ch, c) => {
    const hit = pts.find(([pr, pc]) => pr === r && pc === c);
    return hit ? hit[2] : ch;
  }).join(''));
  const shiftY = (frame, dy) => (dy < 0 ? [...frame.slice(-dy), ...Array(-dy).fill(BLANK)]
    : [...Array(dy).fill(BLANK), ...frame.slice(0, H - dy)]);
  const shiftRows = (frame, from, to, dx) => frame.map((row, r) => {
    if (r < from || r > to || !dx) return row;
    return dx > 0 ? '.'.repeat(dx) + row.slice(0, W - dx) : row.slice(-dx) + '.'.repeat(-dx);
  });
  // Rebuild a frame from chosen source rows, padding the top.
  const pick = (frame, rows) => [...Array(H - rows.length).fill(BLANK), ...rows.map((i) => frame[i])];

  // ---- faces --------------------------------------------------------------
  // Each face sets: eyes (left eye 3 px wide at columns 7-9, rows 5-9; the
  // right eye mirrors it unless given), brows (left side [row, col] in head
  // shade, mirrored), a mouth, and extras: blush and tears.
  // The mouth sits on the lower face, rows 13-15.
  const MOUTHS = {
    rest: [[14, 10], [14, 11], [14, 12], [14, 13]],
    small: [[14, 11], [14, 12]],
    smile: [[14, 10], [14, 11], [14, 12], [14, 13], [13, 9], [13, 14]],
    grin: [[14, 10], [14, 11], [14, 12], [14, 13], [13, 9], [13, 14], [15, 11], [15, 12]],
    frown: [[13, 10], [13, 11], [13, 12], [13, 13], [14, 9], [14, 14]],
    o: [[13, 11], [13, 12], [14, 11], [14, 12]],
    smirk: [[14, 10], [14, 11], [14, 12], [13, 13], [13, 14]],
    teeth: [[13, 9], [13, 11], [13, 12], [13, 14], [14, 9], [14, 10], [14, 11], [14, 12], [14, 13], [14, 14],
      [15, 11], [15, 12]],
    wobble: [[13, 10], [14, 11], [13, 12], [14, 13], [14, 9]],
  };
  const FACES = {
    neutral:  { eyes: { 6: '###', 7: '#r#', 8: '###' } },
    blink:    { eyes: { 6: 'bbb', 7: '###', 8: 'bbb' } },
    closed:   { eyes: { 6: 'bbb', 7: 'bbb', 8: '###' }, mouth: 'small' },
    happy:    { eyes: { 6: 'b#b', 7: '#b#', 8: 'bbb' }, mouth: 'grin', blush: true, brows: [[5, 8]] },
    curious:  { eyes: { 5: '###', 6: '#r#', 7: '###', 8: 'bbb' }, mouth: 'o',
      brows: [[4, 7], [4, 8], [4, 9]], browsRight: [] },
    sly:      { eyes: { 6: 'bbb', 7: '###', 8: 'rr#' }, right: { 6: 'bbb', 7: '###', 8: 'rr#' },
      mouth: 'smirk', brows: [[5, 8], [5, 9]] },
    sad:      { eyes: { 6: 'bb#', 7: '#r#', 8: '###' }, mouth: 'frown', tears: true,
      brows: [[5, 7], [5, 8], [4, 9]] },
    startled: { eyes: { 5: '###', 6: '###', 7: '#r#', 8: '###' }, mouth: 'o', brows: [[3, 8], [4, 7], [4, 9]] },
    stare:    { eyes: { 6: '#r#', 7: 'rrr', 8: '#r#' }, mouth: 'small',
      brows: [[5, 6], [5, 10]] },
    hearts:   { eyes: { 6: 'rbr', 7: 'rrr', 8: 'brb' }, mouth: 'grin', blush: true },
    glitch:   { eyes: { 6: 'r#r', 7: '#r#', 8: 'r#r' }, right: { 5: '###', 6: '#rr', 7: '#rr', 8: '###' },
      mouth: 'wobble' },
  };
  const flipC = (c) => W - 1 - c;
  // Always on the head: soft shading along the lower edge.
  const TEXTURE = [[12, 3], [13, 3], [14, 4], [15, 6], [15, 7], [12, 20], [13, 20], [14, 19], [15, 17], [15, 16]];
  function face(frame, name) {
    const f = FACES[name] || FACES.neutral;
    const right = f.right || Object.fromEntries(Object.entries(f.eyes).map(([k, v]) => [k, v.split('').reverse().join('')]));
    const px = [];
    // Shade only where the head is, so poses with paws over it stay clean.
    const shade = (r, c, ch) => { if (frame[r] && frame[r][c] === 'b') px.push([r, c, ch]); };
    TEXTURE.forEach(([r, c]) => shade(r, c, 'd'));
    let out = frame.map((row, r) => {
      let o = row;
      if (f.eyes[r]) o = o.slice(0, 7) + f.eyes[r] + o.slice(10);
      if (right[r]) o = o.slice(0, 14) + right[r] + o.slice(17);
      return o;
    });
    out = setPx(out, px.filter(([r, c]) => out[r][c] === 'b'));
    const extra = [];
    (f.brows || []).forEach(([r, c]) => extra.push([r, c, 'd']));
    (f.browsRight || f.brows || []).forEach(([r, c]) => extra.push([r, flipC(c), 'd']));
    if (f.blush) [[10, 6], [10, 7], [10, 16], [10, 17]].forEach(([r, c]) => extra.push([r, c, 'k']));
    if (f.tears) [[9, 7], [10, 7], [11, 7], [9, 16], [10, 16], [11, 16]].forEach(([r, c]) => extra.push([r, c, 't']));
    MOUTHS[f.mouth || 'rest'].forEach(([r, c]) => extra.push([r, c, '#']));
    return setPx(out, extra);
  }

  // ---- poses --------------------------------------------------------------
  // A pose is a body (half-grid patch), whether the face shows, then moves.
  const LEGS_A = { 28: '.....cc.....', 29: '....ccc.....' };
  const LEGS_B = { 28: '.......cc...', 29: '.......ccc..' };
  // Hiding: paws pulled up over the eyes.
  const PAWS_OVER_FACE = { 5: '..#bbbbhhhhb', 6: '..#bbbhhhhhh', 7: '.#bbbbhhbbhh', 8: '.#bbbbhhhhhh',
    22: '..#hhhphhhhh', 23: '..#hhhphhhhh' };
  const PAWS_OVER_FACE_TIGHT = { ...PAWS_OVER_FACE, 7: '.#bbbbhhhhhh', 9: '.#bbbbbhhhhb' };
  const FLOAT_HEM = { 27: '.....#hhhhh#', 28: '......#hhh#.', 29: '............' };
  // From behind: the back of the head is shaded.
  const back = (frame) => frame.map((row, r) => (r <= 15 ? row.replace(/[br]/g, 'd') : row));
  // Right sleeve raised: the arm runs up beside the head, paw waggles.
  const waveArm = (up) => (frame) => setPx(frame, [[22, 19, 'h'], [23, 19, 'h'], [22, 20, 'h'], [22, 21, 'h'], [23, 20, 'h'],
    [19, 21, 'h'], [18, 22, 'h'], [17, 22, 'h'], [16, 23, 'h'], [15, 23, 'h'], [14, 23, 'h'],
    [17, 23, 'h'], [16, 22, 'h'],
    ...(up ? [[12, 23, 'b'], [13, 23, 'b'], [12, 22, 'b'], [13, 22, 'b']]
      : [[13, 23, 'b'], [13, 22, 'b'], [12, 23, 'b'], [14, 22, 'b']])]);
  const POSES = {
    stand: { },
    breathe: { move: (f) => [BLANK, ...f.slice(0, 17), ...f.slice(18)] },
    tilt: { move: (f) => shiftRows(f, 0, 8, 1) },
    lean: { move: (f) => shiftRows(shiftRows(f, 0, 15, 1), 0, 21, 1) },
    jump: { move: (f) => shiftY(f, -2) },
    walkA: { body: LEGS_A },
    walkB: { body: LEGS_B },
    backA: { body: LEGS_A, faceless: true, move: back },
    backB: { body: LEGS_B, faceless: true, move: back },
    waveA: { move: waveArm(true) },
    waveB: { move: waveArm(false) },
    hide: { body: PAWS_OVER_FACE, faceless: true },
    hideDark: { body: PAWS_OVER_FACE_TIGHT, faceless: true },
    // Sitting: the hoodie pools on the floor, toes poke out in front.
    sit: { move: (f) => {
      const g = pick(f, [...Array(18).keys(), 20, 21, 22, 23, 24, 25]);
      return [...g.slice(2), ...mirror(['..#hhhhhhhhh', '...####cc###'])];
    } },
    crouch: { move: (f) => pick(f, [...Array(18).keys(), 20, 21, 22, 23, 26, 27, 28, 29]) },
    floatA: { body: FLOAT_HEM, move: (f) => shiftY(f, -2) },
    floatB: { body: FLOAT_HEM, move: (f) => shiftY(f, -3) },
  };
  function frame(poseName, faceName) {
    const p = POSES[poseName] || POSES.stand;
    let f = p.body ? patchHalf(p.body) : BASE;
    if (!p.faceless) f = face(f, faceName || 'neutral');
    if (p.move) f = p.move(f);
    return f;
  }

  // ---- animations -----------------------------------------------------------
  // Each animation is a short loop of [pose, face] frames (about 500 ms each).
  const ANIM_SPECS = {
    idle: [['stand', 'neutral'], ['stand', 'neutral'], ['breathe', 'neutral'], ['breathe', 'neutral']],
    blink: [['stand', 'blink']],
    sit: [['sit', 'neutral'], ['sit', 'neutral'], ['sit', 'blink'], ['sit', 'neutral']],
    sleep: [['sit', 'closed']],
    curious: [['tilt', 'curious'], ['tilt', 'curious'], ['stand', 'curious']],
    walk: [['walkA', 'neutral'], ['walkB', 'neutral']],
    retreat: [['backA'], ['backB']],
    peek: [['lean', 'curious'], ['lean', 'neutral']],
    sly: [['lean', 'sly'], ['lean', 'sly'], ['tilt', 'sly']],
    lovestruck: [['lean', 'hearts'], ['tilt', 'hearts']],
    stare: [['stand', 'stare'], ['stand', 'stare'], ['breathe', 'stare']],
    startled: [['jump', 'startled'], ['stand', 'startled']],
    happy: [['jump', 'happy'], ['stand', 'happy']],
    sad: [['stand', 'sad'], ['breathe', 'sad']],
    hearts: [['stand', 'hearts'], ['breathe', 'hearts']],
    wave: [['waveA', 'happy'], ['waveB', 'happy']],
    hide: [['hide'], ['hideDark']],
    crouch: [['crouch', 'curious'], ['crouch', 'neutral']],
    float: [['floatA', 'stare'], ['floatB', 'stare'], ['floatB', 'stare'], ['floatA', 'stare']],
    glitch: [['stand', 'glitch'], ['jump', 'glitch']],
  };
  const SPRITES = Object.fromEntries(Object.entries(ANIM_SPECS)
    .map(([k, frames]) => [k, frames.map(([p, fc]) => frame(p, fc))]));

  // Which animation fits an action, by personality and what just happened.
  const MOODS = ['cozy', 'cheerful', 'shy', 'sassy', 'chaotic'];
  function animFor(action, personality, event) {
    const n = Math.max(0, MOODS.indexOf(personality));
    const ev = event || '';
    if (ev.startsWith('hidden by user')) return 'sad';
    if (ev.startsWith('returned') || ev === 'snooze ended' || ev === 'quiet hours ended') {
      if (action === 'wave') return 'wave';
      return n === 1 ? 'hearts' : 'happy';
    }
    switch (action) {
      case 'peek': return ['peek', 'peek', 'peek', 'sly', 'sly'][n];
      case 'turn_to_pointer': return ['curious', 'happy', 'curious', 'sly', 'curious'][n];
      case 'react_to_click':
        if (/times fast/.test(ev)) return n === 4 ? 'glitch' : 'startled';
        return ['happy', 'hearts', 'startled', 'sly', 'happy'][n];
      case 'wave': return 'wave';
      case 'walk': return 'walk';
      case 'retreat': return 'retreat';
      case 'hide': return n === 2 ? 'crouch' : 'hide';
      case 'glitch': return 'glitch';
      case 'sleep': return 'sleep';
      default: return 'idle';
    }
  }
  // Kept for older callers: action -> animation for the cozy personality.
  const ACTION_SPRITE = Object.fromEntries(['idle', 'walk', 'peek', 'hide', 'wave', 'react_to_click',
    'turn_to_pointer', 'retreat', 'glitch', 'none', 'sleep'].map((a) => [a, animFor(a, 'cozy')]));
  const COLORS = { '#': PALETTE.hair, s: PALETTE.sheen, b: PALETTE.bone, r: PALETTE.red,
    h: PALETTE.hoodie, p: PALETTE.pocket, c: PALETTE.legs,
    d: PALETTE.shade, k: PALETTE.blush, t: PALETTE.tear };

  function drawSprite(ctx, frame, x, y, flip) {
    for (let r = 0; r < frame.length; r++) {
      for (let c = 0; c < frame[r].length; c++) {
        const col = COLORS[frame[r][flip ? frame[r].length - 1 - c : c]];
        if (!col) continue;
        ctx.fillStyle = col;
        ctx.fillRect(x + c, y + r, 1, 1);
      }
    }
  }

  // Glitch: rows slip sideways, a few pixels flip. Works on any frame.
  function glitchFrame(frame, rng) {
    const chars = ['#', 'b', '.', 'r', 's', 'h', 'p'];
    return frame.map((row) => {
      let out = row;
      if (rng() < 0.3) {
        const k = Math.floor(rng() * 7) - 3;
        out = k > 0 ? '.'.repeat(k) + out.slice(0, W - k) : out.slice(-k) + '.'.repeat(-k);
      }
      return out.split('').map((ch) => (rng() < 0.04 ? chars[Math.floor(rng() * chars.length)] : ch)).join('');
    });
  }

  // ---- time of day --------------------------------------------------------
  const PHASES = ['dawn', 'day', 'sunset', 'night'];
  function phaseAt(date) {
    const h = date.getHours() + date.getMinutes() / 60;
    if (h >= 5 && h < 8) return 'dawn';
    if (h >= 8 && h < 17) return 'day';
    if (h >= 17 && h < 20) return 'sunset';
    return 'night';
  }
  const SKIES = {
    dawn: ['#2a2c48', '#4f4566', '#8a5f73', '#c98f86', '#e4b58f'],
    day: ['#4f7393', '#6688a6', '#7f9db8', '#9bb3c8', '#b7c8d4'],
    sunset: ['#231d3a', '#4a2a4c', '#83394e', '#bb5a45', '#df8a4a'],
    night: ['#05060c', '#080a14', '#0c101d', '#111727', '#161d30'],
  };
  // Indoor light: walls and floors are darker at night, warmer at sunset.
  const ROOM = {
    dawn: { wall: '#211f27', floor: '#17161c', trim: '#2e2b35', dark: '#121117' },
    day: { wall: '#2b2e2c', floor: '#1e201f', trim: '#3a3e3b', dark: '#161817' },
    sunset: { wall: '#2b2124', floor: '#1d1719', trim: '#3a2c30', dark: '#151012' },
    night: { wall: '#121413', floor: '#0b0c0c', trim: '#1c1f1d', dark: '#070808' },
  };
  const BAYER = [[0.125, 0.625], [0.875, 0.375]];

  function painter(ctx) {
    const R = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
    const line = (x0, y0, x1, y1, c) => {
      const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) || 1;
      for (let i = 0; i <= n; i++) R(Math.round(x0 + (x1 - x0) * i / n), Math.round(y0 + (y1 - y0) * i / n), 1, 1, c);
    };
    return { R, line };
  }

  // Sky with dithered bands, sun or moon, stars at night, a few clouds by day.
  function drawSky(ctx, x0, y0, w, h, phase, t) {
    const { R } = painter(ctx);
    const bands = SKIES[phase];
    for (let j = 0; j < h; j++) {
      const f = (j / Math.max(1, h - 1)) * (bands.length - 1);
      const i = Math.min(bands.length - 2, Math.floor(f));
      const frac = f - i;
      for (let k = 0; k < w; k++) R(x0 + k, y0 + j, 1, 1, frac > BAYER[j & 1][k & 1] ? bands[i + 1] : bands[i]);
    }
    const disc = (cx, cy, r, c) => {
      for (let j = -r; j <= r; j++) for (let k = -r; k <= r; k++) {
        const px = cx + k, py = cy + j;
        if (k * k + j * j <= r * r + r && px >= x0 && px < x0 + w && py >= y0 && py < y0 + h) R(px, py, 1, 1, c);
      }
    };
    if (phase === 'night') {
      let seed = 1471;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let s = 0; s < Math.floor(w * h / 45); s++) {
        const sx = x0 + Math.floor(rnd() * w), sy = y0 + Math.floor(rnd() * h * 0.8);
        const twinkle = Math.floor((t || 0) / 60000 + s) % 5 === 0;
        R(sx, sy, 1, 1, twinkle ? '#4a5270' : '#a9adbd');
      }
      disc(x0 + Math.floor(w * 0.72), y0 + Math.floor(h * 0.22), 3, '#d9d5c4');
      disc(x0 + Math.floor(w * 0.72) + 2, y0 + Math.floor(h * 0.22) - 1, 3, bands[0]); // crescent
    } else if (phase === 'day') {
      disc(x0 + Math.floor(w * 0.75), y0 + Math.floor(h * 0.2), 2, '#eee9d6');
    } else if (phase === 'dawn') {
      disc(x0 + Math.floor(w * 0.25), y0 + h - 2, 4, '#f1cf9c');
    } else {
      disc(x0 + Math.floor(w * 0.6), y0 + h - 1, 5, '#f0a057');
    }
    if (phase === 'day' || phase === 'dawn') {
      const cloud = phase === 'day' ? '#c9d4db' : '#a77a85';
      const cy = y0 + Math.floor(h * 0.4), cx = x0 + Math.floor(w * 0.2);
      R(cx, cy, Math.min(8, w - 2), 1, cloud); R(cx + 2, cy - 1, Math.min(4, w - 4), 1, cloud);
    }
  }

  function bedroom(ctx, phase, t) {
    const { R } = painter(ctx);
    const L = ROOM[phase];
    R(0, 0, SCENE_W, SCENE_H, L.wall);
    R(0, FLOOR_Y, SCENE_W, SCENE_H - FLOOR_Y, L.floor);
    for (let x = 4; x < SCENE_W; x += 9) R(x, FLOOR_Y + 1, 1, SCENE_H - FLOOR_Y, L.dark);
    R(0, FLOOR_Y, SCENE_W, 1, L.trim);
    // Window with the sky, frame, mullions and curtains
    drawSky(ctx, 8, 12, 20, 28, phase, t);
    R(7, 11, 22, 1, L.trim); R(7, 40, 22, 2, L.trim); R(7, 11, 1, 30, L.trim); R(28, 11, 1, 30, L.trim);
    R(17, 12, 1, 28, L.trim); R(8, 25, 20, 1, L.trim);
    R(3, 9, 4, 36, '#2a3150'); R(29, 9, 4, 36, '#2a3150'); R(2, 8, 32, 1, L.dark);
    R(4, 9, 1, 36, '#202640'); R(31, 9, 1, 36, '#202640');
    // Light from the window across the floor
    const spill = SKIES[phase][4];
    for (let j = FLOOR_Y + 1; j < SCENE_H; j++) for (let i = 10 + (j - FLOOR_Y); i < 30 + (j - FLOOR_Y) * 1.5; i++) {
      if ((i + j) % (phase === 'night' ? 6 : 3) === 0) R(i, j, 1, 1, spill);
    }
    // Bed
    R(51, 62, 24, 2, L.trim); R(51, 64, 24, 9, '#2f2a38'); R(51, 73, 24, 2, L.dark);
    R(53, 60, 9, 4, '#8f897d'); R(51, 75, 2, 5, L.dark); R(73, 75, 2, 5, L.dark);
    for (let i = 52; i < 75; i += 4) R(i, 66, 2, 1, '#3a3446');
    // Little frame on the wall
    R(56, 20, 12, 14, L.trim); R(57, 21, 10, 12, L.dark); R(61, 24, 3, 3, '#5a5f66');
  }

  function hallway(ctx, phase, t) {
    const { R, line } = painter(ctx);
    const L = ROOM[phase];
    R(0, 0, SCENE_W, SCENE_H, L.dark);
    // Back wall and the window at the end of the hall
    const bx = 22, by = 18, bw = 31, bh = 46;
    R(bx, by, bw, bh, L.wall);
    drawSky(ctx, 30, 24, 15, 20, phase, t);
    R(29, 23, 17, 1, L.trim); R(29, 44, 17, 1, L.trim); R(29, 23, 1, 22, L.trim); R(45, 23, 1, 22, L.trim);
    R(37, 24, 1, 20, L.trim);
    // Side walls in perspective
    line(0, 0, bx, by, L.trim); line(SCENE_W - 1, 0, bx + bw - 1, by, L.trim);
    line(0, SCENE_H - 6, bx, by + bh, L.trim); line(SCENE_W - 1, SCENE_H - 6, bx + bw - 1, by + bh, L.trim);
    // Floor between the walls, with the window's light running toward us
    for (let y = by + bh + 1; y < SCENE_H; y++) {
      const k = (y - by - bh) / (SCENE_H - 6 - by - bh);
      const x0 = Math.round(bx - bx * k), x1 = Math.round(bx + bw + (SCENE_W - bx - bw) * k);
      R(x0, y, Math.max(0, x1 - x0), 1, L.floor);
      const mid = (x0 + x1) / 2, half = 5 + 10 * k;
      for (let x = Math.round(mid - half); x < mid + half; x++) if ((x + y) % (phase === 'night' ? 5 : 3) === 0) R(x, y, 1, 1, SKIES[phase][4]);
    }
    // Doors on both walls
    R(5, 22, 9, 50, L.wall); R(6, 24, 7, 48, '#1a1416'); R(11, 48, 1, 2, '#6b655b');
    R(61, 22, 9, 50, L.wall); R(62, 24, 7, 48, '#1a1416'); R(63, 48, 1, 2, '#6b655b');
  }

  function field(ctx, phase, t) {
    const { R, line } = painter(ctx);
    const L = ROOM[phase];
    drawSky(ctx, 0, 0, SCENE_W, 62, phase, t);
    // Treeline silhouette
    const tree = phase === 'night' ? '#050707' : '#0e1311';
    const pine = (cx, top) => { for (let i = 0; top + i < 64; i++) R(cx - (i >> 1), top + i, (i >> 1) * 2 + 1, 1, tree); };
    [[3, 48], [9, 44], [15, 50], [21, 46], [50, 47], [56, 43], [62, 49], [68, 45], [74, 50]].forEach(([x, y]) => pine(x, y));
    R(0, 58, SCENE_W, 6, tree);
    // Ground
    R(0, 62, SCENE_W, SCENE_H - 62, L.floor);
    for (let y = 63; y < SCENE_H; y++) for (let x = 0; x < SCENE_W; x++) if ((x * 7 + y * 3) % 11 === 0) R(x, y, 1, 1, L.trim);
    // Power pole and sagging wires
    R(64, 26, 1, 37, '#0a0b0b'); R(60, 28, 9, 1, '#0a0b0b');
    for (let x = 0; x < 60; x++) {
      const sag = Math.round(3 * Math.sin((x / 60) * Math.PI));
      R(x, 27 + sag, 1, 1, '#0a0b0b');
    }
    line(69, 28, 74, 30, '#0a0b0b');
  }

  const SCENES = { bedroom, hallway, field };
  function drawScene(ctx, scene, phase, t) {
    (SCENES[scene] || bedroom)(ctx, PHASES.includes(phase) ? phase : 'night', t || 0);
  }

  const api = { PALETTE, SPRITES, ACTION_SPRITE, FACES, MOUTHS, POSES, ANIM_SPECS, animFor, frame, W, H, SCENE_W, SCENE_H, FLOOR_Y, CHAR_X, CHAR_Y,
    PHASES, SCENES: Object.keys(SCENES), drawSprite, glitchFrame, phaseAt, drawScene };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CompanionArt = api;
})(this);
