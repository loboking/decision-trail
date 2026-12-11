// Text helpers: turn Confluence storage-format HTML into plain sentences,
// normalise text for exact-quote matching, and pull decision candidates
// out of a document with simple, explainable rules.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', mdash: '—', ndash: '–', hellip: '…' };

/** Storage-format (XHTML) -> plain text, keeping block boundaries as new lines. */
export function storageToText(html) {
  if (!html) return '';
  let s = String(html);
  // drop macros' parameter blobs and CDATA wrappers but keep their text bodies
  s = s.replace(/<ac:parameter[^>]*>[\s\S]*?<\/ac:parameter>/gi, ' ');
  s = s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  // block-level tags become line breaks so sentences never run across paragraphs
  s = s.replace(/<\/(p|li|h[1-6]|tr|div|blockquote|pre|td|th)>/gi, '\n');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<[^>]+>/g, '');
  s = s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : ' '; }
    return ENTITIES[e.toLowerCase()] ?? ' ';
  });
  return s.split('\n').map(l => l.replace(/[ \t ]+/g, ' ').trim()).filter(Boolean).join('\n');
}

/** Normalise for comparison: unify quotes/dashes/whitespace, lower-case. */
export function norm(s) {
  return String(s || '')
    .replace(/[‘’‛′]/g, "'")
    .replace(/[“”‟″]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** True when `quote` still appears, word for word, in `text`. */
export function containsQuote(text, quote) {
  const q = norm(quote);
  if (q.length < 12) return false; // too short to be meaningful evidence
  return norm(text).includes(q);
}

/** Split plain text into sentences, never crossing a line (paragraph) boundary. */
export function sentences(text) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    const parts = line.split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/);
    for (const p of parts) { const t = p.trim(); if (t.length > 0) out.push(t); }
  }
  return out;
}

const DECISION_RE = /\b(we|the team|team|it was)\s+(have\s+|has\s+)?(decided|agreed|chose|chosen|opted|settled on|selected|picked|are going with|will go with|will use|will keep|will not|won't|decided to)\b|^\s*(decision|decided|resolution|outcome)\s*[:\-–]|\bgoing forward,?\s+we\b|\bwe will (use|keep|adopt|switch|move|stay|retry|store|ship|drop|limit|cap|require|support)\b/i;
const WHY_RE = /\b(because|since|due to|so that|given that|in order to|as a result|the reason|this avoids|this keeps|this prevents|to avoid|to keep|to prevent)\b/i;
const REVISIT_RE = /\b(revisit|reconsider|re-evaluate|reevaluate|review again|until|unless|if (?:[^.]{0,80})(changes|exceeds|drops|grows|increases|decreases|falls|rises|ships|lands|becomes))\b/i;

/**
 * Rule-based candidate finder. It only proposes; a person approves.
 * Each candidate quotes one exact sentence from the source so it can be re-checked later.
 */
export function extractCandidates(text, max = 8) {
  const ss = sentences(text);
  const out = [];
  for (let i = 0; i < ss.length && out.length < max; i++) {
    const s = ss[i];
    if (s.length < 20 || s.length > 400 || !DECISION_RE.test(s)) continue;
    let decision = s;
    let rationale = '';
    const m = s.match(/^(.{15,}?)[,;]?\s+(because|so that)\s+(.{10,})$/i);
    if (m) { decision = m[1].replace(/[,;]\s*$/, '') + '.'; rationale = m[3].charAt(0).toUpperCase() + m[3].slice(1); }
    else if (WHY_RE.test(s)) rationale = s;
    if (!rationale) for (let j = i + 1; j <= i + 2 && j < ss.length; j++) { if (DECISION_RE.test(ss[j])) break; if (WHY_RE.test(ss[j])) { rationale = ss[j]; break; } }
    let revisit = '';
    for (let j = i; j <= i + 3 && j < ss.length; j++) if (REVISIT_RE.test(ss[j]) && ss[j] !== rationale) { revisit = ss[j]; break; }
    out.push({ decision, quote: s, rationale, revisitWhen: revisit });
  }
  return out;
}

/** Find Confluence page ids in a URL (several Confluence URL shapes). */
export function pageIdFromUrl(url) {
  const u = String(url || '');
  let m = u.match(/\/pages\/(?:edit-v2\/|viewpage\.action\?pageId=)?(\d{3,})/i) || u.match(/[?&]pageId=(\d{3,})/i) || u.match(/\/wiki\/x\/[A-Za-z0-9_-]+/);
  if (!m) return null;
  return m[1] || null;
}

/** Stable short hash for de-duplicating quotes. */
export function hash(s) {
  let h = 2166136261;
  const t = norm(s);
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}
