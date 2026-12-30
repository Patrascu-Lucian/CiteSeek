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

const deleteAda = () =>
  DELETE(new Request("http://localhost/api/account/ada"), {
    params: Promise.resolve({ accountId: "ada" }),
  });

it("leaves the reader signed in when the delete fails", async () => {
  deleteUserAccount.mockRejectedValue(new Error("refused by the database"));

  await expect(deleteAda()).rejects.toThrow("refused by the database");
  expect(signOut).not.toHaveBeenCalled();
});

it("signs out once the account is gone", async () => {
  deleteUserAccount.mockResolvedValue(true);

  expect((await deleteAda()).status).toBe(204);
  expect(deleteUserAccount).toHaveBeenCalledExactlyOnceWith("ada");
  expect(signOut).toHaveBeenCalledExactlyOnceWith({ redirect: false });
});

it.each([
  ["nobody", null, 401],
  ["a guest", { type: "guest", id: "visitor" }, 401],
  ["an account that signed in since", { type: "user", id: "grace" }, 409],
])("deletes nothing for %s", async (_who, actor, status) => {
  getActor.mockResolvedValue(actor);

  expect((await deleteAda()).status).toBe(status);
  expect(deleteUserAccount).not.toHaveBeenCalled();
  expect(signOut).not.toHaveBeenCalled();
});
