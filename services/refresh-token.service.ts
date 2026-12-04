import { IsNull, type EntityManager } from "typeorm";
import AppDataSource from "../utils/database.utils";
import RefreshToken from "../models/refresh-token.model";
import {
  REFRESH_TOKEN_EXPIRES_IN,
  generateRefreshToken,
  hashRefreshToken,
} from "../utils/token.utils";

/**
 * A token used again within this time after it was revoked is just refused,
 * not treated as stolen. Two tabs refreshing at once, or a phone retrying on
 * a bad network, do this all the time; without a grace period the real user
 * would be logged out everywhere. (Auth0 calls it "reuse interval".)
 */
const REUSE_GRACE_MS = 10_000;

function refreshTokenRepository() {
  return AppDataSource.getRepository(RefreshToken);
}

/**
 * Creates a refresh token for a user (one per login, i.e. per "device").
 * Saves only its hash, and returns the real token: this is the one and only
 * time the server sees it in plain text. The client must keep it.
 */
export const issueRefreshToken = async (userId: number): Promise<string> => {
  const token = generateRefreshToken();
  await refreshTokenRepository().insert({
    userId,
    tokenHash: hashRefreshToken(token),
    expiresAt: new Date(Date.now() + REFRESH_TOKEN_EXPIRES_IN * 1000),
  });
  return token;
};

/** Why a refresh token was refused (the client only ever sees one 401). */
export type ConsumeRefreshTokenResult =
  | { ok: true; userId: number }
  | { ok: false; reason: "not_found" | "expired" | "reused" | "race" };

/**
 * Uses up a refresh token (rotation): checks it, then revokes it so it can
 * never be used again. The caller then issues a NEW pair for `userId`.
 *
 * - Unknown token → not_found.
 * - Past `expiresAt` → expired, and marked revoked (if it wasn't yet), so the
 *   table shows it can't be used any more. Checked FIRST: an expired token is
 *   harmless even if stolen, so using it (again) never sets off the theft
 *   alarm below and never logs out the user's other devices.
 * - Revoked in the last 10 seconds → most likely the same client twice
 *   (two tabs, a retry) → race: refused, nothing else happens.
 * - Revoked earlier → someone is using an old copy (stolen, or replayed).
 *   We can't tell the thief from the real user, so revoke ALL of this user's
 *   tokens: everyone logs in again → reused.
 * - Two requests with the same token at the same moment: the UPDATE only
 *   changes the row while `revokedAt` is still null, so exactly one request
 *   wins (affected = 1); the other gets race.
 */
export const consumeRefreshToken = async (token: string): Promise<ConsumeRefreshTokenResult> => {
  const repo = refreshTokenRepository();
  const row = await repo.findOneBy({ tokenHash: hashRefreshToken(token) });

  if (!row) {
    return { ok: false, reason: "not_found" };
  }
  if (row.expiresAt.getTime() <= Date.now()) {
    // Keeps an earlier revokedAt (logout, rotation) as it was.
    await repo.update({ id: row.id, revokedAt: IsNull() }, { revokedAt: new Date() });
    return { ok: false, reason: "expired" };
  }
  if (row.revokedAt) {
    if (Date.now() - row.revokedAt.getTime() < REUSE_GRACE_MS) {
      return { ok: false, reason: "race" };
    }
    await revokeAllRefreshTokens(row.userId);
    return { ok: false, reason: "reused" };
  }

  const result = await repo.update(
    { id: row.id, revokedAt: IsNull() }, // only if nobody revoked it meanwhile
    { revokedAt: new Date() },
  );
  if (result.affected !== 1) {
    return { ok: false, reason: "race" };
  }
  return { ok: true, userId: row.userId };
};

/** Revokes every still-usable refresh token of a user ("log out everywhere"). */
export const revokeAllRefreshTokens = async (
  userId: number,
  manager?: EntityManager, // pass one to run inside the caller's transaction
): Promise<void> => {
  const repo = manager ? manager.getRepository(RefreshToken) : refreshTokenRepository();
  await repo.update(
    { userId, revokedAt: IsNull() },
    { revokedAt: new Date() },
  );
};

/**
 * Logout of one device: revokes this refresh token if it's still usable.
 * Unknown or already revoked tokens are simply ignored (nothing to do).
 * The access token is not touched: it keeps working until it expires
 * (at most `JWT_EXPIRES_IN`), which is why access tokens are short.
 */
export const revokeRefreshToken = async (token: string): Promise<void> => {
  await refreshTokenRepository().update(
    { tokenHash: hashRefreshToken(token), revokedAt: IsNull() },
    { revokedAt: new Date() },
  );
};
