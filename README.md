# Triage Lens — a Forge app for Jira

Triage Lens is a Jira issue panel that shows a developer, at a glance, the
context they need before triaging an issue:

- **Priority score (0–100)** computed from live issue fields — declared
  priority, issue type, age, days since last update, linked-issue count and
  comment count — with the per-factor breakdown shown, so the number is
  explainable, not magic. Resolved issues are capped at 5: they need no triage.
- **Possible duplicates** — issues in the same project whose summaries are
  similar (Jaccard similarity ≥ 0.45 on summary keywords), ranked by
  similarity.
- **Related issues** — up to 10 issues from the same project whose summaries
  share keywords with this issue, found with a live JQL search.
- **Staleness** — days since creation and since last update, next to the
  score so an old, untouched issue stands out.

Everything is computed live from the Jira REST API on every panel open.
Nothing is hardcoded and there is no demo data: if the API returns no
matches, the panel says so.

## How it works

- `manifest.yml` declares one `jira:issuePanel` module (UI Kit, `render:
  native`) plus one `function` module, the resolver.
- `src/index.jsx` is the panel UI (UI Kit via `@forge/react`). It reads the
  current issue key from `useProductContext`, then calls the resolver with
  `invoke('getTriage', { issueKey })`.
- `src/resolvers/index.js` is the resolver (via `@forge/resolver`). It:
  1. Loads the issue with `GET /rest/api/3/issue/{key}`.
  2. Extracts up to 5 keywords from the summary (stopwords removed).
  3. Searches with `POST /rest/api/3/search/jql` — the current enhanced
     search endpoint. The legacy `/rest/api/3/search` was removed from Jira
     Cloud in 2025 and returns HTTP 410, so this app never calls it.
  4. Scores duplicates by summary-token similarity and computes the
     priority score with its breakdown.

## Scopes requested

| Scope | Why |
| --- | --- |
| `read:jira-work` | Read issue data and search for issues (issue fetch + JQL search). |
| `read:jira-user` | Show the assignee's display name. |

The app is read-only: it creates, edits and deletes nothing. Run
`forge lint --fix` after login to let the CLI confirm these scopes against
the API calls.

## Deploy (needs an Atlassian login — not done yet)

1. Create a free Atlassian account, then log the CLI in (`forge login`, or
   set `FORGE_EMAIL` + `FORGE_API_TOKEN`).
2. In this directory, run `forge register` (replaces the placeholder app id
   in `manifest.yml`) and `npm install`.
3. `forge deploy` to push the app.
4. `forge install` and pick a free Jira Cloud developer site.
5. Open any issue, click the Triage Lens button (••• menu) and check the
   panel: score, duplicates, related issues and staleness should all render
   from live data.
6. For the demo video: open two or three issues with overlapping summaries
   (for example two login bugs) and show the duplicate section catching them.

## Tech

- Forge UI Kit (current version, `@forge/react` 12.x) + `@forge/api` +
  `@forge/resolver`. Runtime `nodejs24.x`.
- No other dependencies. No external services, no storage, no secrets.
- Category for Codegeist 2026: **Apps for Software Teams**.
- Privacy policy: [PRIVACY.md](PRIVACY.md) — the app stores no data of any kind.
