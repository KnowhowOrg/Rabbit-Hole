// Rabbit Hole - background worker (v3).
// Tracks which tab opened which, time spent per tab, and whether you've drifted off-topic.
// The browser can put this worker to sleep at any time, so everything is saved right away.

importScripts('drift.js');

const DRIFT_THRESHOLD = 0.75;            // 0 = on-topic, 1 = far off
const WARN_AFTER_MS = 25 * 1000;         // stay off-topic this long before a gentle check-in
const WARN_COOLDOWN_MS = 3 * 60 * 1000;  // never nudge more than once every 3 minutes
const MUTE_AFTER_VERDICT_MS = 5 * 60 * 1000;

let queue = Promise.resolve();
// Runs one storage job at a time so two quick events can't overwrite each other.
function serial(job) {
  const run = queue.then(job, job);
  queue = run.catch(() => {});
  return run;
}

const keyFor = (sessionId, tabId) => `${sessionId}:${tabId}`;

// Sessions live in local storage so they survive browser restarts.
async function getSession() {
  const { session } = await chrome.storage.local.get('session');
  return session || newSession('');
}

async function newSession(prompt) {
  const { session: old, sessions = [] } = await chrome.storage.local.get(['session', 'sessions']);
  if (old) sessions.unshift(old);
  const session = { id: crypto.randomUUID(), startedAt: Date.now(), prompt, keywords: [] };
  await chrome.storage.local.set({ session, sessions: sessions.slice(0, 50) });
  await chrome.storage.session.set({ activeKey: null, activeSince: 0, driftSince: null, alertedFor: null });
  return session;
}

async function getNodes() {
  const { nodes = {} } = await chrome.storage.local.get('nodes');
  return nodes;
}

async function sessionNodes(sessionId) {
  return Object.values(await getNodes()).filter((n) => n.sessionId === sessionId);
}

// Creates the node for a tab if it doesn't exist, then applies a patch.
// patch can be an object, or a function that receives the current node.
function touchNode(tabId, patch = {}, parentTabId = null) {
  return serial(async () => {
    const session = await getSession();
    const nodes = await getNodes();
    const key = keyFor(session.id, tabId);
    const node = nodes[key] ?? {
      key,
      sessionId: session.id,
      tabId,
      parentKey: null,
      url: '',
      title: '',
      headings: [],
      openedAt: Date.now(),
      dwellMs: 0,
      scrollMax: 0,
      closed: false,
      verdict: null,
    };
    if (parentTabId != null && parentTabId !== tabId && !node.parentKey) {
      node.parentKey = keyFor(session.id, parentTabId);
    }
    Object.assign(node, typeof patch === 'function' ? patch(node) : patch);
    nodes[key] = node;
    await chrome.storage.local.set({ nodes });
  });
}

// Adds the time since the last tick to whichever tab is active.
async function flushDwell() {
  const { activeKey, activeSince } = await chrome.storage.session.get(['activeKey', 'activeSince']);
  const now = Date.now();
  if (activeKey && activeSince) {
    const nodes = await getNodes();
    if (nodes[activeKey]) {
      nodes[activeKey].dwellMs += now - activeSince;
      await chrome.storage.local.set({ nodes });
    }
  }
  return now;
}

function setActiveTab(tabId) {
  return serial(async () => {
    const now = await flushDwell();
    const session = await getSession();
    await chrome.storage.session.set({
      activeKey: tabId == null ? null : keyFor(session.id, tabId),
      activeSince: now,
      driftSince: null,
      alertedFor: null,
    });
  });
}

// If the active page has been off-topic for a while, gently check in with that tab.
async function checkDrift(now) {
  const { activeKey, driftSince, alertedFor, lastWarnAt = 0, mutedUntil = 0 } =
    await chrome.storage.session.get(['activeKey', 'driftSince', 'alertedFor', 'lastWarnAt', 'mutedUntil']);
  if (!activeKey) return;

  const session = await getSession();
  const nodes = await sessionNodes(session.id);
  const node = nodes.find((n) => n.key === activeKey);
  const d = node ? makeScorer(session, nodes)(node).drift : null;

  if (d == null || d < DRIFT_THRESHOLD) {
    if (driftSince) await chrome.storage.session.set({ driftSince: null, alertedFor: null });
    return;
  }

  const since = driftSince || now;
  if (!driftSince) await chrome.storage.session.set({ driftSince: since });

  const quietEnough = now - lastWarnAt > WARN_COOLDOWN_MS && now > mutedUntil;
  if (now - since >= WARN_AFTER_MS && alertedFor !== since && quietEnough) {
    await chrome.storage.session.set({ alertedFor: since, lastWarnAt: now });
    chrome.tabs
      .sendMessage(node.tabId, {
        type: 'FOCUS_ALERT',
        topic: session.prompt || 'your question',
        driftPct: Math.round(d * 100),
      })
      .catch(() => {}); // browser pages can't receive messages; safe to ignore
  }
}

