# Triage Lens — build notes

Written by hand with file tools, no login and no deploy, on 2026-11-25.

## What was verified against the official docs first

The Forge manifest reference for the jira:issuePanel module was read before
writing anything: the module needs a key, a resource, a resolver function,
render native, a title and an icon. The resolver is a separate function
module whose handler points at the resolver file. The scopes page was also
checked: read:jira-work covers reading issue data and searching, and
read:jira-user covers assignee display names.

## One deliberate deviation from the brief

The brief said to use Forge UI Kit via the @forge/ui package. That package
is UI Kit 1, and Atlassian has removed it: the package page states UI Kit 1
is no longer supported, and the current Forge CLI templates generate UI Kit
2 instead. Building on a removed framework would have produced an app that
cannot deploy, which would fail the judging criterion that the entry is
genuinely working. So the app uses the current UI Kit, @forge/react, with
ForgeReconciler and the manifest shape from the current docs. The panel
behaviour is exactly what the brief asked for; only the UI package changed.
If Bosku prefers, this is a small, documented change and the parent agent
can confirm it.

## Two API facts that shaped the code

First, the legacy Jira search endpoint /rest/api/3/search is gone from Jira
Cloud: it was removed in 2025 and now returns HTTP 410. The resolver
therefore uses POST /rest/api/3/search/jql with a JSON body, and it never
reads a total from the response because that endpoint does not return one.

Second, the enhanced search endpoint returns only issue ids unless fields
are listed explicitly, so the resolver lists every field it needs in the
request body.

## Verification done here

Node syntax check on the resolver, Babel transform of the JSX panel file
to prove the JSX parses, and an attempted forge lint run. The lint attempt
is recorded below in the report because it needs a registered app id and
therefore could not complete without login.

## Still to do, needs Bosku

Atlassian account and login, forge register to get a real app id, npm
install, forge deploy, forge install on a free Jira developer site, a live
test on real issues, and the demo video under five minutes.
