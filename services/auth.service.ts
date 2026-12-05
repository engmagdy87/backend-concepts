import User from "../models/user.model";
import type { SignupBody, LoginBody, LoginResponse } from "../types/auth.types";
import type { MyAccountResult } from "../types/user.types";
import { UserOutput } from "../types/user.types";
import { verifyPassword } from "../utils/password.utils";
import { signToken } from "../utils/token.utils";
import { createUserService, changeMyPasswordService } from "./user.service";
import { issueRefreshToken, consumeRefreshToken } from "./refresh-token.service";

export const signupService = async (
  userData: SignupBody,
): Promise<UserOutput | null> => await createUserService(userData);

export const loginService = async ({
  email,
  password,
}: LoginBody): Promise<LoginResponse | null> => {
  const user = await User.fetchUserByEmail(email);
  if (!user) return null;

  const isPasswordValid = await verifyPassword(password, user.password);
  if (!isPasswordValid) return null;

  return issueTokens(user);
};

/**
 * A new access token + a new refresh token for a user.
 * Used by login and by refresh. Each login gets its own refresh token, so
 * each device can be logged out alone.
 */
const issueTokens = async (user: User): Promise<LoginResponse> => {
  const accessToken = signToken({
    userId: user.id,
    email: user.email,
    role: user.role,
  });
  const refreshToken = await issueRefreshToken(user.id);
  return { accessToken, refreshToken };
};

/**
 * `POST /auth/refresh`: trade a refresh token for a new pair.
 * The old refresh token is used up (see `consumeRefreshToken`).
 * The user is read again, so a changed role (or a deleted user) counts now,
 * not whatever the old access token said. null → 401.
 */
export const refreshService = async (
  refreshToken: string,
): Promise<LoginResponse | null> => {
  const used = await consumeRefreshToken(refreshToken);
  if (!used.ok) return null;

  const user = await User.fetchUserById(used.userId);
  if (!user) return null;

  return issueTokens(user);
};

export const meService = async (userId: number): Promise<UserOutput | null> =>
  (await User.fetchUserById(userId)) ?? null;

/**
 * Change my password. All refresh tokens are revoked (other devices log out),
 * then this device gets a new pair so it stays logged in.
 */
export const changePasswordService = async (
  userId: number,
  currentPassword: string,
  newPassword: string,
): Promise<{ status: "ok"; tokens: LoginResponse } | Extract<MyAccountResult, { status: "error" }>> => {
  const result = await changeMyPasswordService(userId, currentPassword, newPassword);
  if (result.status === "error") return result;
  const user = await User.fetchUserById(userId);
  if (!user) return { status: "error", code: "USER_NOT_FOUND" };
  return { status: "ok", tokens: await issueTokens(user) };
};
