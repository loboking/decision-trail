// Business logic shared by the UI resolvers, the Rovo actions and the page-updated trigger.
import { getIssue, saveIssue, getDecision, getDecisions, saveDecision, createDecision, decisionsForPage, allDecisions, newId, addHistory, linkPage } from './store';
import { fetchPage, canReadPage, canSeeIssue, remoteLinkedPages } from './confluence';
import { extractCandidates, containsQuote, pageIdFromUrl, hash, norm } from './text';

const now = () => new Date().toISOString();

/** Sources = pages the team attached to this issue + pages linked from Jira ("Link Confluence page"). */
export async function listSources(issueKey) {
  const issue = await getIssue(issueKey);
  const remote = await remoteLinkedPages(issueKey);
  const map = new Map();
  for (const s of issue.sources) map.set(s.pageId, { ...s, via: 'attached' });
  for (const r of remote) if (!map.has(r.pageId)) map.set(r.pageId, { ...r, via: 'jira-link' });
  return [...map.values()];
}

export async function addSource(issueKey, url, accountId) {
  if (!(await canSeeIssue(issueKey))) return { ok: false, error: 'You cannot open this issue.' };
  const pageId = /^\d+$/.test(String(url).trim()) ? String(url).trim() : pageIdFromUrl(url);
  if (!pageId) return { ok: false, error: 'That does not look like a Confluence page link. Paste the full page URL (it contains /pages/<number>/).' };
  const page = await fetchPage(pageId);
  if (!page.ok) return { ok: false, error: page.status === 404 || page.status === 403 ? 'You cannot open that page, or it does not exist on this site.' : `Could not read that page (HTTP ${page.status}).` };
  const issue = await getIssue(issueKey);
  if (!issue.sources.some(s => s.pageId === pageId)) issue.sources.push({ pageId, title: page.title, url: page.base + page.webui, addedBy: accountId || null, addedAt: now() });
  await saveIssue(issueKey, issue);
  return { ok: true, page: { pageId, title: page.title } };
}

export async function removeSource(issueKey, pageId) {
  if (!(await canSeeIssue(issueKey))) return { ok: false, error: 'You cannot open this issue.' };
  if (!(await canReadPage(pageId))) return { ok: false, error: 'You need access to that page to remove it.' };
  const issue = await getIssue(issueKey);
  issue.sources = issue.sources.filter(s => s.pageId !== pageId);
  await saveIssue(issueKey, issue);
  return { ok: true };
}

/** What a viewer who cannot open the source page may see: that a decision exists, nothing from the page. */
export function redact(d) {
  return { id: d.id, issueKey: d.issueKey, status: d.status, hidden: true, updatedAt: d.updatedAt, title: '', rationale: '', revisitWhen: '', quote: '', source: null, history: [], reviewReason: '' };
}

/** Can the current user act on this decision? Needs the issue and, if any, the source page. */
async function mayAct(issueKey, d) {
  if (!(await canSeeIssue(issueKey))) return false;
  if (d.source && d.source.pageId && !(await canReadPage(d.source.pageId))) return false;
  return true;
}

// Allowed status changes. Anything else is refused on the server.
const TRANSITIONS = {
  approve: ['proposed'],
  dismiss: ['proposed', 'active', 'needs-review'],
  supersede: ['active', 'needs-review'],
  reopen: ['superseded', 'dismissed'],
  reconfirm: ['needs-review']
};

/** Build the panel state; anything taken from a page the viewer cannot open is withheld. */
export async function issueState(issueKey) {
  if (!(await canSeeIssue(issueKey))) return { issueKey, sources: [], decisions: [], counts: {}, error: 'You cannot open this issue.' };
  const issue = await getIssue(issueKey);
  await scrubLegacy(issue, issueKey);
  const allSources = await listSources(issueKey);
  // Cheap check on open: only pages whose version moved since the last verification are compared again.
  try { await verifyDecisions(await getDecisions(issue.decisions)); } catch (e) { /* never block the panel */ }
  const decisions = (await getDecisions(issue.decisions)).filter(d => d.status !== 'dismissed');
  const readable = {};
  for (const d of decisions) {
    const pid = d.source && d.source.pageId;
    if (pid && readable[pid] === undefined) readable[pid] = await canReadPage(pid);
  }
  for (const s of allSources) if (readable[s.pageId] === undefined) readable[s.pageId] = await canReadPage(s.pageId);
  const sources = allSources.map(s => readable[s.pageId] ? s : { pageId: s.pageId, title: '', url: '', via: s.via, hidden: true });
  const visible = decisions.map(d => {
    const pid = d.source && d.source.pageId;
    return pid && !readable[pid] ? redact(d) : d;
  });
  const order = { 'needs-review': 0, proposed: 1, active: 2, superseded: 3 };
  visible.sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9) || String(b.updatedAt).localeCompare(String(a.updatedAt)));
  const counts = { active: 0, proposed: 0, 'needs-review': 0, superseded: 0 };
  for (const d of visible) counts[d.status] = (counts[d.status] || 0) + 1;
  return { issueKey, sources, decisions: visible, counts };
}

