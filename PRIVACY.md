# Decision Trail — Privacy Policy

Effective: December 11, 2026

Decision Trail is a Forge app. It calls only Atlassian APIs (Jira, Confluence and Rovo on the site where it is installed); its manifest declares no external network access, so it sends no data to servers outside Atlassian.

**What it stores** (in Atlassian-hosted Forge storage for your site):
- decision records: the decision text, reason, "revisit if" condition, the quoted sentence, the Confluence page id, title and version, the Jira issue key and project key, status, timestamps, and a status history (only the latest 30 entries are kept);
- the list of pages attached to each issue (page id, title, URL).

It does **not** store Atlassian account IDs (early test builds did; the app removes any it still finds), names, email addresses or other user identifiers. Note that decision text and quotes are copied from your own Confluence pages or typed by your users, so they may contain whatever personal information your documents contain.

**What it reads:** Jira issues and their remote links, and the Confluence pages linked to them. In the issue panel, the project page and Rovo, pages are read with the viewing user's own permissions, and anything taken from a page that user cannot open is withheld. The hourly background check reads pages as the app and updates only the verification status, page version, page title and status history.

**What it does not do:** no analytics, tracking, advertising, selling or sharing of data.

**Retention and deletion:**
- "Dismiss" hides a decision but keeps its record.
- "Remove" on a source only unlinks the page from the issue. Decisions already recorded from it stay on the issue, and the hourly check keeps comparing their quotes, until they are dismissed.
- Uninstalling the app stops all processing; data in Forge hosted storage is then deleted according to Atlassian's hosted storage data lifecycle: https://developer.atlassian.com/platform/forge/storage-reference/hosted-storage-data-lifecycle/

**Contact:** https://github.com/loboking/decision-trail/issues
