import express from "express";
import { signup, login, me, token } from "../controllers/auth.controller";
import { requireAuth } from "../middlewares/auth.middleware";
import { validateBody } from "../middlewares/validate.middleware";
import { loginSchema, tokenRequestSchema, userSchema } from "../schemas/user.schema";

const router = express.Router();

router.post("/signup", validateBody(userSchema), signup);
router.post("/login", validateBody(loginSchema), login);
// The same login for API docs pages (OAuth2 "password" form). See `token`.
router.post("/token", validateBody(tokenRequestSchema), token);
router.get("/me", requireAuth, me);

export default router;
