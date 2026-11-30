// Reads the page title, main headings, and scroll depth. Body text is never read or stored.
// Also shows the small check-in card when you've wandered off-topic.

let scrollMax = 0;

function measureScroll() {
  const total = document.documentElement.scrollHeight - window.innerHeight;
  if (total > 0) scrollMax = Math.max(scrollMax, window.scrollY / total);
}

function sendMeta() {
  measureScroll();
  const headings = [...document.querySelectorAll('h1, h2')]
    .map((h) => h.textContent.trim())
    .filter(Boolean)
    .slice(0, 12);
  try {
    chrome.runtime
      .sendMessage({ type: 'PAGE_META', title: document.title, headings, scrollMax })
      .catch(() => {});
  } catch (e) {
    // The extension was reloaded while this page was open. Refreshing the page fixes it.
  }
}

// ---- Check-in card: appears gently in the corner, never blocks the page. ----

function sendQuietly(message) {
  try {
    chrome.runtime.sendMessage(message).catch(() => {});
  } catch (e) {
    // Extension reloaded; nothing to do.
  }
}

function showCheckIn({ topic, driftPct }) {
  if (document.getElementById('rh-checkin')) return;

  const card = document.createElement('div');
  card.id = 'rh-checkin';
  Object.assign(card.style, {
    position: 'fixed',
    right: '20px',
    bottom: '20px',
    zIndex: '2147483647',
    width: '300px',
    padding: '14px 16px',
    borderRadius: '14px',
    background: 'linear-gradient(160deg, #1d2333, #151a26)',
    color: '#eef1f7',
    font: '14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif',
    boxShadow: '0 16px 40px rgba(0,0,0,.4)',
    border: '1px solid #2c3550',
    opacity: '0',
    transform: 'translateY(16px)',
    transition: 'opacity .4s ease, transform .5s cubic-bezier(.2,.8,.2,1)',
  });

  const title = document.createElement('div');
  Object.assign(title.style, { fontWeight: '600', marginBottom: '6px' });
  title.textContent = 'Quick check: still on topic?';

  const body = document.createElement('div');
  Object.assign(body.style, { opacity: '0.8', fontSize: '13px' });
  body.textContent = `This page looks like about ${driftPct}% away from "${String(topic).slice(0, 80)}".`;

  const buttonStyle = {
    marginTop: '10px',
    marginRight: '6px',
    padding: '6px 12px',
    borderRadius: '8px',
    border: '1px solid #3a4666',
    background: 'transparent',
    color: '#eef1f7',
    font: 'inherit',
    cursor: 'pointer',
  };

  const onTopic = document.createElement('button');
  onTopic.textContent = 'Still on topic';
  Object.assign(onTopic.style, buttonStyle, { background: '#7aa2ff', color: '#0b1020', fontWeight: '600', border: 'none' });

  const dismiss = document.createElement('button');
  dismiss.textContent = 'Dismiss';
  Object.assign(dismiss.style, buttonStyle);

  card.append(title, body, onTopic, dismiss);
  document.documentElement.appendChild(card);

  requestAnimationFrame(() => {
    card.style.opacity = '1';
    card.style.transform = 'translateY(0)';
  });

  const close = () => {
    card.style.opacity = '0';
    card.style.transform = 'translateY(16px)';
    setTimeout(() => card.remove(), 500);
  };

  onTopic.addEventListener('click', () => {
    sendQuietly({ type: 'VERDICT_HERE', verdict: 'on' });
    close();
  });
  dismiss.addEventListener('click', () => {
    sendQuietly({ type: 'MUTE' });
    close();
  });
  setTimeout(close, 20000); // fades away on its own if you ignore it
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'FOCUS_ALERT') showCheckIn(msg);
});

window.addEventListener('scroll', measureScroll, { passive: true });
sendMeta();
setInterval(sendMeta, 15000);
