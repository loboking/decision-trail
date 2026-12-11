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

Forge (UI Kit, Custom resolvers, KVS storage, scheduled trigger), Rovo agent + actions, Jira and Confluence REST APIs. Runs on Atlassian: no external services, no data leaves the site.

## Install

Installation link: see the Devpost submission (Jira + Confluence on the same site; Rovo must be enabled for the agent).

## Try it

1. Open any Jira issue that links a Confluence page with a decision in it, then open **Decision Trail** from the issue's app menu.
2. Press **Find decisions**, then **Approve** the real ones.
3. Edit the quoted sentence in Confluence and reopen the issue: the decision shows **Needs review**.
4. In Rovo, pick **Decision Keeper** and ask "Extract the decisions for <ISSUE-KEY>" or "Which decisions need review?".

## Development

```
npm install
forge deploy
forge install
```

## License

MIT. See LICENSE.
