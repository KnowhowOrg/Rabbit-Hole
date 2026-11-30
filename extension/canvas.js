const SVG_NS = 'http://www.w3.org/2000/svg';
const COL_W = 260;        // horizontal distance between depth levels
const ROW_H = 84;         // vertical distance between rows
const DEAD_END = 0.6;     // a leaf page this far off-topic counts as a dead end

const $ = (id) => document.getElementById(id);
const main = $('main');
const world = $('world');

let state = { session: { prompt: '' }, sessionList: [], nodes: [], activeKey: null, currentId: null };
let viewingId = null;          // null = the current session
let selectedKey = null;
let promptLoaded = false;
let needsFit = true;
let view = { x: 0, y: 0, k: 1 };
let lastLayout = { pos: {}, visible: [] };
let elNodes = new Map();
let elEdges = new Map();
let playTimer = null;
let drag = null;

function el(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

// Green = on-topic, yellow = wandering, red = drifting. Grey = not enough text yet.
function driftColor(d) {
  if (d == null) return '#6b7385';
  return `hsl(${Math.round(120 * (1 - d))}, 70%, 52%)`;
}

// Bigger circle = more time spent. Grows slowly so long reads don't dwarf everything.
const radiusFor = (ms) => 10 + 5 * Math.log1p(ms / 1000);

function fmtTime(ms) {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

// Arranges tabs as a tree: columns = depth, rows = depth-first order, so each branch stays together.
function layout(nodes, upto) {
  const visible = nodes.filter((n) => n.openedAt <= upto).sort((a, b) => a.openedAt - b.openedAt);
  const keys = new Set(visible.map((n) => n.key));
  const kids = {};
  const roots = [];
  for (const n of visible) {
    if (n.parentKey && keys.has(n.parentKey)) (kids[n.parentKey] ||= []).push(n);
    else roots.push(n);
  }
  const pos = {};
  let row = 0;
  const walk = (n, depth) => {
    if (pos[n.key]) return;
    pos[n.key] = { x: depth * COL_W, y: row * ROW_H };
    row++;
    (kids[n.key] || []).forEach((c) => walk(c, depth + 1));
  };
  roots.forEach((r) => walk(r, 0));
  visible.forEach((n) => walk(n, 0)); // anything left over (only possible with bad data)
  return { visible, pos, kids };
}

function makeNode(key) {
  const g = el('g', { class: 'node enter' });
  const halo = el('circle', { class: 'halo' });
  const core = el('circle', { class: 'core' });
  const label = el('text', { 'dominant-baseline': 'middle' });
  g.append(halo, core, label);
  g.addEventListener('click', (e) => {
    e.stopPropagation();
    selectedKey = key;
    render();
  });
  setTimeout(() => g.classList.remove('enter'), 900);
  return { g, halo, core, label };
}

function selectedNode() {
  return state.nodes.find((n) => n.key === selectedKey) || null;
}

// Redraws the graph. Existing elements are updated in place, so CSS transitions can animate them.
function render() {
  const times = state.nodes.map((n) => n.openedAt);
  const tMin = times.length ? Math.min(...times) : 0;
  const tMax = times.length ? Math.max(...times) : 0;
  const upto = tMin + ((tMax - tMin) * $('replay').value) / 100;
  $('timeLabel').textContent = times.length
    ? new Date(upto).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : '';

  const prompt = state.session.prompt;
  const score = makeScorer(state.session, state.nodes);
  const scores = new Map(state.nodes.map((n) => [n.key, score(n).drift]));
  const { visible, pos, kids } = layout(state.nodes, upto);
  lastLayout = { visible, pos };

  // Nodes
  const seenN = new Set();
  for (const n of visible) {
    seenN.add(n.key);
    let entry = elNodes.get(n.key);
    if (!entry) {
      entry = makeNode(n.key);
      elNodes.set(n.key, entry);
      world.appendChild(entry.g);
    }
    const p = pos[n.key];
    const d = scores.get(n.key);
    const r = radiusFor(n.dwellMs);
    const leaf = !(kids[n.key] || []).length;

    entry.g.style.transform = `translate(${p.x}px, ${p.y}px)`;
    entry.core.setAttribute('r', r);
    entry.halo.setAttribute('r', r + 6);
    entry.core.style.fill = driftColor(d);
    entry.halo.style.stroke = driftColor(d);
    entry.label.setAttribute('x', r + 9);
    entry.label.textContent = (n.title || n.url || 'untitled').slice(0, 36);
    entry.g.classList.toggle('active', n.key === state.activeKey);
    entry.g.classList.toggle('selected', n.key === selectedKey);
    entry.g.classList.toggle('closed', !!n.closed);
    entry.g.classList.toggle('dead', leaf && d != null && d >= DEAD_END);
  }
  for (const [k, entry] of elNodes) {
    if (!seenN.has(k)) {
      entry.g.remove();
      elNodes.delete(k);
    }
  }

  // Edges (drawn under the nodes)
  const seenE = new Set();
  for (const n of visible) {
    if (!n.parentKey || !pos[n.parentKey]) continue;
    seenE.add(n.key);
    const a = pos[n.parentKey];
    const b = pos[n.key];
    const mx = (a.x + b.x) / 2;
    let path = elEdges.get(n.key);
    if (!path) {
      path = el('path', { class: 'edge enter', pathLength: '1' });
      world.insertBefore(path, world.firstChild);
      elEdges.set(n.key, path);
      setTimeout(() => path.classList.remove('enter'), 900);
    }
    path.setAttribute('d', `M${a.x},${a.y} C${mx},${a.y} ${mx},${b.y} ${b.x},${b.y}`);
    path.style.stroke = driftColor(scores.get(n.key));
    path.classList.toggle('live', n.key === state.activeKey);
    const entry = elNodes.get(n.key);
    path.classList.toggle('dead', !!entry && entry.g.classList.contains('dead'));
  }
  for (const [k, path] of elEdges) {
    if (!seenE.has(k)) {
      path.remove();
      elEdges.delete(k);
    }
  }

  if (needsFit && visible.length) {
    fitView(false);
    needsFit = false;
  }
  applyView();
  updateStats(visible, scores, pos);

  const sel = selectedNode();
  if (sel) showDetail(sel);
}

function updateStats(visible, scores, pos) {
  const total = visible.reduce((s, n) => s + n.dwellMs, 0);
  const depth = visible.reduce((m, n) => Math.max(m, Math.round(pos[n.key].x / COL_W)), 0);
  const scored = visible.map((n) => scores.get(n.key)).filter((d) => d != null);
  const onTopic = scored.length
    ? Math.round((100 * scored.filter((d) => d < 0.5).length) / scored.length) + '%'
    : '—';
  $('statPages').textContent = visible.length;
  $('statTime').textContent = fmtTime(total);
  $('statDepth').textContent = visible.length ? depth : 0;
  $('statFocus').textContent = onTopic;
}

function showDetail(n) {
  const info = makeScorer(state.session, state.nodes)(n);
  const d = info.drift;
  const driftTxt = d == null ? 'not enough text yet' : `${Math.round(d * 100)}% off your question`;
  $('detailWhy').textContent = info.matched.length
    ? `Matched: ${info.matched.slice(0, 6).join(', ')}`
    : 'No shared topic words yet';
  setVerdictButtons(n);
  const title = $('detailTitle');
  title.textContent = n.title || 'Untitled page';
  title.classList.remove('empty');
  $('detailUrl').textContent = n.url || '';
  $('detailMeta').textContent =
    `${fmtTime(n.dwellMs)} here · ${Math.round(n.scrollMax * 100)}% scrolled · ${driftTxt}` +
    (n.closed ? ' · tab closed' : '');
  $('openBtn').disabled = !n.url;
}

function flash(message) {
  $('detailMeta').textContent = message;
}

// ---- Pan and zoom ----

function applyView() {
  world.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.k})`);
}

function tweenTo(target, ms = 550) {
  const start = { ...view };
  const t0 = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - t0) / ms);
    const e = 1 - Math.pow(1 - p, 3); // ease-out
    view.x = start.x + (target.x - start.x) * e;
    view.y = start.y + (target.y - start.y) * e;
    view.k = start.k + (target.k - start.k) * e;
    applyView();
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function fitView(animate = true) {
  const pts = Object.values(lastLayout.pos);
  if (!pts.length) return;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs) - 60;
  const maxX = Math.max(...xs) + 280;
  const minY = Math.min(...ys) - 60;
  const maxY = Math.max(...ys) + 60;
  const W = main.clientWidth;
  const H = main.clientHeight;
  const k = Math.max(0.3, Math.min(1.2, W / (maxX - minX), H / (maxY - minY)));
  const target = { k, x: (W - (minX + maxX) * k) / 2, y: (H - (minY + maxY) * k) / 2 };
  if (animate) tweenTo(target);
  else {
    Object.assign(view, target);
    applyView();
  }
}

main.addEventListener('pointerdown', (e) => {
  if (e.target.closest('.node')) return;
  drag = { x: e.clientX - view.x, y: e.clientY - view.y };
  main.classList.add('dragging');
});
window.addEventListener('pointermove', (e) => {
  if (!drag) return;
  view.x = e.clientX - drag.x;
  view.y = e.clientY - drag.y;
  applyView();
});
window.addEventListener('pointerup', () => {
  drag = null;
  main.classList.remove('dragging');
});
main.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const rect = main.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const k = Math.min(2.5, Math.max(0.3, view.k * Math.exp(-e.deltaY * 0.0015)));
    const wx = (mx - view.x) / view.k;
    const wy = (my - view.y) / view.k;
    view.k = k;
    view.x = mx - wx * k;
    view.y = my - wy * k;
    applyView();
  },
  { passive: false }
);

// ---- Actions ----

async function openNode(n) {
  if (!n.closed) {
    try {
      const tab = await chrome.tabs.get(n.tabId);
      await chrome.windows.update(tab.windowId, { focused: true });
      await chrome.tabs.update(n.tabId, { active: true });
      return;
    } catch (e) {
      // The tab is gone, so reopen the page below.
    }
  }
  if (n.url) chrome.tabs.create({ url: n.url });
}

// Walks from the chosen node back to the root and returns the path, oldest first.
function pathTo(n) {
  const byKey = Object.fromEntries(state.nodes.map((x) => [x.key, x]));
  const chain = [];
  const seen = new Set();
  for (let cur = n; cur && !seen.has(cur.key); cur = cur.parentKey ? byKey[cur.parentKey] : null) {
    seen.add(cur.key);
    chain.unshift(cur);
  }
  return chain;
}

function exportPath() {
  const n = selectedNode();
  if (!n) {
    flash('Click the node where you found your answer first.');
    return;
  }
  const chain = pathTo(n);
  const prompt = state.session.prompt || 'Research path';
  const lines = [
    `# ${prompt}`,
    '',
    `Path of ${chain.length} pages, ${fmtTime(chain.reduce((s, c) => s + c.dwellMs, 0))} total.`,
    '',
    ...chain.map((c, i) => `${i + 1}. [${c.title || c.url || 'untitled'}](${c.url}), ${fmtTime(c.dwellMs)}`),
  ];
  const md = lines.join('\n');

  const blob = new Blob([md], { type: 'text/markdown' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'rabbit-hole-path.md';
  a.click();
  navigator.clipboard?.writeText(md).catch(() => {});
  flash('Exported. The Markdown file downloaded and was copied to your clipboard.');
}

function renderSessions() {
  const sel = $('sessionSel');
  sel.replaceChildren();
  for (const s of state.sessionList) {
    const o = document.createElement('option');
    o.value = s.id;
    const when = new Date(s.startedAt).toLocaleDateString([], { month: 'short', day: 'numeric' });
    o.textContent = `${s.prompt || 'Untitled'} · ${when}${s.id === state.currentId ? ' (current)' : ''}`;
    sel.appendChild(o);
  }
  sel.value = viewingId || state.currentId;
}

async function loadState() {
  const msg = { type: 'GET_STATE' };
  if (viewingId) msg.sessionId = viewingId;
  const res = await chrome.runtime.sendMessage(msg);
  if (!res) return;
  // Hide this canvas tab itself from the map.
  const self = chrome.runtime.getURL('');
  state = { ...res, nodes: res.nodes.filter((n) => !(n.url || '').startsWith(self)) };

  if (!promptLoaded) {
    $('prompt').value = state.session.prompt || '';
    promptLoaded = true;
  }
  const readOnly = viewingId !== null;
  $('prompt').disabled = readOnly;
  $('savePrompt').disabled = readOnly;
  renderSessions();
  renderKeywords();
  render();
}

// ---- Wiring ----

$('replay').addEventListener('input', render);

$('play').addEventListener('click', () => {
  if (playTimer) {
    clearInterval(playTimer);
    playTimer = null;
    $('play').textContent = '▶ Play';
    return;
  }
  if (Number($('replay').value) >= 100) $('replay').value = 0;
  $('play').textContent = '❚❚ Pause';
  playTimer = setInterval(() => {
    const v = Number($('replay').value) + 1;
    $('replay').value = v;
    render();
    if (v >= 100) {
      clearInterval(playTimer);
      playTimer = null;
      $('play').textContent = '▶ Play';
    }
  }, 60);
});

$('savePrompt').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'SET_PROMPT', prompt: $('prompt').value.trim() });
  loadState();
});

