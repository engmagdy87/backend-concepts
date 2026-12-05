import { rateLimit } from "express-rate-limit";

// Rate limits: how many tries one IP address gets in a time window. Over the
// limit → 429 "Too Many Requests" until the window ends. The answer carries
// `RateLimit` / `RateLimit-Policy` headers (how many tries are left, when it
// resets) and `Retry-After` once blocked.
//
// The IP comes from req.ip, so behind a host's proxy TRUST_PROXY must be set,
// or every visitor shares the proxy's IP (and one limit).
//
// The counts live in this process's memory: a restart resets them, and two
// copies of the app would count separately (a shared Redis store → later).

/**
 * Login (`/auth/login` and `/auth/token`, the same password check): 10 wrong
 * tries per 15 minutes per IP. Successful logins don't count, so a real user
 * who types the right password is never blocked. Both routes use this one
 * limiter, so they share one count (switching routes doesn't give more tries).
 */
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { message: "Too many failed logins, try again later", code: "TOO_MANY_ATTEMPTS" },
});

/** Sign-ups: 10 per hour per IP, so a script can't create thousands of accounts. */
export const signupLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { message: "Too many sign-ups, try again later", code: "TOO_MANY_ATTEMPTS" },
});

/**
 * "My account" actions that ask for the password (`PATCH`/`DELETE /auth/me`,
 * `POST /auth/change-password`): 10 WRONG passwords per 15 minutes per USER
 * (not per IP: an office behind one IP doesn't share tries). Counted apart
 * from login. Only a wrong password counts: the controller sets
 * `res.locals.wrongPassword`; validation errors, 409s and successes don't.
 * Runs after `requireAuth`, so `req.user` exists.
 */
export const accountLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (_req, res) => res.locals.wrongPassword !== true,
  keyGenerator: (req) => `user:${req.user!.userId}`,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { message: "Too many failed attempts, try again later", code: "TOO_MANY_ATTEMPTS" },
});