function baseDecision(issueKey, projectKey, fields, origin, accountId, page) {
  return {
    id: newId(), issueKey, projectKey: projectKey || String(issueKey).split('-')[0],
    title: String(fields.decision || '').slice(0, 400),
    rationale: String(fields.rationale || '').slice(0, 600),
    revisitWhen: String(fields.revisitWhen || '').slice(0, 400),
    quote: String(fields.quote || '').slice(0, 600),
    quoteHash: fields.quote ? hash(fields.quote) : null,
    source: page ? { pageId: page.pageId, title: page.title, url: page.base + page.webui, version: page.version } : null,
    status: 'proposed', origin, createdBy: accountId || null, createdAt: now(), updatedAt: now(),
    lastVerifiedVersion: page ? page.version : null, lastVerifiedAt: page ? now() : null, history: []
  };
}

/** Rule-based scan of every source page. Adds new candidates as "proposed". */
export async function scan(issueKey, projectKey, accountId) {
  if (!(await canSeeIssue(issueKey))) return { ok: false, error: 'You cannot open this issue.' };
  const sources = await listSources(issueKey);
  if (!sources.length) return { ok: false, error: 'Attach at least one Confluence page first.' };
  const issue = await getIssue(issueKey);
  const existing = await getDecisions(issue.decisions);
  const seen = new Set(existing.map(d => d.quoteHash).filter(Boolean));
  let added = 0; const unreadable = [];
  for (const s of sources) {
    const page = await fetchPage(s.pageId);
    if (!page.ok) { unreadable.push(`an attached page you cannot open (HTTP ${page.status})`); continue; }
    for (const c of extractCandidates(page.text)) {
      const h = hash(c.quote); if (seen.has(h)) continue; seen.add(h);
      const d = baseDecision(issueKey, projectKey, c, 'scanner', accountId, page);
      addHistory(d, 'proposed', accountId, `Found in "${page.title}" v${page.version} by the rule scanner`);
      await createDecision(d); added++;
    }
  }
  return { ok: true, added, unreadable };
}

/** Proposals coming from the Rovo agent: every quote must exist word for word in its page. */
export async function proposeFromAgent(issueKey, proposals, accountId) {
  const accepted = [], rejected = [];
  const issue = await getIssue(issueKey);
  const existing = await getDecisions(issue.decisions);
  const seen = new Set(existing.map(d => d.quoteHash).filter(Boolean));
  const sources = await listSources(issueKey);
  const allowed = new Set(sources.map(s => String(s.pageId)));
  const pages = {};
  for (const p of proposals.slice(0, 12)) {
    const pid = String(p.pageId || '');
    if (!allowed.has(pid)) { rejected.push({ decision: p.decision, reason: 'page is not a source of this issue' }); continue; }
    if (!pages[pid]) pages[pid] = await fetchPage(pid);
    const page = pages[pid];
    if (!page.ok) { rejected.push({ decision: p.decision, reason: 'page not readable by you' }); continue; }
    if (!p.quote || !containsQuote(page.text, p.quote)) { rejected.push({ decision: p.decision, reason: 'quote not found word for word in the page' }); continue; }
    if (!p.decision || String(p.decision).length < 8) { rejected.push({ decision: p.decision, reason: 'decision text missing' }); continue; }
    const h = hash(p.quote);
    if (seen.has(h)) { rejected.push({ decision: p.decision, reason: 'already on the trail' }); continue; }
    seen.add(h);
    const d = baseDecision(issueKey, null, p, 'rovo', accountId, page);
    addHistory(d, 'proposed', accountId, `Proposed by Rovo from "${page.title}" v${page.version}; quote verified`);
    await createDecision(d);
    accepted.push({ id: d.id, decision: d.title });
  }
  return { accepted, rejected };
}

