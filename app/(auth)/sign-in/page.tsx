import Link from "next/link";
import type { Metadata } from "next";

import { redirect } from "next/navigation";
import { AlertCircle } from "lucide-react";

import { signIn } from "@/auth";
import { ProviderMark } from "@/components/auth/provider-mark";
import { SubmitButton } from "@/components/auth/submit-button";
import { Button } from "@/components/ui/button";
import { AUTH_PROVIDERS } from "@/lib/auth/providers";
import { getActor } from "@/lib/auth/actor";
import { SESSION_MAX_AGE_SECONDS } from "@/lib/auth/cookies";
import { GUEST_SESSION_MAX_AGE_SECONDS } from "@/lib/auth/guest";
import { formatLifetime } from "@/lib/lifetime";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export const metadata: Metadata = { title: "Sign in" };

/** For a reader with a session, what failed was adding a method and not signing
 * in, so the same code means something else. */
const LINKING_MESSAGES: Record<string, string> = {
  OAuthAccountNotLinked:
    "That account is already connected to a different CiteSeek account, so it was not added. Your existing sign-in methods are unchanged.",
  OAuthCallbackError:
    "That was cancelled, so nothing was added. Your existing sign-in methods are unchanged.",
  SessionChanged:
    "Someone seems to have signed in here after you opened that page, so nothing was added. Your account page shows who is signed in now. To use another account, sign out there first.",
};

/* `AccessDenied` reaches here from one place only — the sign-in link throttle
   in `lib/auth/email-provider.ts`. The `signIn` callback never raises it. */
const ERROR_MESSAGES: Record<string, string> = {
  OAuthAccountNotLinked:
    "That email is already registered with a different sign-in method. Sign in the way you did before, then add this one from your account page.",
  OAuthCallbackError:
    "Sign-in was cancelled, or the provider turned it down. Nothing changed.",
  SessionChanged:
    "Nothing was added, and you are signed out now. Sign in the way you did before, then add the method from your account page.",
  AccessDenied:
    "Too many sign-in links have been requested from here recently. Wait a little and try again, or sign in with GitHub or Google.",
  Configuration:
    "Sign-in is not configured correctly. This is a problem on our side.",
};

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; callbackUrl?: string }>;
}) {
  const actor = await getActor();
  const { error, callbackUrl } = await searchParams;
  const signedIn = actor?.type === "user";

  // Not "/": the landing CTA points here, so that looped. Not on an error
  // either: a failed link arrives signed in, and redirecting swallowed it.
  if (signedIn && !error) redirect("/w");

  // `Object.hasOwn`, because `error` is attacker-supplied: a plain lookup of
  // `__proto__` or `toString` returns something `??` does not treat as absent,
  // and React throws on a non-string child.
  const said = (map: Record<string, string>) =>
    Object.hasOwn(map, error ?? "") ? map[error!] : undefined;

  const errorMessage = !error
    ? null
    : ((signedIn ? said(LINKING_MESSAGES) : undefined) ??
      said(ERROR_MESSAGES) ??
      "Something went wrong signing you in.");

  return (
    <main
      id="main"
      className="flex flex-1 items-center justify-center px-3 py-16 sm:px-6"
    >
      <Card className="w-full max-w-md">
        <CardHeader>
          {/* The `h1` is this page's accessible name, and "Sign in" is wrong
              for a reader who already is. */}
          <CardTitle asChild className="text-xl">
            <h1>
              {signedIn ? "Adding a sign-in method" : "Sign in to CiteSeek"}
            </h1>
          </CardTitle>
          <CardDescription>
            {signedIn
              ? "This did not change how you sign in today."
              : "Upload your own documents and keep your chat history."}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {errorMessage ? (
            // role=alert so the failure is announced, not just recolored.
            <div
              role="alert"
              className="border-destructive/40 bg-destructive/10 text-destructive flex items-start gap-2 rounded-md border p-3 text-sm"
            >
              <AlertCircle
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0"
              />
              <p>{errorMessage}</p>
            </div>
          ) : null}

          {/* Signed in, so the failure was a link and not a sign-in. */}
          {signedIn ? (
            <Button asChild variant="outline" className="w-full" size="lg">
              <Link href="/account">Back to your account</Link>
            </Button>
          ) : (
            AUTH_PROVIDERS.map(({ id, label }) => (
              // One form each: `useFormStatus` reports the enclosing form, so a
              // shared form would spin both buttons on either click.
              <form
                key={id}
                action={async () => {
                  "use server";
                  await signIn(id, { redirectTo: callbackUrl ?? "/w" });
                }}
              >
                <SubmitButton
                  block
                  variant="outline"
                  pendingLabel={`Taking you to ${label}…`}
                >
                  <ProviderMark provider={id} />
                  Continue with {label}
                </SubmitButton>
              </form>
            ))
          )}

          {signedIn ? null : (
            <>
              {/* aria-hidden on the rule, because "or" is the whole content and
                  a separator announced as one says nothing a reader needs. */}
              <div
                aria-hidden="true"
                className="text-muted-foreground flex items-center gap-3 text-xs"
              >
                <span className="border-border flex-1 border-t" />
                or
                <span className="border-border flex-1 border-t" />
              </div>

              <form
                action={async (formData: FormData) => {
                  "use server";
                  // `required` is the browser's, not ours: a direct POST sends
                  // no field, and next-auth stringifies null to "null" for the
                  // normalizer to throw on — reported as our misconfiguration.
                  const email = formData.get("email");
                  if (typeof email !== "string" || !email) return;

                  await signIn("scaleway", {
                    email,
                    redirectTo: callbackUrl ?? "/w",
                  });
                }}
                className="space-y-2"
              >
                <label htmlFor="email" className="text-sm font-medium">
                  Email address
                </label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="you@example.com"
                  className="border-input focus-visible:ring-ring w-full rounded-md border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-none"
                />
                {/* Primary while the providers stay outline: Google's brand
                    guidance keeps its G on a light surface. */}
                <SubmitButton block pendingLabel="Sending…">
                  Continue with email
                </SubmitButton>
                <p className="text-muted-foreground text-xs">
                  No password, and no GitHub or Google account needed — we send
                  a link that signs you in.
                </p>
              </form>
            </>
          )}
        </CardContent>

        {signedIn ? null : (
          <CardFooter className="flex-col items-start gap-2">
            <p className="text-muted-foreground text-sm">
              Just looking around?{" "}
              <Link
                href="/demo"
                prefetch={false}
                className="text-foreground underline underline-offset-4"
              >
                Try the demo
              </Link>{" "}
              — no account needed, just a cookie that lasts{" "}
              {formatLifetime(GUEST_SESSION_MAX_AGE_SECONDS)}.
            </p>
            {/* A login that outlives the browser is not exempt from consent
                without a notice beside it (WP29 Opinion 04/2012, §3.2). */}
            <p className="text-muted-foreground text-xs">
              Signing in sets a cookie that keeps you signed in for{" "}
              {formatLifetime(SESSION_MAX_AGE_SECONDS)}. By continuing, you
              acknowledge CiteSeek&rsquo;s{" "}
              <Link
                href="/privacy"
                className="text-foreground underline underline-offset-4"
              >
                Privacy Policy
              </Link>
              .
            </p>
          </CardFooter>
        )}
      </Card>
    </main>
  );
}
