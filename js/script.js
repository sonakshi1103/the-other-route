/* =========================================================
   The Other Route — game logic
   Organized along model-view-controller lines:
   1. Model: settings, saved state (localStorage) and helpers
   2. View: screen navigation + progress HUD
   3. View: screen renderers (one per screen)
   4. Controller: game actions (walking, choices, maze, endings)
   5. Controller: forms and validation
   6. Controller: input from clicks and keyboard
   7. Start: load story.json with fetch + async/await
   ========================================================= */
'use strict';

/* ---------- 1. Model: settings and saved state ---------- */

const RUN_KEY = 'otherRoute.run'; // the current playthrough
const FOUND_KEY = 'otherRoute.found'; // endings found (kept across playthroughs)

const WALK = { start: 250, min: 120, max: 860, step: 30, envelope: 545, reach: 40 };

// Screens that count as "in the middle of a story" (saved + resumable)
const PLAY_SCREENS = ['platform', 'choice', 'train', 'envelope', 'maze', 'shop'];
const SCREEN_LABELS = {
  platform: 'Subway platform',
  choice: 'The choice',
  train: 'Train ride',
  envelope: 'The envelope',
  maze: 'The maze',
  shop: 'Ice cream shop',
};

// Progress line stops for each route, and which stop each screen sits on
const ROUTES = {
  train: { color: 'var(--red)', stops: ['Platform', 'Choice', 'Ride', 'Shop', 'End'] },
  envelope: { color: 'var(--purple)', stops: ['Platform', 'Choice', 'Letter', 'Maze', 'End'] },
};
const STEP = { platform: 0, choice: 1, train: 2, envelope: 2, shop: 3, maze: 3, ending: 4 };

// Scoop colors in the ending pictures, matching the flavor the player ordered
const FLAVOR_COLORS = {
  Strawberry: '#f48aa0',
  Pistachio: '#a8d08d',
  Mango: '#ffc857',
  'Cookies & Cream': '#5a4a42',
};

// Number keys look like subway-line badges: [badge color, number color].
// Red and green are a shade darker than the scene colors so the white numbers reach 4.5:1 contrast.
const KEY_COLORS = {
  1: ['#c42b22', '#fff'],
  2: ['#2e7a47', '#fff'],
  3: ['#f2c230', '#1d2433'],
  4: ['#2f6fb0', '#fff'],
  5: ['#7a5aa6', '#fff'],
};
function paintKeys(root = document) {
  $$('.choice kbd, .flavor kbd', root).forEach((k) => {
    const key = k.textContent.trim(),
      c = KEY_COLORS[key];
    k.dataset.key = key;
    if (!c) return;
    const host = k.closest('.choice, .flavor');
    host.style.setProperty('--key', c[0]);
    host.style.setProperty('--key-ink', c[1]);
  });
}

const MOUTHS = { happy: 'M-7 218 q7 6 14 0', neutral: 'M-7 220 h14', upset: 'M-7 223 q7 -6 14 0' };

// localStorage can throw (private mode, storage full), so every access is guarded
const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v ? JSON.parse(v) : fallback;
    } catch (e) {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      /* ignore */
    }
  },
  remove(key) {
    try {
      localStorage.removeItem(key);
    } catch (e) {
      /* ignore */
    }
  },
};

function newRun(name = '') {
  return {
    name,
    screen: null,
    route: null,
    node: 'start',
    mood: 0,
    companion: false,
    reaction: null,
    walkX: WALK.start,
    envelopeFound: false,
    maze: null,
    flavor: null,
    recap: [],
    ending: null,
  };
}

let story = null; // filled from story.json
let run = Object.assign(newRun(), store.get(RUN_KEY, {}));
if (run.reaction && run.reaction.node === undefined) run.reaction = null; // old save format
let found = store.get(FOUND_KEY, []);
let current = 'home';

const saveRun = () => store.set(RUN_KEY, run);
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const announce = (msg) => {
  const s = $('#sr-status');
  s.textContent = '';
  setTimeout(() => {
    s.textContent = msg;
  }, 30);
};
const fill = (text, flavor = run.flavor) =>
  text.replaceAll('{name}', run.name).replaceAll('{flavor}', (flavor || 'ice cream').toLowerCase());

/* ---------- 2. View: navigation + HUD ---------- */

