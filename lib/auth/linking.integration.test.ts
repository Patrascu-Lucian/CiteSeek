import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { accounts, sessions } from "@/lib/db/schema";
import {
  TEST_PREFIX,
  cleanupTestRows,
  createTestClient,
  createTestUser,
} from "@/lib/db/test-helpers";

const cookieJar = vi.hoisted(() => new Map<string, string>());
const cookieHeader = vi.hoisted(
  () => () => [...cookieJar].map((pair) => pair.join("=")).join("; "),
);

vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve(cookieJar),
  headers: () =>
    Promise.resolve(
      new Headers({
        host: "localhost",
        "x-forwarded-proto": "http",
        cookie: cookieHeader(),
      }),
    ),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(url);
  },
}));

import { handlers, signIn } from "@/auth";
import { linkProviderAction } from "./actions";

const { client, db } = createTestClient();

const LOGIN = "integration-linking";
const GOOGLE = "https://accounts.google.com";

/** GitHub says who a login belongs to when asked, Google in the token itself. */
function providerReply(url: string) {
  const token = { access_token: "token", token_type: "bearer" };
  const person = {
    name: `${TEST_PREFIX}From a provider`,
    email: "from-a-provider@example.test",
  };

  if (url.endsWith("/.well-known/openid-configuration")) {
    return {
      issuer: GOOGLE,
      authorization_endpoint: `${GOOGLE}/auth`,
      token_endpoint: `${GOOGLE}/token`,
      userinfo_endpoint: `${GOOGLE}/userinfo`,
    };
  }
  if (url === `${GOOGLE}/token`) {
    const iat = Math.floor(Date.now() / 1000);
    const claims = { iss: GOOGLE, aud: "id", sub: LOGIN, iat, exp: iat + 60 };
    const parts = [{ alg: "RS256" }, { ...claims, ...person }].map((part) =>
      Buffer.from(JSON.stringify(part)).toString("base64url"),
    );
    return { ...token, id_token: [...parts, "unchecked"].join(".") };
  }
  return { ...token, ...person, id: LOGIN };
}

beforeEach(async () => {
  await cleanupTestRows(db);
  cookieJar.clear();
  for (const provider of ["GITHUB", "GOOGLE"]) {
    vi.stubEnv(`AUTH_${provider}_ID`, "id");
    vi.stubEnv(`AUTH_${provider}_SECRET`, "secret");
  }
  vi.stubGlobal("fetch", (url: string | URL) =>
    Promise.resolve(Response.json(providerReply(String(url)))),
  );
});

afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await cleanupTestRows(db);
  await client.end();
});

async function signedInAs(label: string) {
  const user = await createTestUser(db, label);
  const sessionToken = randomUUID();
  await db.insert(sessions).values({
    sessionToken,
    userId: user.id,
    expires: new Date(Date.now() + 60_000),
  });
  cookieJar.set("authjs.session-token", sessionToken);
  return user.id;
}

const signedOut = () => cookieJar.delete("authjs.session-token");

async function throughTheProvider(
  button: () => Promise<void>,
  inAnotherTab: () => unknown = () => undefined,
) {
  const sent = await button().then(
    () => "",
    (redirect: Error) => redirect.message,
  );
  await inAnotherTab();

  const asked = new URL(sent).searchParams;
  const answer = new URL(asked.get("redirect_uri")!);
  answer.searchParams.set("code", "code");
  if (asked.has("state")) answer.searchParams.set("state", asked.get("state")!);

  const response = await handlers.GET(
    new NextRequest(answer, { headers: { cookie: cookieHeader() } }),
  );
  const { pathname, search } = new URL(response.headers.get("location")!);
  return pathname + search;
}

async function ownerOfTheLogin() {
  const [row] = await db
    .select({ userId: accounts.userId })
    .from(accounts)
    .where(eq(accounts.providerAccountId, LOGIN));
  return row?.userId;
}

const REFUSED = "/sign-in?error=SessionChanged&callbackUrl=/account";

describe.each(["github", "google"])("a login from %s", (provider) => {
  const continueWithIt = () => signIn(provider, { redirectTo: "/w/mine" });

  it("is added to the account whose page asked", async () => {
    const ada = await signedInAs("Ada");

    const end = await throughTheProvider(() =>
      linkProviderAction(provider, ada),
    );

    expect(end).toBe("/account");
    expect(await ownerOfTheLogin()).toBe(ada);
  });

  it.each([
    ["another account signs in", () => signedInAs("Grace")],
    ["the reader signs out", signedOut],
  ])("is not added if %s before the answer", async (_, inAnotherTab) => {
    const ada = await signedInAs("Ada");

    const end = await throughTheProvider(
      () => linkProviderAction(provider, ada),
      inAnotherTab,
    );

    expect(end).toBe(REFUSED);
    expect(await ownerOfTheLogin()).toBeUndefined();
  });

  it("makes an account for somebody new", async () => {
    expect(await throughTheProvider(continueWithIt)).toBe("/w/mine");
    expect(await ownerOfTheLogin()).toBeDefined();
  });

  it("is not added to an account that has signed in since", async () => {
    const end = await throughTheProvider(continueWithIt, () =>
      signedInAs("Grace"),
    );

    expect(end).toBe(REFUSED);
    expect(await ownerOfTheLogin()).toBeUndefined();
  });

  it("still signs in if the account that has signed in since is its own", async () => {
    const end = await throughTheProvider(continueWithIt, async () => {
      await db.insert(accounts).values({
        userId: await signedInAs("Grace"),
        type: "oauth",
        provider,
        providerAccountId: LOGIN,
      });
    });

    expect(end).toBe("/w/mine");
  });
});
