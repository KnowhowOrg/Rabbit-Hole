// Topic matching (v3). Shared by the background worker and the map page.
//
// How a page gets its score:
//   1. Symbols and Greek letters are turned into words (ε₀ -> "epsilon").
//   2. Related words are grouped into topic clusters (permittivity, vacuum, epsilon -> one idea).
//   3. The session's topic profile is built from your question, your keywords,
//      and the searches you ran that match the question.
//   4. Each page is compared to that profile. Your on/off-topic feedback always wins.
//
// Honest limit: this matches words and clusters, not full meaning. Add clusters or
// keywords for your subjects to improve accuracy. An AI model would do better later.

// Greek letters and symbols that show up in science searches.
const SYMBOL_WORDS = {
  'α': 'alpha', 'β': 'beta', 'γ': 'gamma', 'δ': 'delta', 'Δ': 'delta', 'ε': 'epsilon', 'ϵ': 'epsilon',
  'ζ': 'zeta', 'η': 'eta', 'θ': 'theta', 'λ': 'lambda', 'μ': 'mu', 'ν': 'nu', 'π': 'pi', 'ρ': 'rho',
  'σ': 'sigma', 'τ': 'tau', 'φ': 'phi', 'ω': 'omega', 'Ω': 'omega', 'χ': 'chi', 'ψ': 'psi', 'ħ': 'hbar',
};

// Topic clusters: words in the same list are treated as the same idea.
// The first word is the cluster's label. Add your own lists for any subject.
const TOPIC_CLUSTERS = [
  ['electromagnetism', 'electric', 'electrical', 'electricity', 'electrostatic', 'electromagnetic',
    'magnetic', 'magnetism', 'charge', 'charges', 'coulomb', 'field', 'fields', 'potential', 'voltage',
    'volt', 'volts', 'capacitor', 'capacitance', 'current', 'resistance', 'ohm', 'permittivity',
    'epsilon', 'varepsilon', 'vacuum', 'permeability', 'maxwell', 'gauss', 'flux', 'dielectric'],
  ['sourdough', 'bread', 'dough', 'starter', 'loaf', 'yeast', 'baking', 'bake', 'flour', 'crumb',
    'proofing', 'ferment', 'fermentation', 'levain'],
  ['calculus', 'derivative', 'derivatives', 'integral', 'integrals', 'limit', 'limits',
    'differentiation', 'integration'],
  ['cooking', 'recipe', 'recipes', 'kitchen'],
];

const CLUSTER_OF = new Map();
for (const cluster of TOPIC_CLUSTERS) for (const w of cluster) CLUSTER_OF.set(w, cluster[0]);

// Words that carry no topic, plus generic web words.
const STOP = new Set(
  ('the and for are but not you all any can had her was one our out get has him his how its may new now ' +
    'who why what when with this that from have will your about into just more some than them they their ' +
    'there these those also very com org www html index search google bing duckduckgo yahoo youtube ' +
    'wikipedia page pages news home is of to in on at by be it an as or if do does did so we me my i a ' +
    'value values find best top free online').split(/\s+/)
);

// Turns text into lowercase words. Symbols become words; digits and punctuation are dropped.
function words(text) {
  let t = String(text || '');
  for (const [ch, name] of Object.entries(SYMBOL_WORDS)) t = t.split(ch).join(` ${name} `);
  t = t.replace(/\\([a-zA-Z]+)/g, ' $1 ').toLowerCase(); // LaTeX: \varepsilon -> varepsilon
  return t.match(/[a-z]+/g) || [];
}

// Words -> topic counts. Related words merge into one cluster label.
function concepts(text) {
  const counts = new Map();
  for (const w of words(text)) {
    if (w.length < 3 || STOP.has(w)) continue;
    const c = CLUSTER_OF.get(w) || w;
    counts.set(c, (counts.get(c) || 0) + 1);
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

// Search-engine links carry the query in the web address, e.g. google.com/search?q=...
const SEARCH_PARAMS = [
  ['google.', 'q'], ['bing.com', 'q'], ['duckduckgo.com', 'q'],
  ['yahoo.com', 'p'], ['youtube.com', 'search_query'], ['wikipedia.org', 'search'],
];

function searchQueryOf(url) {
  try {
    const u = new URL(url);
    for (const [host, param] of SEARCH_PARAMS) {
      if (u.hostname.includes(host)) {
        const q = u.searchParams.get(param);
        if (q) return q;
      }
    }
  } catch (e) {
    // Not a valid URL, so there's no search query.
  }
  return '';
}

// Everything we know about a page, as one text: title, headings, web address, and search query.
function pageContext(node) {
  let host = '';
  let path = '';
  try {
    const u = new URL(node.url);
    host = u.hostname;
    path = decodeURIComponent(u.pathname);
  } catch (e) {
    // Empty or invalid URL.
  }
  return [node.title, ...(node.headings || []), host, path, searchQueryOf(node.url)].join(' ');
}

// Builds the session's topic profile from the question, keywords, and matching searches.
function buildProfile(session, nodes) {
  const profile = new Map();
  const add = (counts, weight) => {
    for (const [c, n] of counts) profile.set(c, (profile.get(c) || 0) + n * weight);
  };

  // The question and keywords are the core of the topic.
  add(concepts(session.prompt), 3);
  for (const k of session.keywords || []) add(concepts(k), 3);

  // A search counts toward the topic if it matches the topic so far.
  const base = new Map(profile);
  for (const n of nodes) {
    if (n.verdict === 'on') add(concepts(`${n.title} ${searchQueryOf(n.url)}`), 2);
    const q = concepts(searchQueryOf(n.url));
    if (q.size && cosine(base, q) >= 0.3) add(q, 2);
  }
  return profile;
}

// Returns a scoring function for one session: score(node) -> { drift, matched }.
//   drift: 0 = on-topic, 1 = far off-topic, null = not enough information yet.
//   matched: the topic words this page shares with the session, for explanations.
function makeScorer(session, nodes) {
  const profile = buildProfile(session, nodes);
  return (node) => {
    if (node.verdict === 'on') return { drift: 0, matched: ['you marked this on-topic'] };
    if (node.verdict === 'off') return { drift: 1, matched: ['you marked this off-topic'] };
    const page = concepts(pageContext(node));
    if (!profile.size || !page.size) return { drift: null, matched: [] };
    const relevance = Math.min(1, cosine(profile, page) * 2); // stretched so partial matches count
    const matched = [...page.keys()].filter((c) => profile.has(c));
    return { drift: 1 - relevance, matched };
  };
}
