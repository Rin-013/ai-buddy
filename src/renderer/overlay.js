// Desktop overlay: Buddy peeks in from a screen edge, maybe says one line,
// then slips away. The window is transparent and lets clicks through,
// except when the pointer is right on Buddy.
/* global CompanionArt, companion */
(() => {
  const { SPRITES, animFor, W, H, drawSprite, glitchFrame } = CompanionArt;
  const cv = document.getElementById('mal');
  const ctx = cv.getContext('2d');
  const bubble = document.getElementById('bubble');

  // Pose offsets in CSS px for each edge: hidden, peeking, fully out.
  const POSES = {
    left: { hidden: 'translateX(-72px)', peek: 'translateX(-30px)', out: 'translateX(4px)' },
    right: { hidden: 'translateX(72px)', peek: 'translateX(30px)', out: 'translateX(-4px)' },
    bottom: { hidden: 'translateY(90px)', peek: 'translateY(52px)', out: 'translateY(0)' },
  };
  const POSE_FOR = {
    peek: 'peek', turn_to_pointer: 'peek', glitch: 'peek', hide: 'peek',
    wave: 'out', walk: 'out', idle: 'out', react_to_click: 'out', retreat: 'hidden',
  };

  let edge = 'right', action = 'idle', anim = 'idle', visible = false, glitchUntil = 0;
  let leaveTimer = null, doneTimer = null, appearedAt = 0, saidNear = false, hovering = false;

  function setPose(p, animate) {
    cv.style.transition = animate ? '' : 'none';
    cv.style.transform = POSES[edge][p];
  }

  function draw() {
    const list = SPRITES[anim] || SPRITES.idle;
    let f = list[Math.floor(Date.now() / 400) % list.length];
    if (Date.now() < glitchUntil) f = glitchFrame(f, Math.random);
    ctx.clearRect(0, 0, W, H);
    drawSprite(ctx, f, 0, 0, edge === 'right'); // face into the screen
  }
  setInterval(draw, 120);

  function leave(delay) {
    clearTimeout(leaveTimer); clearTimeout(doneTimer);
    leaveTimer = setTimeout(() => {
      if (hovering) return leave(1500); // don't vanish from under the pointer
      bubble.classList.add('hidden');
      setPose('hidden', true);
      doneTimer = setTimeout(() => { visible = false; companion.setInteractive(false); companion.overlayDone(); }, 650);
    }, delay);
  }

  companion.onPlay((d) => {
    if (!visible) {
      edge = d.edge || 'right';
      document.body.className = edge;
      setPose('hidden', false);
      void cv.offsetWidth; // apply the start pose before animating
      visible = true; appearedAt = Date.now(); saidNear = false;
    }
    action = d.action;
    anim = animFor(d.action, d.personality, d.event);
    if (action === 'glitch') glitchUntil = Date.now() + 1400;
    setPose(POSE_FOR[action] || 'peek', true);
    if (d.line) {
      bubble.textContent = '';
      const from = document.createElement('b'); from.textContent = 'Buddy';
      bubble.append(from, document.createTextNode(d.line));
      bubble.classList.remove('hidden');
    }
    else bubble.classList.add('hidden');
    if (action === 'retreat') return leave(0);
    leave(Math.min(6000, 2500 + (d.line ? d.line.length * 60 : 0)));
  });

  // Only Buddy catches the mouse; everything else clicks through.
  document.addEventListener('mousemove', (e) => {
    if (!visible) return;
    const r = cv.getBoundingClientRect();
    const over = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    if (over !== hovering) { hovering = over; companion.setInteractive(over); }
    if (!saidNear && Date.now() - appearedAt > 800) { saidNear = true; companion.pointerNear(); }
  });

  let clicks = 0, clickTimer = null;
  cv.addEventListener('click', () => {
    clicks++;
    clearTimeout(clickTimer);
    clickTimer = setTimeout(() => { companion.overlayClicked(clicks); clicks = 0; }, 450);
  });
})();