export async function addManual(issueKey, projectKey, fields, accountId) {
  if (!(await canSeeIssue(issueKey))) return { ok: false, error: 'You cannot open this issue.' };
  let page = null;
  if (fields.sourceUrl) {
    const pid = /^\d+$/.test(fields.sourceUrl) ? fields.sourceUrl : pageIdFromUrl(fields.sourceUrl);
    if (!pid) return { ok: false, error: 'Source must be a Confluence page link.' };
    page = await fetchPage(pid);
    if (!page.ok) return { ok: false, error: 'You cannot open that source page.' };
    if (fields.quote && !containsQuote(page.text, fields.quote)) return { ok: false, error: 'That quote does not appear word for word in the page. Copy one sentence exactly.' };
  }
  if (!fields.decision || fields.decision.trim().length < 5) return { ok: false, error: 'Write the decision in a short sentence.' };
  const d = baseDecision(issueKey, projectKey, fields, 'manual', accountId, page);
  if (!page) d.quote = '';
  d.status = 'active'; d.approvedBy = accountId; d.approvedAt = now();
  addHistory(d, 'recorded', accountId, page ? `Linked to "${page.title}" v${page.version}` : 'No source page');
  await createDecision(d);
  if (page) { const issue = await getIssue(issueKey); if (!issue.sources.some(s => s.pageId === page.pageId)) { issue.sources.push({ pageId: page.pageId, title: page.title, url: page.base + page.webui, addedBy: accountId, addedAt: now() }); await saveIssue(issueKey, issue); } }
  return { ok: true, id: d.id };
}

export async function edit(issueKey, id, patch, accountId) {
  const d = await getDecision(id);
  if (!d || d.issueKey !== issueKey) return { ok: false, error: 'Decision not found on this issue.' };
  if (!(await mayAct(issueKey, d))) return { ok: false, error: 'You need access to this issue and its source page to change this decision.' };
  if (typeof patch.quote === 'string' && patch.quote.trim() && patch.quote.trim() !== d.quote) {
    if (!d.source || !d.source.pageId) return { ok: false, error: 'This decision has no source page to quote.' };
    const page = await fetchPage(d.source.pageId);
    if (!page.ok) return { ok: false, error: 'Could not read the source page right now. Try again.' };
    if (!containsQuote(page.text, patch.quote)) return { ok: false, error: 'That quote does not appear word for word in the current page. Copy one sentence exactly.' };
    d.quote = patch.quote.trim().slice(0, 600); d.quoteHash = hash(d.quote);
    d.lastVerifiedVersion = page.version; d.source.version = page.version; d.source.title = page.title; d.lastVerifiedAt = now();
    addHistory(d, 'quote-updated', accountId, `New quote verified in "${page.title}" v${page.version}`);
  }
  for (const k of ['title', 'rationale', 'revisitWhen']) if (typeof patch[k] === 'string') d[k] = patch[k].slice(0, 600);
  d.updatedAt = now(); addHistory(d, 'edited', accountId);
  await saveDecision(d);
  return { ok: true };
}

/** approve | dismiss | supersede | reconfirm | reopen */
export async function act(issueKey, id, action, accountId, note) {
  const d = await getDecision(id);
  if (!d || d.issueKey !== issueKey) return { ok: false, error: 'Decision not found on this issue.' };
  if (!TRANSITIONS[action]) return { ok: false, error: 'Unknown action' };
  if (!TRANSITIONS[action].includes(d.status)) return { ok: false, error: `Cannot ${action} a decision that is ${d.status}.` };
  if (!(await mayAct(issueKey, d))) return { ok: false, error: 'You need access to this issue and its source page to change this decision.' };
  if ((action === 'approve' || action === 'reconfirm') && d.source && d.source.pageId && d.quote) {
    // The quoted sentence must be in the current page before anything becomes active.
    const page = await fetchPage(d.source.pageId);
    if (!page.ok) return { ok: false, error: 'Could not read the source page right now. Try again.' };
    if (!containsQuote(page.text, d.quote)) return { ok: false, error: 'The quoted sentence is not in the current page. Use Edit to quote the new sentence, or ' + (d.approvedAt ? 'mark the decision superseded.' : 'dismiss it.') };
    d.lastVerifiedVersion = page.version; d.source.version = page.version; d.source.title = page.title; d.lastVerifiedAt = now();
  }
  if (action === 'approve') { d.status = 'active'; d.approvedBy = accountId; d.approvedAt = now(); d.reviewReason = null; }
  else if (action === 'dismiss') d.status = 'dismissed';
  else if (action === 'supersede') d.status = 'superseded';
  else if (action === 'reopen') d.status = 'proposed';
  else if (action === 'reconfirm') {
    // The team looked at the changed source and still agrees (quote checked above).
    // A proposal that was never approved goes back to "proposed": a person must still approve it.
    if (d.approvedAt) { d.status = 'active'; d.approvedBy = accountId; d.approvedAt = now(); }
    else d.status = 'proposed';
    d.reviewReason = null;
  }
  d.updatedAt = now(); addHistory(d, action, accountId, note);
  await saveDecision(d);
  return { ok: true };
}

/**
 * Re-check decisions against their source pages.
 * - quote gone from the page            -> needs-review
 * - page cannot be read                -> unchanged, counted as unverified
 * - quote still there                   -> stays, verified at the new version
 * Idempotent: a version we already verified is skipped.
 */
