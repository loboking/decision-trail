// Storage layer on Forge KVS. Keys:
//   dec:<id>            a decision record
//   issue:<ISSUE-KEY>   { decisions: [ids], sources: [{ pageId, title, url, addedBy, addedAt }] }
//   page:<pageId>       [ids of decisions that quote this page]
import { kvs, WhereConditions } from '@forge/kvs';

export const STATUSES = ['proposed', 'active', 'needs-review', 'superseded', 'dismissed'];

export function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export async function getIssue(issueKey) {
  return (await kvs.get(`issue:${issueKey}`)) || { decisions: [], sources: [] };
}
export async function saveIssue(issueKey, data) {
  await kvs.set(`issue:${issueKey}`, data);
}

export async function getDecision(id) {
  return kvs.get(`dec:${id}`);
}
export async function getDecisions(ids) {
  const out = [];
  for (const id of ids || []) { const d = await kvs.get(`dec:${id}`); if (d) out.push(d); }
  return out;
}

export async function saveDecision(d) {
  await kvs.set(`dec:${d.id}`, d);
}

/** Create a decision and link it to its issue and (optional) source page. */
export async function createDecision(d) {
  await saveDecision(d);
  const issue = await getIssue(d.issueKey);
  if (!issue.decisions.includes(d.id)) issue.decisions.push(d.id);
  await saveIssue(d.issueKey, issue);
  if (d.source && d.source.pageId) await linkPage(d.source.pageId, d.id);
  return d;
}

export async function linkPage(pageId, id) {
  const key = `page:${pageId}`;
  const list = (await kvs.get(key)) || [];
  if (!list.includes(id)) { list.push(id); await kvs.set(key, list); }
}
export async function decisionsForPage(pageId) {
  return getDecisions((await kvs.get(`page:${pageId}`)) || []);
}

/** Every decision in the site (used by the project page and the Rovo search action). */
export async function allDecisions() {
  const out = [];
  let cursor;
  do {
    let q = kvs.query().where('key', WhereConditions.beginsWith('dec:')).limit(100);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany();
    for (const r of page.results) out.push(r.value);
    cursor = page.nextCursor;
  } while (cursor && out.length < 2000);
  return out;
}

export function addHistory(d, event, by, note) {
  d.history = d.history || [];
  d.history.push({ at: new Date().toISOString(), event, by: by || null, note: note || '' });
  if (d.history.length > 30) d.history = d.history.slice(-30);
}