function show(id) {
  if (!document.getElementById(id)) id = 'home';
  current = id;

  $$('.screen').forEach((s) => s.classList.toggle('active', s.id === id));

  if (PLAY_SCREENS.includes(id) || id === 'ending') {
    run.screen = id;
    saveRun();
  }
  if (renderers[id]) renderers[id]();
  renderHud(id);

  focusScreen();

  // Only the menu pages get a URL hash (mid-story screens need saved state to make sense)
  const url = ['about', 'endings'].includes(id) ? '#' + id : location.pathname;
  try {
    history.replaceState(null, '', url);
  } catch (e) {
    /* file:// pages can't change the URL */
  }
}

// Move focus to the screen's main text so keyboard and screen-reader users follow along
function focusScreen() {
  const el = $(`#${current} [data-focus]`);
  if (el) el.focus({ preventScroll: true });
}

function renderHud(id) {
  const hud = $(`#${id} .hud`);
  if (!hud) return;
  const route = ROUTES[run.route || 'train'];
  const now = STEP[id] ?? 0;
  const parts = route.stops.map((name, i) => {
    const cls = i < now ? 'done' : i === now ? 'now' : '';
    const seg = i ? `<div class="seg${i <= now ? ' done' : ''}"></div>` : '';
    return `${seg}<div class="stop ${cls}"><div class="pin"></div><span>${name}</span></div>`;
  });
  hud.style.setProperty('--c', route.color);
  hud.innerHTML = `<div class="progress" role="img" aria-label="Progress: ${route.stops[now]}, stop ${now + 1} of ${route.stops.length}">${parts.join('')}</div>
    <button class="iconbtn" data-action="pause" aria-label="Pause menu">❚❚</button>`;
}

/* ---------- 3. View: screen renderers ---------- */

