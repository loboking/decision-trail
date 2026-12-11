// Entry points: UI resolvers, Rovo actions and the Confluence page-updated trigger.
import Resolver from '@forge/resolver';
import * as svc from './lib/service';
import { allDecisions } from './lib/store';
import { canSeeIssue, canReadPage, fetchPage } from './lib/confluence';

const resolver = new Resolver();

// The issue key always comes from the trusted Forge context, never from the browser.
const issueOf = (req) => {
  const ext = req.context.extension || {};
  return { issueKey: ext.issue && ext.issue.key, projectKey: ext.project && ext.project.key, accountId: null /* by design: no personal data (account IDs) is stored */ };
};

resolver.define('state', async (req) => {
  const { issueKey } = issueOf(req);
  return svc.issueState(issueKey);
});
resolver.define('addSource', async (req) => {
  const { issueKey, accountId } = issueOf(req);
  return svc.addSource(issueKey, req.payload.url, accountId);
});
resolver.define('removeSource', async (req) => {
  const { issueKey } = issueOf(req);
  return svc.removeSource(issueKey, String(req.payload.pageId));
});
resolver.define('scan', async (req) => {
  const { issueKey, projectKey, accountId } = issueOf(req);
  return svc.scan(issueKey, projectKey, accountId);
});
resolver.define('addManual', async (req) => {
  const { issueKey, projectKey, accountId } = issueOf(req);
  return svc.addManual(issueKey, projectKey, req.payload || {}, accountId);
});
resolver.define('edit', async (req) => {
  const { issueKey, accountId } = issueOf(req);
  return svc.edit(issueKey, req.payload.id, req.payload.patch || {}, accountId);
});
resolver.define('act', async (req) => {
  const { issueKey, accountId } = issueOf(req);
  return svc.act(issueKey, req.payload.id, req.payload.action, accountId, req.payload.note);
});
resolver.define('recheck', async (req) => {
  const { issueKey } = issueOf(req);
  return svc.recheckIssue(issueKey);
});

// Project page: every decision in this project the viewer is allowed to see.
resolver.define('projectState', async (req) => {
  const projectKey = req.context.extension && req.context.extension.project && req.context.extension.project.key;
  const all = (await allDecisions()).filter(d => d.projectKey === projectKey && d.status !== 'dismissed');
  const issueOk = {}, pageOk = {};
  const rows = [];
  for (const d of all) {
    if (issueOk[d.issueKey] === undefined) issueOk[d.issueKey] = await canSeeIssue(d.issueKey);
    if (!issueOk[d.issueKey]) continue;
    const pid = d.source && d.source.pageId;
    if (pid && pageOk[pid] === undefined) pageOk[pid] = await canReadPage(pid);
    rows.push(pid && !pageOk[pid] ? { ...svc.redact(d), issueSummary: issueOk[d.issueKey].summary } : { ...d, issueSummary: issueOk[d.issueKey].summary });
  }
  rows.sort((a, b) => (a.status === 'needs-review' ? -1 : 0) - (b.status === 'needs-review' ? -1 : 0) || String(b.updatedAt).localeCompare(String(a.updatedAt)));
  return { projectKey, rows };
});

export const handler = resolver.getDefinitions();

// ---------- Rovo actions (the agent decides when to call them) ----------
const pick = (payload, k) => payload && (payload[k] ?? (payload.inputs && payload.inputs[k]));

export async function actGetSources(payload) {
  const issueKey = String(pick(payload, 'issueKey') || '').trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]+-\d+$/.test(issueKey)) return 'Please give a Jira issue key such as PAY-12.';
  if (!(await canSeeIssue(issueKey))) return `I cannot open ${issueKey} with your permissions.`;
  const sources = await svc.listSources(issueKey);
  if (!sources.length) return `${issueKey} has no linked Confluence pages yet. Open the issue, find the Decision Trail panel and attach the design doc, or use Jira's "Link Confluence page".`;
  const out = [];
  for (const s of sources.slice(0, 4)) {
    const p = await fetchPage(s.pageId);
    if (!p.ok) { out.push(`PAGE ${s.pageId}: not readable with your permissions`); continue; }
    out.push(`PAGE ${p.pageId} — "${p.title}" (version ${p.version})\n${p.text.slice(0, 9000)}`);
  }
  return `Sources for ${issueKey}:\n\n${out.join('\n\n---\n\n')}`;
}

export async function actProposeDecisions(payload, context) {
  const issueKey = String(pick(payload, 'issueKey') || '').trim().toUpperCase();
  if (!(await canSeeIssue(issueKey))) return `I cannot open ${issueKey} with your permissions.`;
  let list = pick(payload, 'decisions');
  try { if (typeof list === 'string') list = JSON.parse(list); } catch (e) { return 'The decisions input must be a JSON array of {decision, rationale, revisitWhen, quote, pageId}.'; }
  if (!Array.isArray(list) || !list.length) return 'No decisions given.';
  const accountId = null; // by design: no personal data is stored
  const r = await svc.proposeFromAgent(issueKey, list, accountId);
  const lines = [`Added ${r.accepted.length} proposed decision(s) to ${issueKey}. A person must approve them in the Decision Trail panel on the issue.`];
  for (const a of r.accepted) lines.push(`+ ${a.decision}`);
  if (r.rejected.length) { lines.push(`Rejected ${r.rejected.length}:`); for (const x of r.rejected) lines.push(`- ${x.decision || '(empty)'} — ${x.reason}`); }
  return lines.join('\n');
}

export async function actSearchDecisions(payload) {
  const query = String(pick(payload, 'query') || '');
  const hits = svc.searchDecisions(await allDecisions(), query, 200);
  const out = [];
  for (const d of hits) {
    if (out.length >= 6) break;
    if (!(await canSeeIssue(d.issueKey))) continue;
    const pid = d.source && d.source.pageId;
    const readable = pid ? await canReadPage(pid) : true;
    if (!readable) continue; // nothing from a page this user cannot open
    out.push([
      `DECISION (${d.status}) on ${d.issueKey}: ${d.title}`,
      readable && d.rationale ? `WHY: ${d.rationale}` : '',
      readable && d.revisitWhen ? `REVISIT IF: ${d.revisitWhen}` : '',
      readable && d.quote ? `SOURCE QUOTE: "${d.quote}"` : '',
      d.source ? `SOURCE: ${d.source.title} v${d.source.version}${readable ? ' ' + d.source.url : ' (you cannot open this page)'}` : 'SOURCE: none recorded',
      d.status === 'needs-review' ? `WARNING: ${d.reviewReason}` : ''
    ].filter(Boolean).join('\n'));
  }
  return out.length ? out.join('\n\n') : `No recorded decisions match "${query}".`;
}

// ---------- Scheduled: re-check every quoted sentence against its page ----------
export async function onSchedule() {
  try { const r = await svc.recheckAll(); console.log('hourly check', JSON.stringify(r)); }
  catch (e) { console.error('hourly check failed', e && e.message); }
  return { statusCode: 204 };
}