$('newSession').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'NEW_SESSION', prompt: $('prompt').value.trim() });
  viewingId = null;
  selectedKey = null;
  promptLoaded = false;
  needsFit = true;
  loadState();
});

$('sessionSel').addEventListener('change', (e) => {
  viewingId = e.target.value === state.currentId ? null : e.target.value;
  selectedKey = null;
  promptLoaded = false;
  needsFit = true;
  loadState();
});

$('openBtn').addEventListener('click', () => {
  const n = selectedNode();
  if (n) openNode(n);
});

$('exportBtn').addEventListener('click', exportPath);

$('deadBtn').addEventListener('click', () => {
  const on = main.classList.toggle('hide-dead');
  $('deadBtn').textContent = on ? 'Show dead ends' : 'Hide dead ends';
});

$('fitBtn').addEventListener('click', () => fitView(true));

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    selectedKey = null;
    render();
  }
});

// ---- Feedback: teach the map what's on-topic ----

function setVerdictButtons(n) {
  const readOnly = viewingId !== null;
  $('onBtn').classList.toggle('chosen', n.verdict === 'on');
  $('offBtn').classList.toggle('chosen', n.verdict === 'off');
  $('onBtn').disabled = readOnly;
  $('offBtn').disabled = readOnly;
}

async function setVerdict(verdict) {
  const n = selectedNode();
  if (!n) {
    flash('Click a page first, then mark it.');
    return;
  }
  // Clicking the same button again clears the mark.
  await chrome.runtime.sendMessage({
    type: 'SET_VERDICT',
    key: n.key,
    verdict: n.verdict === verdict ? null : verdict,
  });
  loadState();
}

function renderKeywords() {
  const list = state.session.keywords || [];
  $('kwList').textContent = list.length ? list.join(' · ') : 'None yet. Add words that belong to this topic.';
  const readOnly = viewingId !== null;
  $('kwInput').disabled = readOnly;
  $('kwAdd').disabled = readOnly;
}

$('onBtn').addEventListener('click', () => setVerdict('on'));
$('offBtn').addEventListener('click', () => setVerdict('off'));

$('kwAdd').addEventListener('click', async () => {
  const added = $('kwInput').value.split(',').map((s) => s.trim()).filter(Boolean);
  if (!added.length) return;
  const current = state.session.keywords || [];
  await chrome.runtime.sendMessage({ type: 'SET_KEYWORDS', keywords: [...current, ...added] });
  $('kwInput').value = '';
  loadState();
});

loadState();
setInterval(loadState, 2000); // live updates while you browse