const renderers = {
  home() {
    const btn = $('#continue-btn');
    const canResume = Boolean(story) && PLAY_SCREENS.includes(run.screen) && run.name; // not while loading
    btn.hidden = !canResume;
    if (canResume) $('#continue-label').textContent = `Continue · ${SCREEN_LABELS[run.screen]}`;
    requestAnimationFrame(() => updateCamera('home'));
    $('#endings-link').textContent =
      `Endings (${found.length}/${story ? story.endingOrder.length : 4})`;
  },

  name() {
    const input = $('#player-name');
    input.value = ''; // always start blank: each new trip asks for a fresh name
    setFieldError(input, $('#name-error'), '');
  },

  platform() {
    $('#walker').setAttribute('transform', `translate(${run.walkX} 14)`);
    requestAnimationFrame(() => updateCamera('platform')); // after the screen is visible, so it has a size
    const btn = $('#pickup-btn');
    delete btn.dataset.announced;
    $('#platform-text').textContent = run.envelopeFound
      ? "It's a sealed red envelope, just lying there. You hear a train approaching."
      : "You've been staring at the subway map for a good five minutes and somehow understand less than when you started. As you walk along the platform, you notice a red envelope lying on the floor.";
    if (run.envelopeFound) btn.dataset.announced = '1';
    updateEnvelopeHint(false);
  },

  choice() {
    requestAnimationFrame(() => updateCamera('choice'));
    $('#choice-text').textContent =
      "You pick up the envelope and turn it over. That's odd. It has your name on it. Before you have a chance to open it, your train pulls into the station.";
  },

  train() {
    requestAnimationFrame(() => updateCamera('train'));
    const line = $('#train-line'),
      bubble = line.parentElement;
    const narr = $('#train-narration'),
      who = $('#train-who'),
      box = $('#train-choices');
    box.innerHTML = '';
    let focusEl;

    if (run.reaction) {
      // What happens after your second reply. Replies that lead to the wrong stop are
      // narration (shown in the panel); the others are the stranger talking (speech bubble).
      const c = story.dialogue[run.reaction.node].choices[run.reaction.index];
      const narration = Boolean(c.ending);
      bubble.hidden = narration;
      narr.hidden = !narration;
      who.hidden = true;
      (narration ? narr : line).textContent = c.reaction;
      const btn = makeChoice(1, 'Continue', 'train-continue', true);
      box.append(btn);
      focusEl = narration ? narr : btn;
      announce(narration ? c.reaction : 'The stranger says: ' + c.reaction);
    } else {
      const node = story.dialogue[run.node];
      bubble.hidden = false;
      narr.hidden = true;
      who.hidden = false;
      line.textContent = node.line;
      node.choices.forEach((c, i) => box.append(makeChoice(i + 1, c.text, 'say', false, i)));
      focusEl = who;
      announce('The stranger says: ' + node.line);
    }
    // show() and say() focus whatever is marked data-focus
    $$('#train [data-focus]').forEach((el) => el.removeAttribute('data-focus'));
    focusEl.setAttribute('data-focus', '');
    bubble.classList.remove('pop');
    void bubble.offsetWidth;
    bubble.classList.add('pop');
    $('#stranger-mouth').setAttribute(
      'd',
      run.mood > 0 ? MOUTHS.happy : run.mood < 0 ? MOUTHS.upset : MOUTHS.neutral,
    );
  },

  envelope() {
    requestAnimationFrame(() => updateCamera('envelope'));
    $$('.player-name').forEach((el) => {
      el.textContent = run.name;
    });
  },

  maze() {
    if (!run.maze) resetMaze();
    drawMaze();
    announce(`Maze. Find the door. ${openDirections()}`);
  },

  shop() {
    $('#shop-text').textContent = run.companion
      ? "You make it to the shop together. After all that talk about ice cream, it's time to see if it lives up to the hype. What are you getting?"
      : "You finally make it to the shop. There's a line out the door, but you've come this far. What are you getting?";
    requestAnimationFrame(() => updateCamera('shop'));
    const form = $('#flavor-form');
    $$('input[name="flavor"]', form).forEach((r) => {
      r.checked = r.value === run.flavor;
    });
    $('#flavor-error').textContent = '';
    updateOrderLabel();
  },

  ending() {
    const id = run.ending;
    const e = story.endings[id];
    if (!e) return show('home');
    const total = story.endingOrder.length;
    $('#ending').dataset.ending = id;
    $$('#ending [data-scene]').forEach((g) => {
      g.style.display = g.dataset.scene === e.scene ? '' : 'none';
    });
    $$('#ending [data-scoop]').forEach((el) =>
      el.setAttribute('fill', FLAVOR_COLORS[run.flavor] || '#f48aa0'),
    );
    requestAnimationFrame(() => updateCamera('ending'));
    $('#ending-eyebrow').textContent = `Ending ${story.endingOrder.indexOf(id) + 1} of ${total}`;
    $('#ending-title').textContent = e.title;
    $('#ending-text').textContent = fill(e.text);
    const recap = $('#ending-recap');
    recap.innerHTML = '';
    run.recap.forEach((item) => {
      const li = document.createElement('li');
      li.textContent = item;
      recap.append(li);
    });
    const left = total - found.length;
    $('#ending-count').textContent =
      left === 0
        ? `You've found all ${total} endings. Nicely done.`
        : `You've found ${found.length} of ${total} endings. There ${left === 1 ? 'is 1 other way' : `are ${left} other ways`} this day could have gone.`;
  },

  endings() {
    const total = story.endingOrder.length;
    $('#found-count').textContent = found.length;
    $('#found-total').textContent = total;

    // Light up the parts of the route map the player has reached
    $$('#route-map .seg[data-ends]').forEach((p) => {
      p.classList.toggle(
        'on',
        p.dataset.ends.split(' ').some((id) => found.includes(id)),
      );
    });
    $$('#route-map [data-end]').forEach((el) => {
      const id = el.dataset.end,
        on = found.includes(id);
      el.classList.toggle('on', on);
      if (el.tagName === 'text') el.textContent = on ? story.endings[id].title : 'Locked';
    });
    $('#route-map').setAttribute(
      'aria-label',
      `Map of story routes: ${found.length} of ${total} endings found`,
    );

    const list = $('#endlist');
    list.innerHTML = '';
    story.endingOrder.forEach((id) => {
      const e = story.endings[id],
        on = found.includes(id);
      const li = document.createElement('li');
      li.className = on ? '' : 'locked';
      li.innerHTML = '<b></b><span></span>';
      li.querySelector('b').textContent = on ? e.title : 'Locked';
      li.querySelector('span').textContent = on
        ? fill(e.text, null).split('.')[0] + '.'
        : 'Hint: ' + e.hint;
      list.append(li);
    });

    const canResume = PLAY_SCREENS.includes(run.screen) && run.name;
    $('#resume-card').hidden = !canResume;
    if (canResume) {
      $('#resume-label').textContent = `In progress: ${SCREEN_LABELS[run.screen]}`;
      $('#resume-name').textContent = `Playing as ${run.name}`;
    }
    resetConfirm();
  },
};

