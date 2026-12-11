// Confluence and Jira REST helpers.
// We read pages as the *current user* whenever a user is present, so nobody sees
// a quote from a page they cannot open. Product events have no user, so the
// background re-check reads as the app but only stores a status, never shows text.
import api, { route } from '@forge/api';
import { storageToText } from './text';

/** Fetch a page (title, version, plain text). Returns { ok:false, status } when not readable. */
export async function fetchPage(pageId, asApp = false) {
  const requester = asApp ? api.asApp() : api.asUser();
  let res;
  try {
    res = await requester.requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=storage`, { headers: { Accept: 'application/json' } });
  } catch (e) {
    return { ok: false, status: 0, error: String(e && e.message || e) };
  }
  if (!res.ok) return { ok: false, status: res.status };
  const j = await res.json();
  const body = j.body && j.body.storage && j.body.storage.value || '';
  return {
    ok: true,
    pageId: String(j.id),
    title: j.title,
    version: j.version && j.version.number || 0,
    spaceId: j.spaceId,
    webui: j._links && j._links.webui || '',
    base: j._links && j._links.base || '',
    text: storageToText(body)
  };
}

/** Can the current user open this page? (cheap check, no body) */
export async function canReadPage(pageId) {
  try {
    const res = await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${pageId}`, { headers: { Accept: 'application/json' } });
    return res.ok;
  } catch (e) { return false; }
}

/** Can the current user see this Jira issue? */
export async function canSeeIssue(issueKey) {
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary`, { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const j = await res.json();
    return { key: j.key, summary: j.fields && j.fields.summary || '' };
  } catch (e) { return null; }
}

/** Confluence pages linked to an issue through Jira remote links ("Link Confluence page"). */
export async function remoteLinkedPages(issueKey) {
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`, { headers: { Accept: 'application/json' } });
    if (!res.ok) return [];
    const links = await res.json();
    const out = [];
    for (const l of links || []) {
      const url = l.object && l.object.url || '';
      const m = url.match(/pageId=(\d+)/) || url.match(/\/pages\/(\d+)/);
      if (m) out.push({ pageId: m[1], url, title: l.object.title || '' });
    }
    return out;
  } catch (e) { return []; }
}
