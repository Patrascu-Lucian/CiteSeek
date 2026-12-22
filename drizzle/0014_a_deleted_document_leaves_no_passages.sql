-- Hand-written: there is no schema change to diff. Until 1.16.6 a deleted
-- document's passages stayed in the answers that had used them. It runs with the
-- others before the deploy, and once more by hand after it, because the release
-- before goes on leaving passages until then. ADR 068 has the command.
UPDATE "messages" SET "citations" = (
  SELECT jsonb_agg(
    CASE WHEN cited ->> 'documentId' IN (SELECT "id"::text FROM "documents")
      THEN cited
      ELSE jsonb_set(cited, '{quote}', '""')
    END ORDER BY marker
  )
  FROM jsonb_array_elements("citations") WITH ORDINALITY AS _(cited, marker)
)
WHERE EXISTS (
  SELECT 1 FROM jsonb_array_elements("citations") AS _(cited)
  WHERE cited ->> 'quote' <> ''
    AND cited ->> 'documentId' NOT IN (SELECT "id"::text FROM "documents")
);
