import { Request, Response } from "express";
import type {
  SignupBody,
  LoginBody,
  TokenRequestBody,
  RefreshTokenBody,
} from "../types/auth.types";
import { JWT_EXPIRES_IN } from "../utils/token.utils";
import {
  revokeAllRefreshTokens,
  revokeRefreshToken,
} from "../services/refresh-token.service";
import {
  loginService,
  refreshService,
  meService,
  signupService,
} from "../services/auth.service";

export const signup = async (
  req: Request<unknown, unknown, SignupBody>,
  res: Response,
) => {
  const user = await signupService(req.body);

  if (!user) {
    return res.status(409).json({ message: "Email already exists" });
  }

  res.status(201).json({ message: "User signed up successfully", data: user });
};

export const login = async (
  req: Request<unknown, unknown, LoginBody>,
  res: Response,
) => {
  const loginResponse = await loginService(req.body);

  if (!loginResponse) {
    return res.status(401).json({ message: "Invalid email or password" });
  }

  res.json({
    message: "User logged in successfully",
    data: loginResponse,
  });
};

/**
 * Same login as above, answered in the OAuth2 format that API docs tools
 * understand (Scalar's Authorize button fills in the token from it).
 * OAuth2 names the email field `username`, wants `access_token` at the top
 * level, and reports wrong credentials as 400 `invalid_grant`.
 */
export const token = async (
  req: Request<unknown, unknown, TokenRequestBody>,
  res: Response,
) => {
  const loginResponse = await loginService({
    email: req.body.username,
    password: req.body.password,
  });

  if (!loginResponse) {
    return res.status(400).json({
      error: "invalid_grant",
      error_description: "Invalid email or password",
    });
  }

  res.json({
    access_token: loginResponse.accessToken,
    token_type: "bearer",
    expires_in: JWT_EXPIRES_IN,
    refresh_token: loginResponse.refreshToken,
  });
};

/**
 * Trade a refresh token for a new pair. The old refresh token stops working.
 * Every failure (unknown, expired, already used, lost a race) gets the same
 * 401, so a caller learns nothing about which tokens exist. → log in again.
 */
export const refresh = async (
  req: Request<unknown, unknown, RefreshTokenBody>,
  res: Response,
) => {
  const tokens = await refreshService(req.body.refreshToken);

  if (!tokens) {
    return res.status(401).json({ message: "Invalid or expired refresh token" });
  }

  res.json({ message: "Tokens refreshed", data: tokens });
};

/**
 * Log out this device: its refresh token stops working, so no new access
 * tokens can be made. Always 204, even for an unknown or already revoked
 * token: logging out should always "work", and the answer must not tell a
 * caller whether a token exists. The client deletes both tokens.
 */
export const logout = async (
  req: Request<unknown, unknown, RefreshTokenBody>,
  res: Response,
) => {
  await revokeRefreshToken(req.body.refreshToken);
  res.status(204).send();
};

/**
 * Log out every device of the logged-in user: all their refresh tokens stop
 * working, so no device can get a new access token. Needs a valid access
 * token (requireAuth), so a stranger can't log you out. Access tokens already
 * handed out still work until they expire (at most `JWT_EXPIRES_IN`).
 */
export const logoutAll = async (req: Request, res: Response) => {
  await revokeAllRefreshTokens(req.user!.userId);
  res.status(204).send();
};

export const me = async (req: Request, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ message: "Not authenticated" });
  }

  const user = await meService(req.user.userId);

  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }

  res.json({ data: user });
};
