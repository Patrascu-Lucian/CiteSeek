# 068 — Deleting a document clears its passages from saved answers

**Status**: decided, 22 December 2026.

## Context

The privacy page says that deleting a document removes its text, its passages and their embeddings,
and that if the page and the application ever disagree, the application is what gets fixed. They
disagreed. An answer is saved with the text of every passage retrieved for it, cited or not, in
`messages.citations`, so that a citation can show its passage even when its document cannot be
loaded. No cascade reaches those copies. One question about a document of eight passages, answered
with a single citation, left all eight in the conversation after the document was deleted: its
whole text.

## Options

- **Say so on the privacy page.** The smallest change, and the page would then promise less than
  a reader who deletes a document expects.
- **Clear the passages when the document is deleted.**
- **Store no passages**, and read them from the document when an answer is shown. There would be
  nothing to clear, but a citation could no longer show its passage when the document fails to
  load, and a copied answer could no longer quote the passage behind each marker.

## Decision

Clear them. Deleting a document empties `quote` in every citation of it, in the same transaction.
The rest of the citation stays, so a chip still names its file and page.

An answer can also be saved after its document is deleted, because it was still streaming. So the
save looks again: in the transaction that stores the turn, it locks the cited documents with
`for key share` and stores no passage from one that is gone. Either the delete waits for the save
and clears what it stored, or the save waits for the delete and finds no document.

**Every writer locks in one order: documents by id, then conversations by id, then their messages.**
An integration test covers each place that needs it:

- The clearing is a statement of its own. Joined to the delete, it would read the messages as they
  were before the delete waited, and miss the answer just saved.
- Two deletes at once rewrite the same answers, so each first locks the workspace's conversations.
  Without that, three at once deadlocked.
- A save and an edit lock their conversation too. The save then reads the last position under the
  lock, which it used to do before, so two turns saved together no longer take the same one.
- Deleting an account deletes its documents first. Its cascade reaches a conversation before the
  documents, and the two orders deadlocked.
- The check that fails stuck uploads is the exception. It locks documents of every workspace in no
  order, so it skips one that is held and takes it the next time: it waits for nobody.

Migration 0014 does the same for documents deleted before this release, and it has to run twice:

1. **Before the deploy**, with `pnpm db:migrate`, as every migration.
2. **A minute after the deploy**, by hand. The previous release goes on deleting documents without
   clearing anything, and an answer it is still writing can take a minute to be saved.
   `pnpm db:migrate` will not run the file again, because it is recorded as applied. Run
   `psql "$DATABASE_URL_UNPOOLED" -f drizzle/0014_a_deleted_document_leaves_no_passages.sql` with
   production's URL, or paste its `UPDATE` into Neon's SQL editor. It prints how many answers it
   cleared, and `UPDATE 0` once there are none.

## Consequences

- An old citation of a deleted document names the file and the page, and says that the passage is
  gone. It used to show it.
- An answer's own words can still repeat the document. They are part of the answer, and go when the
  exchange or the conversation is deleted. The privacy page now says that.
- Between the migration and the deploy, the previous release shows an empty quote under "The passage
  the answer quoted was saved with the citation". The same holds after a rollback, which also needs
  the `UPDATE` again once this release is back.
- Clearing cannot be undone, except from the six hours of history the database host keeps, which
  the privacy page already names.
- A delete now rewrites every saved answer that used the document. The plan's caps bound that: three
  conversations of forty messages. With 63 such answers in a table of 60,000 messages it took 8 ms.
