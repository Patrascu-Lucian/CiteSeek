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

↳ **Amended, 29 December 2026:** the workspace comes before them all, and the user after. The end of
this record says why.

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

## Amendment, 29 December 2026: the workspace first, and the user last

Deleting an account deadlocked with a conversation created at the same moment. The conversation
locks its workspace and then its user. The deletion went the other way, through its cascade, and
Postgres ended one of the two.

So the deletion now locks its workspaces `for update` before anything else, and two inserts ask for
their workspace first too. They used to leave the order to their foreign keys. Postgres checks those
by the names of the triggers behind them, which end in a number given when the key is created:

- Saving a document's passages locked the document and then the workspace.
- A workspace's first question locked the workspace and then the user, which is the right order. But
  a dump creates the keys in the order of their own names, so on a restored database it was the user
  and then the workspace. There the new deletion lost 278 of 848 races, until the question asked for
  its workspace itself.

Two smaller changes were not enough. Each was tried by racing deletions against four uploads that
began within 14 ms of the deletion and saved their passages immediately, which is harsher than the
app allows. The old order lost 205 of 208:

- Locking the workspaces after the documents lost 206 of 208. A document uploaded after the others
  were locked is reached by the cascade, after its workspace.
- A weaker lock at the start, `for no key update`, with the inserts left alone, lost 21 of 256. It
  lets a foreign key's lock through, except one already in the queue for the row, behind another
  upload. A first question still deadlocked with it too.

With the workspace first, the deletion lost none of 2,560 such races, and none of 9,874 against other
writes in a workspace, a restored database included.

One write was left, older than this change: storing a batch of embeddings while its document, or the
account, is deleted. It is one `UPDATE`, and the order it takes the passages in depends on the query
plan, as it does for the cascade of the delete. With no model to wait for between batches, 16 of 440
deletes of a document and 35 of 455 of an account ended in a deadlock. So a batch now locks its
document first. None of 550 did then, nor any of 635 with the passages stored in shuffled order.
It costs two more round trips a batch, beside a call to the model.

What is left, in theory, is the hourly clean-ups. They are in the backlog.

The deletion still reaches the conversations after the user, through the cascade. So nothing that
holds a conversation may go on to ask for the user.