export async function verifyDecisions(decisions, { asApp = false, force = false, stats = null } = {}) {
  const pages = {}; const changed = []; const st = stats || {};
  st.checked = st.checked || 0; st.unverified = st.unverified || 0; st.skipped = st.skipped || 0;
  for (const d of decisions) {
    if (!['active', 'proposed', 'needs-review'].includes(d.status)) continue;
    if (!d.source || !d.source.pageId || !d.quote) { st.skipped++; continue; }
    if (!['active', 'proposed', 'needs-review'].includes(d.status)) continue;
    const pid = d.source.pageId;
    if (!pages[pid]) pages[pid] = await fetchPage(pid, asApp);
    const page = pages[pid];
    if (!page.ok) {
      // A failed read (deleted, restricted or a temporary error) cannot be told apart reliably: nothing is changed.
      st.unverified++;
      continue;
    }
    st.checked++;
    if (!force && d.lastVerifiedVersion === page.version && d.status !== 'needs-review') continue;
    if (containsQuote(page.text, d.quote)) {
      d.lastVerifiedVersion = page.version; d.lastVerifiedAt = now(); d.source.title = page.title;
      if (d.status === 'needs-review' && d.reviewReason && d.reviewReason.startsWith('Quoted sentence')) { /* keep: a person must re-confirm */ }
    } else if (d.status !== 'needs-review') {
      flag(d, `Quoted sentence no longer appears in "${page.title}" (now v${page.version}, verified at v${d.lastVerifiedVersion || '?'}).`);
      d.changedAtVersion = page.version;
      changed.push(d);
    }
    d.updatedAt = now();
    await saveDecision(d);
  }
  return changed;
}

function flag(d, reason) {
  if (d.status === 'needs-review') return;
  d.prevStatus = d.status; d.status = 'needs-review'; d.reviewReason = reason; d.flaggedAt = now();
  addHistory(d, 'needs-review', null, reason);
}

export async function recheckIssue(issueKey) {
  if (!(await canSeeIssue(issueKey))) return { ok: false, error: 'You cannot open this issue.' };
  const issue = await getIssue(issueKey);
  const decisions = await getDecisions(issue.decisions);
  const stats = {};
  const changed = await verifyDecisions(decisions, { force: true, stats });
  const review = (await getDecisions(issue.decisions)).filter(d => d.status === 'needs-review').length;
  return { ok: true, checked: stats.checked || 0, flagged: changed.length, unverified: stats.unverified || 0, skipped: stats.skipped || 0, needsReview: review };
}

/** Early test versions stored Atlassian account IDs; remove them wherever they are still found. */
function scrubDecision(d) {
  let dirty = false;
  for (const k of ['createdBy', 'approvedBy']) if (d[k]) { d[k] = null; dirty = true; }
  for (const h of d.history || []) if (h.by) { h.by = null; dirty = true; }
  return dirty;
}
async function scrubLegacy(issue, issueKey) {
  let dirty = false;
  for (const s of issue.sources || []) if (s.addedBy) { s.addedBy = null; dirty = true; }
  if (dirty) await saveIssue(issueKey, issue);
  for (const d of await getDecisions(issue.decisions)) if (scrubDecision(d)) await saveDecision(d);
}

/** Scheduled entry: check every decision whose source page has a new version. */
export async function recheckAll() {
  const decisions = await allDecisions();
  for (const d of decisions) if (scrubDecision(d)) await saveDecision(d);
  const changed = await verifyDecisions(decisions, { asApp: true });
  return { checked: decisions.length, flagged: changed.length };
}

/** Simple keyword search over decisions, newest and best matches first. */
export function searchDecisions(all, query, limit = 8) {
  const terms = norm(query).split(/[^a-z0-9]+/).filter(t => t.length > 2 && !STOP.has(t));
  const scored = [];
  for (const d of all) {
    if (!d.approvedAt || !['active', 'needs-review'].includes(d.status)) continue; // approved decisions only
    const hay = norm([d.title, d.rationale, d.revisitWhen, d.quote, d.source && d.source.title, d.issueKey].join(' '));
    let s = 0; for (const t of terms) if (hay.includes(t)) s += 1;
    if (s > 0 || !terms.length) scored.push({ d, s: s + (d.status === 'active' ? 0.5 : 0) });
  }
  scored.sort((a, b) => b.s - a.s || String(b.d.updatedAt).localeCompare(String(a.d.updatedAt)));
  return scored.slice(0, limit).map(x => x.d);
}
const STOP = new Set(['the', 'and', 'why', 'did', 'was', 'were', 'what', 'how', 'for', 'this', 'that', 'with', 'our', 'are', 'did', 'decide', 'decided', 'decision', 'decisions', 'about', 'from', 'when', 'who']);

export { linkPage };
