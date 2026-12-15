# 067 — Tab titles carry no user content

**Status**: decided, 14 December 2026.

## Context

The workspace and conversation pages set fixed titles: "Workspace · CiteSeek" and "Conversation ·
CiteSeek". A live check of production on 13 December noted what that costs. The demo's tab says
"Workspace" while its heading says "Demo workspace", and two open conversations can't be told apart
by their tabs.

A conversation's title is its first question, unless its owner renamed it, and a workspace's name
is a label its owner chose. A tab title does not stay in the tab. The browser writes it to its
history, its sync carries it to the user's other devices, and the operating system's task switcher
and any shared screen show it.

## Options

- **Generic titles**, as today.
- **The workspace's name in the workspace tab**, with conversations kept generic.
- **Both names**, as most chat products do.

## Decision

Generic titles: no user content in a tab title. Deletion in CiteSeek is meant to be real
([ADR 042](042-one-rule-for-destroying-something.md)), and a title the browser has copied into its
history, or synced to another device, is a copy I cannot delete. A question is message content,
which I keep out of logs for the same reason; a workspace name can say as much about a document as
the question does.

## Consequences

- Two conversation tabs read the same. The conversation list in the workspace names each one, so
  the cost falls on a reader with several tabs open, not on one reading a single conversation.
- The demo's tab says "Workspace" under a heading that says "Demo workspace". The header already
  names the demo for a guest, from the actor it reads, but the tab could only match by computing
  its title per request, which is the door every other title would come through.
- Nothing a user deletes survives in their browser's history under a title CiteSeek set.
- `app/tab-titles.test.ts` holds the rule: no page computes its metadata, no script sets
  `document.title`, and no component renders a `<title>`, which React 19 hoists into the head. An
  SVG's `<title>` would trip the last check, and would be the time to narrow it.
