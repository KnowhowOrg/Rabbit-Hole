// Drift scoring: compares the words in your question with the words on a page
// (its title, headings, and web address). No AI model needed, so it works offline.
// Returns 0 = matches your question, 1 = far off-topic, null = not enough text to judge.
// Later this can be swapped for AI embeddings; the rest of the app stays the same.

const STOP_WORDS = new Set(
  ('the and for are but not you all any can had her was one our out get has him his how its may new now ' +
    'who why what when with this that from have will your about into just more some than them they their ' +
    'there these those also very com org www html index').split(' ')
);

function wordCounts(text) {
  const counts = new Map();
  const words = (text || '').toLowerCase().match(/[a-z0-9]+/g) || [];
  for (const w of words) {
    if (w.length < 3 || STOP_WORDS.has(w)) continue;
    counts.set(w, (counts.get(w) || 0) + 1);
  }
  return counts;
}

function cosine(a, b) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const v of a.values()) na += v * v;
  for (const v of b.values()) nb += v * v;
  for (const [w, v] of a) if (b.has(w)) dot += v * b.get(w);
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

// Words from the web address, e.g. "recipes/sourdough-bread" -> "recipes sourdough bread".
function urlWords(url) {
  try {
    const u = new URL(url);
    return `${u.hostname} ${decodeURIComponent(u.pathname)}`.replace(/[^a-zA-Z0-9]+/g, ' ');
  } catch (e) {
    return '';
  }
}

function pageText(node) {
  return [node.title, ...(node.headings || []), urlWords(node.url)].join(' ');
}

function driftScore(prompt, node) {
  const question = wordCounts(prompt);
  const page = wordCounts(pageText(node));
  if (!question.size || !page.size) return null;
  // Word overlap is usually low even for relevant pages, so stretch it. Tune this number later.
  const similarity = Math.min(1, cosine(question, page) * 2.5);
  return 1 - similarity;
}
