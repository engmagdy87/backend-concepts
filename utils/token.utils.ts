import { createHash, randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import type { TokenPayload } from "../types/auth.types";
import { isUserRole } from "../types/user.types";
import { requireEnv } from "./env.utils";

const JWT_ALGORITHM = "HS256";
const JWT_SECRET = requireEnv("JWT_SECRET");
const JWT_SECRET_MIN_LENGTH = 32;

// A short secret can be guessed offline from one token, and then anyone can
// sign their own tokens (including admin ones).
if (JWT_SECRET.length < JWT_SECRET_MIN_LENGTH) {
  throw new Error(
    `JWT_SECRET must be at least ${JWT_SECRET_MIN_LENGTH} characters`,
  );
}
/** How long a token lives, in seconds (from `.env`). */
export const JWT_EXPIRES_IN = Number(requireEnv("JWT_EXPIRES_IN"));

if (!Number.isInteger(JWT_EXPIRES_IN) || JWT_EXPIRES_IN <= 0) {
  throw new Error("JWT_EXPIRES_IN must be a positive number of seconds");
}

/** How long a refresh token lives, in seconds (from `.env`, e.g. 604800 = 7 days). */
export const REFRESH_TOKEN_EXPIRES_IN = Number(requireEnv("REFRESH_TOKEN_EXPIRES_IN"));

if (!Number.isInteger(REFRESH_TOKEN_EXPIRES_IN) || REFRESH_TOKEN_EXPIRES_IN <= 0) {
  throw new Error("REFRESH_TOKEN_EXPIRES_IN must be a positive number of seconds");
}

export const signToken = (payload: TokenPayload): string =>
  jwt.sign(payload, JWT_SECRET, {
    algorithm: JWT_ALGORITHM,
    expiresIn: JWT_EXPIRES_IN,
  });

export const verifyToken = (token: string): TokenPayload | null => {
  try {
    const decoded = jwt.verify(token, JWT_SECRET, {
      algorithms: [JWT_ALGORITHM],
    });

    if (typeof decoded === "string") return null;

    if (!decoded.userId || !decoded.email || !decoded.role) return null;

    if (!isUserRole(decoded.role)) return null;

    return {
      userId: Number(decoded.userId),
      email: String(decoded.email),
      role: decoded.role,
    };
  } catch {
    return null;
  }
};

/**
 * A new refresh token: 32 random bytes as URL-safe text (43 characters).
 * Not a JWT: the server looks it up in the database anyway, so it needs no
 * signature or payload. Too random to guess.
 */
export const generateRefreshToken = (): string =>
  randomBytes(32).toString("base64url");

/**
 * SHA-256 of a refresh token, as 64 hex characters (what the table stores).
 * A fast hash is fine here, unlike passwords (bcrypt): the token is long and
 * random, so trying guesses is hopeless anyway.
 */
export const hashRefreshToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");