function makeChoice(num, text, action, arrow, index) {
  const b = document.createElement('button');
  b.className = 'choice';
  b.dataset.action = action;
  if (index !== undefined) b.dataset.index = index;
  const k = document.createElement('kbd');
  k.textContent = num;
  b.append(k, document.createTextNode(text));
  if (arrow) {
    const a = document.createElement('span');
    a.setAttribute('aria-hidden', 'true');
    a.textContent = '→';
    b.append(' ', a);
  }
  paintKeys(b);
  return b;
}

/* ---------- 4. Controller: game actions ---------- */

// Camera. Scenes fill the screen, so on screens that aren't 16:9 some of the picture is
// cut off at the edges, and the progress bar, text panel or ending card sit on top of it.
// Each scene says what must stay visible, and the camera frames it:
//   x:    which part of the scene to center on narrow screens
//   y:    the band [top, bottom] to keep between the progress bar and the text panel
//   ext:  the scene's background continues past its edges, so y can move freely
//   zoom: zoom out so the picture's left 500 units stay clear of the ending card
const CAMERA = {
  home: { x: () => 700 }, // the subway map and the traveler
  platform: { x: () => run.walkX, y: [172, 374], ext: true }, // follow the player; sign, map and envelope visible
  choice: { x: (visW) => 420 + visW / 2, y: [188, 452], ext: true }, // traveler at the left edge, the whole train beside him
  train: { x: (visW) => (visW >= 560 ? 480 : 740) }, // both people if they fit, else the stranger
  envelope: { x: () => 240 }, // the big red envelope
  shop: { y: [96, 186] }, // the row of scoops
  ending: { zoom: true },
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function updateCamera(id = current) {
  const cam = CAMERA[id];
  if (!cam) return;
  const svg = $(`#${id} .scene`);
  const box = svg.getBoundingClientRect();
  if (!box.width || !box.height) return;
  let s = Math.max(box.width / 960, box.height / 540); // scale that just covers the screen

  if (cam.zoom) {
    // Ending card on top of the scene (desktop): zoom out until the picture fits beside it.
    // The scenes' backgrounds continue past their edges, so zooming out never shows a gap.
    const card = $('#ending .ending-card').getBoundingClientRect();
    const beside = card.left - box.left;
    if (card.left > box.left + box.width * 0.3 && card.left < box.right)
      s = Math.min(s, (beside - 16) / 500);
  }
  const visW = box.width / s,
    visH = box.height / s;

  let x0 = cam.zoom ? 0 : (960 - visW) / 2;
  if (cam.x && visW < 960) x0 = clamp(cam.x(visW) - visW / 2, 0, 960 - visW);

  let y0 = (540 - visH) / 2;
  if (cam.y && (visH < 540 || cam.ext)) {
    // Keep the band between the progress bar and the text panel (when the panel is
    // underneath the scene). On wide screens that means choosing what to crop; on tall
    // phone screens, where the panel covers the middle, it means moving the picture up.
    const screen = svg.closest('.screen');
    const hud = $('.hud', screen),
      panel = $('.panel', screen);
    const top = hud ? hud.getBoundingClientRect().bottom - box.top + 8 : 0;
    const p = panel && panel.getBoundingClientRect();
    const below =
      p && p.left < box.right - 20 && p.right > box.left + 20 && p.top > box.top + box.height * 0.3;
    const bottom = below ? p.top - box.top - 8 : box.height;
    const bandH = (cam.y[1] - cam.y[0]) * s,
      room = bottom - top;
    // Center the band in the free space; if it doesn't fit, keep its bottom above the panel
    let want = room >= bandH ? cam.y[0] - (top + (room - bandH) / 2) / s : cam.y[1] - bottom / s;
    y0 = cam.ext ? clamp(want, -300, 840 - visH) : clamp(want, 0, 540 - visH);
  } else if (cam.zoom) {
    y0 = 270 - visH / 2;
  }

  if (id === 'train') {
    // On narrow screens both people can't fit, so the player (holding the map the
    // stranger asks about) slides into the seat right next to him
    const narrow = visW < 600;
    if (narrow) x0 = Math.max(0, 795 - visW);
    $('#rider').setAttribute('transform', `translate(${narrow ? x0 + 26 : 220} 0)`);
  }
  svg.setAttribute('viewBox', `${x0} ${y0} ${visW} ${visH}`);
}
window.addEventListener('resize', () => updateCamera());

// Platform walk
function walk(dir) {
  run.walkX = Math.min(WALK.max, Math.max(WALK.min, run.walkX + dir * WALK.step));
  $('#walker').setAttribute('transform', `translate(${run.walkX} 14)`);
  updateCamera('platform');
  updateEnvelopeHint(true);
  saveRun();
}

function updateEnvelopeHint(fromWalking) {
  const near = Math.abs(run.walkX - WALK.envelope) <= WALK.reach;
  const btn = $('#pickup-btn');
  if (near && !run.envelopeFound) run.envelopeFound = true;
  btn.hidden = !run.envelopeFound;
  if (near && fromWalking && btn.hidden === false && !btn.dataset.announced) {
    btn.dataset.announced = '1';
    $('#platform-text').textContent =
      "It's a sealed red envelope, just lying there. You hear a train approaching.";
    announce('You found the envelope. Press 1 or the Pick up button.');
    requestAnimationFrame(() => updateCamera('platform'));
  }
}

// The big choice
function choose(route) {
  run.route = route;
  run.recap = [route === 'train' ? 'Got on the train' : 'Opened the envelope'];
  run.node = 'start';
  run.mood = 0;
  run.companion = false;
  run.reaction = null;
  run.maze = null;
  run.flavor = null;
  run.ending = null;
  show(route === 'train' ? 'train' : 'envelope');
}

// Train dialogue
function say(index) {
  const c = story.dialogue[run.node].choices[index];
  if (!c) return;
  run.mood += c.mood || 0;
  if (c.recap) run.recap.push(c.recap);
  if (c.companion) run.companion = true;
  if (c.reaction) {
    run.reaction = { node: run.node, index };
    saveRun();
    renderers.train();
    focusScreen();
  } else {
    goNext(c.next, c.ending);
  }
}

function goNext(next, ending) {
  run.reaction = null;
  if (ending) return finishStory(ending);
  if (next === 'shop') return show('shop');
  run.node = next;
  saveRun();
  renderers.train();
  focusScreen();
}

function continueTrain() {
  const c = story.dialogue[run.reaction.node].choices[run.reaction.index];
  goNext(c.next, c.ending);
}

// Maze
let mazeGrid = []; // array of strings from story.json

function findCell(ch) {
  for (let r = 0; r < mazeGrid.length; r++) {
    const c = mazeGrid[r].indexOf(ch);
    if (c !== -1) return { r, c };
  }
  return { r: 1, c: 1 };
}

function resetMaze() {
  const s = findCell('S');
  run.maze = { r: s.r, c: s.c, moves: 0, path: [[s.r, s.c]] };
  saveRun();
}

// The maze is drawn as a hand-drawn street map: walls become city blocks (lit on top,
// shaded underneath), the exit is a door circled in red pen, and the player is a tiny
// traveler in the red cap who leaves a dotted trail.
const CELL = 40;
function buildMaze() {
  const rows = mazeGrid.length,
    cols = mazeGrid[0].length,
    S = CELL,
    W = cols * S,
    H = rows * S;
  const wall = (r, c) => (mazeGrid[r] || '')[c] === '#';
  let blocks = '',
    light = '',
    shade = '',
    door = '';
  mazeGrid.forEach((row, r) =>
    [...row].forEach((ch, c) => {
      const x = c * S,
        y = r * S;
      if (ch === '#') {
        blocks += `<rect x="${x}" y="${y}" width="${S + 0.6}" height="${S + 0.6}"/>`;
        if (r > 0 && !wall(r - 1, c))
          light += `<rect x="${x}" y="${y}" width="${S + 0.6}" height="5"/>`;
        if (r < rows - 1 && !wall(r + 1, c))
          shade += `<rect x="${x}" y="${y + S - 7}" width="${S + 0.6}" height="7"/>`;
      } else if (ch === 'E') {
        const cx = x + S / 2,
          cy = y + S / 2;
        door = `<path d="M${cx - 8} ${cy + 14} V${cy - 2} a8 8 0 0 1 16 0 V${cy + 14}Z" fill="#8a5a3c"/>
        <circle cx="${cx + 4}" cy="${cy + 4}" r="1.8" fill="#f2c230"/>
        <path d="M${cx - 17} ${cy + 6} a17 16 0 1 1 6 10" fill="none" stroke="#e0362c" stroke-width="3" stroke-linecap="round"/>`;
      }
    }),
  );
  $('#maze-board').innerHTML = `<svg viewBox="-6 -6 ${W + 12} ${H + 12}" aria-hidden="true">
    <g stroke="#ecdfc4" stroke-width="2"><line x1="${W / 3}" y1="-6" x2="${W / 3}" y2="${H + 6}"/><line x1="${(2 * W) / 3}" y1="-6" x2="${(2 * W) / 3}" y2="${H + 6}"/><line x1="-6" y1="${H / 2}" x2="${W + 6}" y2="${H / 2}"/></g>
    <g fill="#d0b994" shape-rendering="crispEdges">${blocks}</g>
    <g fill="#e2d1b2" shape-rendering="crispEdges">${light}</g>
    <g fill="#b09672" shape-rendering="crispEdges">${shade}</g>
    ${door}
    <polyline id="maze-trail" fill="none" stroke="#2f6fb0" stroke-width="3" stroke-dasharray=".1 8" stroke-linecap="round" stroke-linejoin="round" opacity=".75"/>
    <g id="maze-me"><circle r="13" fill="#fff" opacity=".9"/><circle r="10" fill="#f0c9a0"/>
      <rect x="-10" y="-13" width="20" height="7" rx="3.5" fill="#e0362c"/><rect x="4" y="-9.5" width="10" height="3" rx="1.5" fill="#c22c23"/>
      <circle cx="2" cy="0" r="1.5" fill="#1d2433"/><circle cx="6.5" cy="0" r="1.5" fill="#1d2433"/></g>
  </svg>`;
}

// Which ways the player can move from where they stand (for screen-reader feedback)
const DIRS = [
  ['up', -1, 0],
  ['down', 1, 0],
  ['left', 0, -1],
  ['right', 0, 1],
];
function openDirections() {
  const { r, c } = run.maze;
  const open = DIRS.filter(([, dr, dc]) => {
    const ch = (mazeGrid[r + dr] || '')[c + dc];
    return ch !== undefined && ch !== '#';
  }).map(([name]) => name);
  return 'Open: ' + open.join(', ') + '.';
}

function drawMaze() {
  const { r, c, moves } = run.maze;
  const path = run.maze.path || [[r, c]];
  const at = ([pr, pc]) => `${pc * CELL + CELL / 2},${pr * CELL + CELL / 2}`;
  $('#maze-me').setAttribute('transform', `translate(${at([r, c])})`);
  $('#maze-trail').setAttribute('points', path.map(at).join(' '));
  $('#maze-moves').textContent = moves;
}

let mazeDone = false;
function moveMaze(dr, dc) {
  if (mazeDone || !run.maze) return;
  const r = run.maze.r + dr,
    c = run.maze.c + dc;
  const ch = (mazeGrid[r] || '')[c];
  const msg = $('#maze-msg');

  if (ch === undefined || ch === '#') {
    msg.textContent = "That's a wall.";
    announce(`Wall. ${openDirections()}`);
    const board = $('#maze-board');
    board.classList.remove('bump');
    void board.offsetWidth;
    board.classList.add('bump');
    return;
  }
  msg.textContent = '';
  run.maze.r = r;
  run.maze.c = c;
  run.maze.moves++;
  (run.maze.path = run.maze.path || []).push([r, c]);
  drawMaze();
  saveRun();
  if (ch !== 'E')
    announce(`Moved ${DIRS.find(([, a, b]) => a === dr && b === dc)[0]}. ${openDirections()}`);

  if (ch === 'E') {
    mazeDone = true;
    run.recap.push(`Solved the maze in ${run.maze.moves} moves`);
    announce('You reached the door.');
    // Short pause so the player sees the traveler reach the door. If the pause menu is open
    // at that moment, wait until it closes (Restart or Home will have left the maze by then).
    const finish = () => {
      if (current === 'maze') finishStory('secretGarden');
    };
    setTimeout(() => {
      mazeDone = false;
      if (pauseDialog.open) pauseDialog.addEventListener('close', finish, { once: true });
      else finish();
    }, 450);
  }
}

// Endings
function finishStory(endingId) {
  run.ending = endingId;
  if (!found.includes(endingId)) {
    found.push(endingId);
    store.set(FOUND_KEY, found);
  }
  saveRun();
  show('ending');
}

function replayFromChoice() {
  const name = run.name;
  run = newRun(name);
  run.walkX = WALK.envelope;
  run.envelopeFound = true;
  show('choice');
}

function restartStory() {
  run = newRun(run.name);
  saveRun();
  show('platform');
}

// Two-step reset so progress isn't wiped by one stray click
let resetArmed = false;
function resetConfirm() {
  resetArmed = false;
  const b = $('#reset-btn');
  b.textContent = 'Reset all progress';
  b.classList.remove('confirm');
}
function resetAll() {
  const b = $('#reset-btn');
  if (!resetArmed) {
    resetArmed = true;
    b.textContent = 'Click again to erase all endings and your save';
    b.classList.add('confirm');
    return;
  }
  found = [];
  run = newRun();
  store.remove(FOUND_KEY);
  store.remove(RUN_KEY);
  announce('All progress has been reset.');
  renderers.endings();
}

/* ---------- 5. Controller: forms and validation ---------- */

// Any letter in any script (\p{L}) plus combining marks (\p{M}) used in scripts like Devanagari
const NAME_PATTERN = /^[\p{L}\p{M}' -]+$/u;

function validateName(raw) {
  const name = raw.trim().replace(/\s+/g, ' ');
  if (!name) return { error: 'Please enter your name.' };
  if (name.length > 20)
    return { error: `That's ${name.length} characters. Please keep it to 20 or fewer.` };
  if (!NAME_PATTERN.test(name))
    return { error: 'Use letters, spaces, hyphens or apostrophes only.' };
  if (!/\p{L}/u.test(name)) return { error: 'Your name needs at least one letter.' };
  return { name };
}

function setFieldError(input, errorEl, message) {
  errorEl.textContent = message;
  if (message) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
}

$('#name-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('#player-name');
  const result = validateName(input.value);
  if (result.error) {
    setFieldError(input, $('#name-error'), result.error);
    input.focus();
    return;
  }
  run = newRun(result.name);
  saveRun();
  show('platform');
});

// Clear the error as soon as the input becomes valid
$('#player-name').addEventListener('input', (e) => {
  if (e.target.getAttribute('aria-invalid') && !validateName(e.target.value).error) {
    setFieldError(e.target, $('#name-error'), '');
  }
});

function updateOrderLabel() {
  const checked = $('#flavor-form input[name="flavor"]:checked');
  $('#order-label').textContent = checked ? `Order ${checked.value}` : 'Order';
}

$('#flavor-form').addEventListener('change', () => {
  $('#flavor-error').textContent = '';
  updateOrderLabel();
});

$('#flavor-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const checked = $('#flavor-form input[name="flavor"]:checked');
  if (!checked) {
    $('#flavor-error').textContent = 'Pick a flavor first. The line is getting impatient!';
    $('#flavor-form input[name="flavor"]').focus();
    return;
  }
  run.flavor = checked.value;
  run.recap.push(`Ordered ${checked.value}`);
  finishStory(run.companion ? 'newFriend' : 'sweetArrival');
});

