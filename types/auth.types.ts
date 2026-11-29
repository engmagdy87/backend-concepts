import type { z } from "zod";
import type { loginSchema, refreshTokenSchema, tokenRequestSchema } from "../schemas/user.schema";
import type { UserInput, UserRole } from "./user.types";

/** Signup uses the same shape as a user (no `role`). */
export type SignupBody = UserInput;

export type LoginBody = z.infer<typeof loginSchema>;

export type TokenRequestBody = z.infer<typeof tokenRequestSchema>;

export type RefreshTokenBody = z.infer<typeof refreshTokenSchema>;

export interface TokenPayload {
  userId: number;
  email: string;
  role: UserRole;
}

export interface LoginResponse {
  /** JWT for normal requests (short: `JWT_EXPIRES_IN`). */
  accessToken: string;
  /** For `POST /auth/refresh` and logout (long: `REFRESH_TOKEN_EXPIRES_IN`). */
  refreshToken: string;
}
