import { beforeEach, expect, it, vi } from "vitest";

import { DELETE } from "./route";

const { getActor, deleteUserAccount, signOut } = vi.hoisted(() => ({
  getActor: vi.fn(),
  deleteUserAccount: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("@/lib/auth/actor", () => ({ getActor }));
vi.mock("@/lib/users/deletion", () => ({ deleteUserAccount }));
vi.mock("@/auth", () => ({ signOut }));

beforeEach(() => {
  vi.resetAllMocks();
  getActor.mockResolvedValue({ type: "user", id: "ada" });
});

it("leaves the reader signed in when the delete fails", async () => {
  deleteUserAccount.mockRejectedValue(new Error("refused by the database"));

  await expect(DELETE()).rejects.toThrow("refused by the database");
  expect(signOut).not.toHaveBeenCalled();
});

it("signs out once the account is gone", async () => {
  deleteUserAccount.mockResolvedValue(true);

  expect((await DELETE()).status).toBe(204);
  expect(deleteUserAccount).toHaveBeenCalledExactlyOnceWith("ada");
  expect(signOut).toHaveBeenCalledExactlyOnceWith({ redirect: false });
});

it.each([
  ["nobody", null],
  ["a guest", { type: "guest", id: "visitor" }],
])("deletes nothing for %s", async (_who, actor) => {
  getActor.mockResolvedValue(actor);

  expect((await DELETE()).status).toBe(401);
  expect(deleteUserAccount).not.toHaveBeenCalled();
});