/* ---------- 6. Controller: clicks and keyboard ---------- */

const pauseDialog = $('#pause');

const actions = {
  continue: () => show(run.screen),
  pause: () => pauseDialog.showModal(),
  resume: () => pauseDialog.close(),
  restart: () => {
    pauseDialog.close();
    restartStory();
  },
  quit: () => {
    pauseDialog.close();
    show('home');
  },
  'walk-left': () => walk(-1),
  'walk-right': () => walk(1),
  pickup: () => show('choice'),
  board: () => choose('train'),
  open: () => choose('envelope'),
  say: (el) => say(+el.dataset.index),
  'train-continue': continueTrain,
  'start-maze': () => {
    resetMaze();
    show('maze');
  },
  move: (el) => moveMaze(+el.dataset.dr, +el.dataset.dc),
  'maze-restart': () => {
    resetMaze();
    drawMaze();
    $('#maze-msg').textContent = '';
    announce(`Back at the start. ${openDirections()}`);
  },
  replay: replayFromChoice,
  'reset-all': resetAll,
};

document.addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]');
  if (go) {
    show(go.dataset.go);
    return;
  }
  const act = e.target.closest('[data-action]');
  if (act && actions[act.dataset.action]) actions[act.dataset.action](act);
});

const ARROWS = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

