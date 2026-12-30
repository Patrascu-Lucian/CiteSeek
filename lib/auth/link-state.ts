import { createHash } from "node:crypto";

/**
 * Whose page asked for a link, in OAuth's `state`, which the provider sends back
 * unchanged. A hash, because it has no use for an id of ours. Auth.js would
 * replace it for a provider with its own `state` check, which ours do not have.
 */
export const linkState = (accountId: string) =>
  createHash("sha256").update(accountId).digest("base64url");
