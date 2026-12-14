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

Generic titles: no user content in a tab title. Deletion in CiteSeek is meant to be real, and a
title the browser has copied into its history, or synced to another device, is a copy I cannot
delete. A question is message content, which I keep out of logs for the same reason; a workspace
name can say as much about a document as the question does.

## Consequences

- Two conversation tabs read the same. The conversation list in the workspace names each one, so
  the cost falls on a reader with several tabs open, not on one reading a single conversation.
- The demo's tab says "Workspace" under a heading that says "Demo workspace". Its name is public,
  but a second code path for one workspace's title is not worth the match.
- Nothing a user deletes survives in their browser's history under a title CiteSeek set.