document.addEventListener('keydown', (e) => {
  if (pauseDialog.open) {
    // the dialog handles Esc itself; numbers pick its buttons
    if (/^[1-3]$/.test(e.key) && !e.repeat) {
      const btn = $$('#pause .choice')[+e.key - 1];
      if (btn) btn.click();
    }
    return;
  }
  // Menu pages (and the name form, even while typing): Esc goes back home
  if (e.key === 'Escape' && ['about', 'endings', 'name'].includes(current)) {
    e.preventDefault();
    show('home');
    return;
  }
  if (e.target.matches('input[type="text"]')) return;

  // preventDefault stops this same Escape press from instantly closing the dialog it opens
  if (e.key === 'Escape' && PLAY_SCREENS.includes(current)) {
    e.preventDefault();
    pauseDialog.showModal();
    return;
  }

  if (current === 'platform' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    e.preventDefault();
    walk(e.key === 'ArrowLeft' ? -1 : 1);
    return;
  }
  if (current === 'maze' && ARROWS[e.key]) {
    e.preventDefault();
    moveMaze(...ARROWS[e.key]);
    return;
  }
  const plain = !e.ctrlKey && !e.metaKey && !e.altKey;

  // Maze: R restarts
  if (current === 'maze' && plain && (e.key === 'r' || e.key === 'R')) {
    actions['maze-restart']();
    return;
  }

  // Ice cream shop: 1-4 pick a flavor, Enter orders
  if (current === 'shop' && plain) {
    if (/^[1-4]$/.test(e.key)) {
      e.preventDefault();
      const radio = $$('#flavor-form input[name="flavor"]')[+e.key - 1];
      radio.checked = true;
      radio.focus();
      radio.dispatchEvent(new Event('change', { bubbles: true }));
      announce(`${radio.value} selected. Press 5 or Enter to order.`);
      return;
    }
    if (e.key === '5' || (e.key === 'Enter' && !e.target.matches('button'))) {
      e.preventDefault();
      $('#flavor-form').requestSubmit();
      return;
    }
  }

  if (/^[1-3]$/.test(e.key) && !e.repeat && plain) {
    if (current === 'name') return; // you type there: Enter submits, Esc goes back
    const visible = $$(`#${current} .choice`).filter((b) => !b.hidden && b.offsetParent !== null);
    const btn = visible[+e.key - 1];
    // preventDefault so the key isn't also typed into a field the click may focus (e.g. the name box)
    if (btn) {
      e.preventDefault();
      btn.click();
    }
  }
});

