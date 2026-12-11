# Decision Trail

**The "why" behind every Jira issue, quoted word for word from Confluence, approved by people, and flagged when the doc changes.**

Teams make decisions in Confluence design docs, ADRs and meeting notes, then build them in Jira. Months later nobody can find *why* a ticket was done a certain way, and when the doc is edited, the code and the doc quietly drift apart. Decision Trail keeps the reasoning attached to the issue and keeps it honest.

## What it does

- **Issue panel in Jira.** Lists the Confluence pages linked to the issue (Jira "Link Confluence page" links are picked up automatically, or paste any page URL).
- **Find decisions.** A rule scanner proposes sentences that record a choice ("We decided…", "We will not…", "The team agreed…") with the reason and a "revisit if" condition.
- **Decision Keeper, a Rovo agent.** Ask it to "Extract the decisions for PAY-4". It reads the linked pages with your permissions and proposes decisions. Every quote it proposes is checked word for word against the page; made-up quotes are rejected. Proposals stay pending until a person approves them in the panel.
- **Ask why.** "Why do we retry failed payments only three times?" Decision Keeper answers only from approved decisions, with the source quote and page version.
- **Drift check.** When the panel opens, and every hour in the background, each quoted sentence is compared with the current page. If it is gone, the decision is flagged **Needs review** with the version it was verified at. A person can reconfirm it or mark it superseded; history is kept.
- **Project page.** One table of every decision in the project, filterable by status.
- **Permission-aware.** Quotes from pages the viewer cannot open are hidden, both in the panel and in Rovo answers.

## Built with

Forge (UI Kit, resolvers, KVS storage, scheduled trigger), a Rovo agent with three actions, and the Jira and Confluence REST APIs. The app calls only Atlassian APIs and declares no external network access. `forge eligibility` reports production version 2.5.0 as eligible for the Runs on Atlassian program.

## Install (for judges)

You need a site with **Jira and Confluence** (any plan) where you are a site admin. Rovo must be enabled on the site to try the agent.

1. Open the installation link from the Devpost submission and install the app on your site. Accept it for **both Jira and Confluence** (the app reads Confluence pages from Jira, so it needs both).
2. In Confluence, create a page, for example *ADR-007: Retrying failed card payments*, with this text:
   > We decided to retry failed card payments at most three times, with backoff of 1, 4 and 12 hours.
   > We will not retry hard declines such as a stolen card, a closed account or an invalid number, because the card networks fine merchants for retrying them.
   > Revisit this policy if the recovery rate after the third attempt drops below 5% or if a card network changes its retry rules.
3. In Jira, open any issue. Either link the page with Jira's **Link Confluence page**, or open **Decision Trail** from the issue's app menu (the "View app actions" button under the issue title) and paste the page URL into the Sources field, then **Attach**.

## Try it (expected results)

1. **Find decisions** → two proposals appear, each with its exact quote, the page version and "via scanner". **Approve** both → they become *Active*.
2. Edit the Confluence page: change "three times" to "four times" and publish. Reopen the Jira issue (or press **Re-check sources**) → the first decision is *Needs review* and says which version it was verified at.
3. On that card choose **Still valid** → refused, because the quoted sentence is no longer in the page. Choose **Edit**, paste the new sentence ("…at most four times…") as the quote and save, then **Still valid** → *Active* again, verified at the new version. (Or choose **Superseded**.)
4. Rovo chat → switch agent to **Decision Keeper** → "Extract the decisions for <ISSUE-KEY>", using **another issue** linked to a page the scanner has not read yet (or add a new decision sentence to the page first) → confirm the proposed action → the proposals appear in the panel "via Rovo". A quote that is not word for word in the page is rejected, and a quote already on the issue is rejected as "already on the trail".
5. Rovo → "Why do we retry failed card payments at most four times?" → answer cites the approved decision, its quote and page version (proposed, superseded and dismissed decisions are not used, and nothing from a page you cannot open is shown).
6. Project sidebar → **Decision Trail** project page → every decision in the project, filterable by status.

Limits: the panel compares quotes when it opens (with the viewer's permissions) and an hourly scheduled check runs in the background (with the app's permissions); a page that cannot be read is left unchanged and reported as not checked, never assumed deleted; only the latest 30 history entries of a decision are kept; very large sites are searched up to 2,000 decisions.

## Development

```
npm install
forge deploy
forge install
```

## License

MIT. See LICENSE.
