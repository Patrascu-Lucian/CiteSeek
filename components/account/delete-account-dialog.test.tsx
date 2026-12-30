import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { DeleteAccountDialog } from "./delete-account-dialog";

const assign = vi.fn();

beforeEach(() => {
  assign.mockClear();
  vi.stubGlobal("location", { assign });
});
afterEach(() => vi.unstubAllGlobals());

async function deleteAccount(answer: () => Promise<Response>) {
  const fetch = vi.fn(answer);
  vi.stubGlobal("fetch", fetch);

  render(<DeleteAccountDialog accountId="ada" />);
  await userEvent.click(screen.getByRole("button", { name: "Delete account" }));
  const confirm = screen.getByRole("button", { name: "Delete my account" });
  expect(confirm).toBeDisabled();
  await userEvent.type(screen.getByRole("textbox"), "delete");
  await userEvent.click(confirm);

  expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/account/ada", {
    method: "DELETE",
  });
}

it("leaves for the landing page once the account is gone, and does nothing else", async () => {
  await deleteAccount(() =>
    Promise.resolve(new Response(null, { status: 204 })),
  );

  await waitFor(() => expect(assign).toHaveBeenCalledWith("/"));
  expect(screen.getByRole("button", { name: "Deleting…" })).toBeDisabled();
});

it("cannot be closed before the answer is in", async () => {
  await deleteAccount(() => new Promise(() => {}));
  await userEvent.keyboard("{Escape}");

  expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
});

const UNKNOWN =
  "Your account may not have been deleted. Reload the page: if it is still here, try again.";

it.each([
  [
    "the route's own reason",
    () =>
      Promise.resolve(
        Response.json({ error: "You seem to be signed out." }, { status: 401 }),
      ),
    "You seem to be signed out.",
  ],
  [
    "neither outcome when the route fails",
    () =>
      Promise.resolve(new Response("Internal Server Error", { status: 500 })),
    UNKNOWN,
  ],
  [
    "neither outcome when the reason is not text",
    () => Promise.resolve(Response.json({ error: {} }, { status: 504 })),
    UNKNOWN,
  ],
  [
    "neither outcome when the reply is lost",
    () => Promise.reject(new TypeError("Failed to fetch")),
    UNKNOWN,
  ],
])("gives %s, and stays", async (_what, answer, sentence) => {
  await deleteAccount(answer);

  expect(await screen.findByRole("alert")).toHaveTextContent(sentence);
  expect(assign).not.toHaveBeenCalled();
  expect(
    screen.getByRole("button", { name: "Delete my account" }),
  ).toBeEnabled();
});
