"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

/**
 * A typed confirmation, because "are you sure?" is dismissed by the same muscle
 * memory an unrecoverable action has to defeat (ADR 042). The copy names what is
 * destroyed — "delete your account" says nothing about documents.
 */

const CONFIRMATION_WORD = "delete";

export function DeleteAccountDialog({ accountId }: { accountId: string }) {
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const canDelete =
    confirmation.trim().toLowerCase() === CONFIRMATION_WORD && !isDeleting;

  async function deleteAccount() {
    setIsDeleting(true);
    setError(null);

    const response = await fetch(`/api/account/${accountId}`, {
      method: "DELETE",
    }).catch(() => null);

    if (response?.ok) {
      // The session is already gone server-side; a full navigation clears any
      // cached client state along with it. `router.push()`, which the rule asks
      // for, would keep the router cache alive for a deleted account.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/");
      return;
    }

    const payload = (await response?.json().catch(() => null)) as
      { error?: unknown } | null | undefined;
    setError(
      typeof payload?.error === "string"
        ? payload.error
        : "Your account may not have been deleted. Reload the page: if it is still here, try again.",
    );
    setIsDeleting(false);
  }

  return (
    <AlertDialog
      onOpenChange={(open) => {
        if (!open) {
          setConfirmation("");
          setError(null);
        }
      }}
    >
      <AlertDialogTrigger asChild>
        {/*
          `destructive`, not `ghost`. Ghost was right in the header, where it sat
          among other borderless controls — on its own card it read as a link
          and only looked like a button on hover. A control whose affordance
          appears on hover is invisible to anyone not already pointing at it, and
          unavailable on touch. Same failure as the citation chip that was drawn
          in the color of the bubble behind it: labeled, operable, and not
          apparently a control.
        */}
        <Button type="button" variant="destructive">
          Delete account
        </Button>
      </AlertDialogTrigger>

      <AlertDialogContent
        onEscapeKeyDown={(event) => {
          // Closing would not stop the request, and its answer would go unseen.
          if (isDeleting) event.preventDefault();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Delete your account?</AlertDialogTitle>
          <AlertDialogDescription>
            This permanently deletes your account, your workspaces, every
            document you have uploaded, and all extracted text and indexed
            passages. It cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-2">
          <label htmlFor="confirm-delete" className="text-sm font-medium">
            Type <span className="font-mono">{CONFIRMATION_WORD}</span> to
            confirm
          </label>
          <input
            id="confirm-delete"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            autoComplete="off"
            className="border-input focus-visible:ring-ring w-full rounded-md border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-none"
          />
          {error ? (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          ) : null}
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
          {/* Not AlertDialogAction: that closes the dialog on click, which would
              hide an error the user needs to see. */}
          <Button
            type="button"
            variant="destructive"
            disabled={!canDelete}
            onClick={() => void deleteAccount()}
          >
            {isDeleting ? "Deleting…" : "Delete my account"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
