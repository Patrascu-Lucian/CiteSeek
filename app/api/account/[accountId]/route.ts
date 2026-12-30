import { NextResponse } from "next/server";

import { signOut } from "@/auth";
import { getActor } from "@/lib/auth/actor";
import { deleteUserAccount } from "@/lib/users/deletion";

export const runtime = "nodejs";

/**
 * GDPR right to erasure. Signs out *last*, so a failed delete leaves the reader
 * signed in. Signed out, they could not tell it from one that worked. The session
 * row goes with the user, so a cookie left behind opens nothing. A guest is
 * rejected rather than quietly succeeding: nothing about one is written, so 204
 * would imply a deletion.
 */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ accountId: string }> },
) {
  const { accountId } = await params;

  const actor = await getActor();

  if (actor?.type !== "user") {
    return NextResponse.json(
      {
        error:
          "You seem to be signed out. If an earlier try already deleted your account, signing in again would create a new one.",
      },
      { status: 401 },
    );
  }

  // The page can be older than the session.
  if (actor.id !== accountId) {
    return NextResponse.json(
      {
        error:
          "You are signed in to another account now, so this did nothing. Reload the page to see which one.",
      },
      { status: 409 },
    );
  }

  const deleted = await deleteUserAccount(actor.id);
  await signOut({ redirect: false });

  if (!deleted) {
    return NextResponse.json({ error: "Account not found." }, { status: 404 });
  }

  return new NextResponse(null, { status: 204 });
}
