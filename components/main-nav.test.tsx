import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { MainNav } from "./main-nav";

vi.mock("next/navigation", () => ({ usePathname: () => "/account" }));

const signOut = vi.fn();

/** Open, by keyboard. */
async function openMenu() {
  render(
    <MainNav items={[{ href: "/account", label: "Account" }]}>
      <button onClick={signOut}>Sign out</button>
    </MainNav>,
  );
  const button = screen.getByRole("button", { name: "Menu" });
  button.focus();
  await userEvent.keyboard("{Enter}");
  await waitFor(() => expect(button).not.toHaveFocus());

  return button;
}

it("gives the keyboard back to the Menu button when the menu closes", async () => {
  const button = await openMenu();

  await userEvent.keyboard("{Escape}");

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await waitFor(() => expect(button).toHaveFocus());
});

it("does not sign out a reader who holds Enter on the Menu button", async () => {
  await openMenu();

  await userEvent.keyboard("{Enter}");

  expect(signOut).not.toHaveBeenCalled();
});
