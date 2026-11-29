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
import {
  loginSchema,
  refreshTokenSchema,
  tokenRequestSchema,
  userSchema,
} from "../schemas/user.schema";

const router = express.Router();

router.post("/signup", validateBody(userSchema), signup);
router.post("/login", validateBody(loginSchema), login);
// The same login for API docs pages (OAuth2 "password" form). See `token`.
router.post("/token", validateBody(tokenRequestSchema), token);
// New access + refresh token for a refresh token (rotation). No access token
// needed: it's usually expired by then; the refresh token is the proof.
router.post("/refresh", validateBody(refreshTokenSchema), refresh);
// Log out this device (revoke its refresh token). Also no access token needed,
// so logout still works after the access token expired.
router.post("/logout", validateBody(refreshTokenSchema), logout);
// Log out every device: needs a valid access token (it says WHO you are).
router.post("/logout-all", requireAuth, logoutAll);
router.get("/me", requireAuth, me);

export default router;
