import {
  APICallError,
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  streamText,
  toUIMessageStream,
} from "ai";
import { NextResponse } from "next/server";

import {
  REFUSAL_REPLIES,
  buildSources,
  buildSystemPrompt,
} from "@/lib/ai/prompt";
import {
  embeddingModelFor,
  getChatModel,
  resolveEmbeddingsProvider,
} from "@/lib/ai/provider";
import { CHAT_STEP_LIMIT, chatTools } from "@/lib/chats/tools";
import { questionFrom, questionIdFrom } from "@/lib/ai/question";
import { rewriteQuestion } from "@/lib/ai/rewrite";
import { parseMessages } from "@/lib/ai/request-bounds";
import type { ChatSource, ChatUIMessage, RefusalReason } from "@/lib/ai/types";
import { REFUSAL_PART_ID, SOURCES_PART_ID } from "@/lib/ai/types";
import {
  appendMessages,
  countChatMessages,
  countChats,
  resolveChatForTurn,
} from "@/lib/chats/queries";
import { sqlStateOf } from "@/lib/db/sql-state";
import { isUuid } from "@/lib/db/uuid";
import { capRefusalBody, decideCap } from "@/lib/limits/caps";
import { resolvePlanLimits } from "@/lib/limits/config";
import { authorizeWorkspace, isDenied } from "@/lib/documents/authorize";
import { clientIpHash } from "@/lib/usage/client-ip";
import { enforceUsageLimits } from "@/lib/usage/enforce";
import { refusalBody } from "@/lib/usage/limits";
import { recordUsage } from "@/lib/usage/queries";
import { countEmbeddedChunksByModel } from "@/lib/documents/queries";
import {
  decideRefusalReason,
  unreadableEmbeddingsNotice,
} from "@/lib/rag/refusal-reason";
import { retrieveChunks } from "@/lib/rag/retrieve";

/** Node runtime: retrieval reaches the database and the fake model uses node APIs. */
export const runtime = "nodejs";

/** Shorter than ingestion's 300s: a request with no first token after a minute
 * is an answer nobody will read, still burning quota. */
export const maxDuration = 60;

/** Read access, not write: a guest may ask questions of the demo workspace. */
const REQUIRED_ACCESS = "read" as const;

function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
}

/**
 * Streamed in the same shape as a real answer, so the client has one code path.
 * Fixed server-side text, written here rather than generated — this is what
 * makes "I don't know" structural rather than instructed. The `refusal` part carries *why*.
 */
