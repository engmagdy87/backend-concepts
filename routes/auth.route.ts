import express from "express";
import {
  signup,
  login,
  me,
  token,
  refresh,
  logout,
  logoutAll,
} from "../controllers/auth.controller";
import { requireAuth } from "../middlewares/auth.middleware";
import { validateBody } from "../middlewares/validate.middleware";
import { loginLimiter, signupLimiter } from "../middlewares/rate-limit.middleware";
import {
  loginSchema,
  refreshTokenSchema,
  tokenRequestSchema,
  userSchema,
} from "../schemas/user.schema";

const router = express.Router();

// Limiters run first, so bad bodies count as tries too.
router.post("/signup", signupLimiter, validateBody(userSchema), signup);
router.post("/login", loginLimiter, validateBody(loginSchema), login);
// The same login for API docs pages (OAuth2 "password" form). See `token`.
// Same limiter as /login: one shared count of wrong passwords.
router.post("/token", loginLimiter, validateBody(tokenRequestSchema), token);
// New access + refresh token for a refresh token (rotation). No access token
// needed: it's usually expired by then; the refresh token is the proof.
// No rate limit: a refresh token is 32 random bytes, nobody can guess one.
router.post("/refresh", validateBody(refreshTokenSchema), refresh);
// Log out this device (revoke its refresh token). Also no access token needed,
// so logout still works after the access token expired.
router.post("/logout", validateBody(refreshTokenSchema), logout);
// Log out every device: needs a valid access token (it says WHO you are).
router.post("/logout-all", requireAuth, logoutAll);
router.get("/me", requireAuth, me);

export default router;