/* ---------- 7. Start: load the story data ---------- */

// A save from an older version of story.json may point at dialogue or endings that no longer
// exist. Drop the parts that don't match so resuming can't crash.
function cleanSavedRun() {
  if (run.reaction && !story.dialogue[run.reaction.node]?.choices[run.reaction.index])
    run.reaction = null;
  if (!story.dialogue[run.node]) {
    run.node = 'start';
    run.reaction = null;
  }
  if (run.ending && !story.endings[run.ending]) run.ending = null;
  if (run.screen === 'ending' && !run.ending) run.screen = null;
  if (!Array.isArray(run.recap)) run.recap = [];
}

async function loadStory() {
  const res = await fetch('data/story.json');
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

async function start() {
  // Read the hash first: show() rewrites the URL, which would clear #about or #endings
  const startId = location.hash.slice(1);
  paintKeys();
  show('home'); // the loading message shows until the story arrives
  try {
    story = await loadStory();
    mazeGrid = story.maze;
    buildMaze();
    found = found.filter((id) => story.endings[id]); // drop saved endings that no longer exist
    cleanSavedRun();
    saveRun();
    $('#loading-msg').hidden = true;
    $('#start-btn').disabled = false;
    $('#endings-link').disabled = false;
    show(['about', 'endings'].includes(startId) ? startId : 'home');
  } catch (err) {
    console.warn('Could not load story.json:', err);
    $('#loading-msg').hidden = true;
    $('#load-error').hidden = false;
    $('#continue-btn').hidden = true;
  }
}

start();