// Runs every 30 seconds so long sessions are never lost if the worker sleeps.
function heartbeat() {
  return serial(async () => {
    const now = await flushDwell();
    await chrome.storage.session.set({ activeSince: now });
    await checkDrift(now);
  });
}

// Sets (or clears) your on/off-topic verdict on one page.
function setVerdictByKey(key, verdict) {
  return serial(async () => {
    const nodes = await getNodes();
    if (!nodes[key]) return;
    nodes[key].verdict = verdict || null;
    await chrome.storage.local.set({ nodes });
  });
}

chrome.alarms.create('heartbeat', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'heartbeat') heartbeat();
});

// Clicking the toolbar icon opens the map.
chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: chrome.runtime.getURL('canvas.html') });
});

// Lineage: a link opened into a new tab remembers the tab it came from.
chrome.webNavigation.onCreatedNavigationTarget.addListener((d) => {
  touchNode(d.tabId, {}, d.sourceTabId);
});

chrome.tabs.onCreated.addListener((tab) => {
  touchNode(tab.id, { url: tab.pendingUrl || tab.url || '' }, tab.openerTabId ?? null);
});

// Navigating inside the same tab keeps the same node but resets the page details.
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.url) touchNode(tabId, { url: info.url, title: '', headings: [], scrollMax: 0 });
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await touchNode(tabId, { closed: true });
  const { activeKey } = await chrome.storage.session.get('activeKey');
  const session = await getSession();
  if (activeKey === keyFor(session.id, tabId)) await setActiveTab(null);
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  await touchNode(tabId, {});
  await setActiveTab(tabId);
});

chrome.windows.onFocusChanged.addListener(async (windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) return setActiveTab(null);
  const [tab] = await chrome.tabs.query({ active: true, windowId });
  if (tab) {
    await touchNode(tab.id, { url: tab.url || '' });
    await setActiveTab(tab.id);
  }
});

// Messages from content scripts (page details, alert answers) and from the map page.
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  (async () => {
    if (msg.type === 'PAGE_META' && sender.tab) {
      await touchNode(sender.tab.id, (n) => ({
        url: sender.tab.url || n.url,
        title: msg.title,
        headings: msg.headings,
        scrollMax: Math.max(n.scrollMax, msg.scrollMax),
      }));
      return reply({ ok: true });
    }

    // "Still on topic" button on the warning card.
    if (msg.type === 'VERDICT_HERE' && sender.tab) {
      const session = await getSession();
      await setVerdictByKey(keyFor(session.id, sender.tab.id), msg.verdict);
      await chrome.storage.session.set({ driftSince: null, alertedFor: null, mutedUntil: Date.now() + MUTE_AFTER_VERDICT_MS });
      return reply({ ok: true });
    }

    // "Dismiss" on the warning card: quiet reminders for a while.
    if (msg.type === 'MUTE') {
      await chrome.storage.session.set({ mutedUntil: Date.now() + MUTE_AFTER_VERDICT_MS });
      return reply({ ok: true });
    }

    // On-topic / off-topic buttons on the map.
    if (msg.type === 'SET_VERDICT') {
      await setVerdictByKey(msg.key, msg.verdict);
      return reply({ ok: true });
    }

    if (msg.type === 'SET_KEYWORDS') {
      const session = await getSession();
      session.keywords = msg.keywords.map((k) => k.trim()).filter(Boolean).slice(0, 30);
      await serial(() => chrome.storage.local.set({ session }));
      return reply({ ok: true });
    }

    if (msg.type === 'GET_STATE') {
      const current = await getSession();
      const { sessions = [] } = await chrome.storage.local.get('sessions');
      const session =
        msg.sessionId && msg.sessionId !== current.id
          ? sessions.find((s) => s.id === msg.sessionId) || current
          : current;
      const nodes = await sessionNodes(session.id);
      const { activeKey } = await chrome.storage.session.get('activeKey');
      const sessionList = [current, ...sessions].map(({ id, prompt, startedAt }) => ({ id, prompt, startedAt }));
      return reply({
        session,
        currentId: current.id,
        sessionList,
        nodes,
        activeKey: session.id === current.id ? activeKey : null,
      });
    }

    if (msg.type === 'SET_PROMPT') {
      await serial(async () => {
        const session = await getSession();
        session.prompt = msg.prompt;
        await chrome.storage.local.set({ session });
      });
      return reply({ ok: true });
    }

    if (msg.type === 'NEW_SESSION') {
      await serial(() => newSession(msg.prompt || ''));
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      if (tab) {
        await touchNode(tab.id, {});
        await setActiveTab(tab.id);
      }
      return reply({ ok: true });
    }

    reply({ ok: false });
  })();
  return true; // keeps the message channel open for the async reply
});
