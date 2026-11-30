// Reads the page title, main headings, and how far the reader has scrolled.
// Body text is never read or stored.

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

// ---- Focus alert: a small, dismissible card that slides in when you've drifted. ----

function showFocusAlert({ prompt, driftPct }) {
  if (document.getElementById('rh-alert')) return;

  const card = document.createElement('div');
  card.id = 'rh-alert';
  Object.assign(card.style, {
    position: 'fixed',
    right: '20px',
    bottom: '20px',
    zIndex: '2147483647',
    width: '320px',
    padding: '14px 16px',
    borderRadius: '14px',
    background: 'linear-gradient(160deg, #1d2333, #151a26)',
    color: '#eef1f7',
    font: '14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif',
    boxShadow: '0 16px 40px rgba(0,0,0,.4)',
    border: '1px solid #2c3550',
    opacity: '0',
    transform: 'translateY(24px) scale(.98)',
    transition: 'opacity .4s ease, transform .5s cubic-bezier(.2,.8,.2,1)',
  });

  const title = document.createElement('div');
  Object.assign(title.style, { fontWeight: '600', marginBottom: '6px' });
  title.textContent = 'Rabbit Hole: still on track?';

  const body = document.createElement('div');
  Object.assign(body.style, { opacity: '0.8', fontSize: '13px' });
  body.textContent = `This page looks about ${driftPct}% off your question: "${(prompt || '').slice(0, 120)}"`;

  const close = document.createElement('button');
  close.textContent = 'Got it';
  Object.assign(close.style, {
    marginTop: '10px',
    padding: '6px 12px',
    borderRadius: '8px',
    border: '1px solid #3a4666',
    background: '#7aa2ff',
    color: '#0b1020',
    fontWeight: '600',
    cursor: 'pointer',
    font: 'inherit',
  });

  card.append(title, body, close);
  document.documentElement.appendChild(card);

  requestAnimationFrame(() => {
    card.style.opacity = '1';
    card.style.transform = 'translateY(0) scale(1)';
  });

  const dismiss = () => {
    card.style.opacity = '0';
    card.style.transform = 'translateY(24px) scale(.98)';
    setTimeout(() => card.remove(), 500);
  };
  close.addEventListener('click', dismiss);
  setTimeout(dismiss, 15000);
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'FOCUS_ALERT') showFocusAlert(msg);
});

window.addEventListener('scroll', measureScroll, { passive: true });
sendMeta();
setInterval(sendMeta, 15000);