function refusalStream(reason: RefusalReason) {
  return createUIMessageStream<ChatUIMessage>({
    execute: ({ writer }) => {
      writer.write({
        type: "data-refusal",
        id: REFUSAL_PART_ID,
        data: { reason },
      });
      writer.write({ type: "text-start", id: "0" });
      writer.write({
        type: "text-delta",
        id: "0",
        delta: REFUSAL_REPLIES[reason],
      });
      writer.write({ type: "text-end", id: "0" });
    },
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string }> },
) {
  const { workspaceId } = await params;

  const auth = await authorizeWorkspace(workspaceId, REQUIRED_ACCESS);
  if (isDenied(auth)) return auth;

  const ipHash = clientIpHash(request.headers);

  // Before the body is even parsed: this route's whole cost is the two provider
  // calls below it, so the cheapest possible refusal is the point.
  const refused = await enforceUsageLimits(auth, ipHash);
  if (refused) return refused;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return badRequest("Expected a JSON body.");
  }

  const messages = parseMessages(body);
  if (!messages)
    return badRequest("Expected user and assistant text turns, within bounds.");

  const question = questionFrom(messages);
  const questionId = questionIdFrom(messages);
  if (!question) return badRequest("Expected a question.");

  // Optional: the conversation the client is showing. Validated against the
  // caller before it is used.
  const requestedChatId =
    typeof (body as { chatId?: unknown }).chatId === "string"
      ? (body as { chatId: string }).chatId
      : null;

  // Refused rather than ignored: silently falling back would write the turn into
  // a different conversation than the caller named.
  if (requestedChatId !== null && !isUuid(requestedChatId)) {
    return badRequest("Expected chatId to be a uuid.");
  }

  // Destructured before the closure: TypeScript drops narrowing at a function
  // boundary, so reading through `auth` inside it would widen these back.
  const { workspaceId: scope, actorType, actorId, canWrite } = auth;
  const asked: string = question;

  // Writers, not signed-in: `actorType` created a demo conversation for every
  // question a signed-in visitor asked (ADR 040). Ahead of retrieval, so the cap
  // refuses before the query is embedded.
  const chatId = canWrite
    ? (await resolveChatForTurn(scope, actorId, requestedChatId)).id
    : null;

  if (chatId) {
    const limits = resolvePlanLimits();
    const capped = decideCap(
      "messages",
      await countChatMessages(scope, actorId, chatId),
      limits.messagesPerConversation,
    );

    if (!capped.allowed) {
      // Refusal path only: "start a new conversation" is wrong advice for a
      // reader who has also used all of theirs.
      const conversationsExhausted =
        (await countChats(scope, actorId)) >= limits.conversations;

      return NextResponse.json(
        capRefusalBody(capped, { conversationsExhausted }),
        { status: 409 },
      );
    }
  }

  const first = await retrieveChunks(auth.workspaceId, question);
  let retrieved = first.chunks;
  /** The question actually searched, when it is not the one that was typed. */
  let searchedFor: string | null = null;

  const meter = (
    kind: "chat" | "embedding",
    inputTokens: number,
    outputTokens = 0,
  ) =>
    recordUsage({
      actorType,
      actorId,
      ipHash,
      workspaceId: scope,
      kind,
      inputTokens,
      outputTokens,
    });

  /** Before either branch: the query is embedded *before* the floor applies, so a
   * question that matched nothing was still paid for. Metering only the answered
   * branch leaves repeated nonsense uncounted. */
  await meter("embedding", first.tokens);

  /** False when the turn was lost. A guest's is never stored, which loses nothing. */
  async function persist(
    answer: string,
    citations: ChatSource[],
    refusalReason: RefusalReason | null = null,
  ): Promise<boolean> {
    if (!chatId) return true;

    // Never rethrown: Next prints a failed insert with the question in it, and the
    // SDK drops what `onFinish` throws, metering included.
    const failure = await appendMessages(scope, actorId, chatId, [
      { role: "user", content: asked, id: questionId ?? undefined },
      {
        role: "assistant",
        content: answer,
        citations,
        refusalReason,
        rewrittenQuestion: searchedFor,
      },
    ]).then(
      (stored) => (stored === 0 ? "it is gone" : null),
      (error: unknown) => `code ${sqlStateOf(error) ?? "unknown"}`,
    );

    if (failure === null) return true;

    console.error(`Turn not saved in conversation ${chatId}: ${failure}.`);
    return false;
  }

  // The relevance floor. No passages means no answer is generated, so there is
  // nothing to cite — as opposed to instructing a model to refuse, which mostly
  // works. A rewrite below may call a model; its output is a query, never prose.
  if (retrieved.length === 0) {
    // One extra query, only on this branch: "nothing matched", "nothing to match
    // against" and "nothing this model can read" need different copy, or we tell
    // someone to upload a document they already uploaded.
    const counts = await countEmbeddedChunksByModel(scope);
    const configured = embeddingModelFor(resolveEmbeddingsProvider());
    const reason = decideRefusalReason(counts, configured);

    // Without it a mismatch reads as polite refusals, which is how 1.9.1 went
    // unnoticed (ADR 062).
    const notice = unreadableEmbeddingsNotice(counts, configured);
    // Two calls, not `console[notice.level]`: a search for what the server logs
    // has to find this line.
    if (notice?.level === "error") console.error(notice.line);
    else if (notice) console.warn(notice.line);

    // Only on this branch, so an answered question never waits on a second model
    // call (ADR 044). An empty workspace has nothing to search either way.
    const rewritten =
      reason === "no_relevant_passages"
        ? await rewriteQuestion(messages, question)
        : null;

    if (rewritten) {
      await meter("chat", rewritten.inputTokens, rewritten.outputTokens);

      const second = await retrieveChunks(auth.workspaceId, rewritten.question);
      await meter("embedding", second.tokens);

      retrieved = second.chunks;
      if (retrieved.length > 0) searchedFor = rewritten.question;
    }

    if (retrieved.length === 0) {
      // Persisted like any other turn — dropping it on reload would make the
      // transcript a lie. The reason rides along so the panel is rebuilt rather
      // than inferred from text that could be reworded.
      const saved = await persist(REFUSAL_REPLIES[reason], [], reason);

      // Not sent as a finished turn: the page refreshes after one, and a first
      // question that was not stored would leave it, with nothing to retry.
      if (!saved) {
        return NextResponse.json(
          { error: "The turn could not be saved." },
          { status: 500 },
        );
      }

      return createUIMessageStreamResponse({ stream: refusalStream(reason) });
    }
  }

  const sources = buildSources(retrieved);
  // Awaited before the stream opens rather than inside it: conversion can reject
  // on a malformed history, and a rejection there would surface as a broken
  // stream rather than a 400.
  const modelMessages = await convertToModelMessages(messages);

  const stream = createUIMessageStream<ChatUIMessage>({
    /** The provider's quota error arrives *after* a 200, so `RESOURCE_EXHAUSTED`
     * lands once the status line is gone. Same JSON body as our own 429, so one
     * parser handles both. */
    onError: (error) =>
      APICallError.isInstance(error) && error.statusCode === 429
        ? // The provider's project-wide quota, not this reader's.
          JSON.stringify(
            refusalBody("capacity_reached", "global", auth.actorType),
          )
        : "An error occurred.",
    execute: ({ writer }) => {
      // Before the model has written a word. The sources are a fact about
      // retrieval, not a summary of what the model went on to claim.
      writer.write({
        type: "data-sources",
        id: SOURCES_PART_ID,
        data: sources,
      });

      const result = streamText({
        model: getChatModel(),
        system: buildSystemPrompt(sources),
        messages: modelMessages,
        tools: chatTools(auth.workspaceId),
        stopWhen: CHAT_STEP_LIMIT,
        // **No `abortSignal`, deliberately.** Forwarding `request.signal` would
        // stop `onFinish` running when a reader closes the tab, leaving paid-for
        // tokens uncounted. Fires on Stop too, and `usage` spans both steps.
        onFinish: async ({ text, usage }) => {
          await persist(text, sources);
          await recordUsage({
            actorType,
            actorId,
            ipHash,
            workspaceId: scope,
            kind: "chat",
            // Plain numbers here. The provider-level type reports these as
            // breakdowns; the SDK normalizes them before onFinish sees them.
            inputTokens: usage.inputTokens ?? 0,
            outputTokens: usage.outputTokens ?? 0,
          });
        },
      });

      // From ai 7.0.127 a reader who disconnects cancels the merged stream, and
      // generation with it; this second reader keeps `onFinish` running.
      void result.consumeStream();

      // The standalone helper over `result.toUIMessageStream()`: the method is
      // deprecated and goes away in the next major.
      writer.merge(
        toUIMessageStream({
          stream: result.stream,
          // Metadata rather than a data part: a part written here arrives before
          // the `start` that opens the assistant message, and the client builds a
          // second message from it. Invisible for `sources`, not for a line of
          // text.
          messageMetadata: () =>
            searchedFor === null ? undefined : { searchedFor },
        }),
      );
    },
  });

  return createUIMessageStreamResponse({ stream });
}
