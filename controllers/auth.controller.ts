import { Request, Response } from "express";
import type { SignupBody, LoginBody, TokenRequestBody } from "../types/auth.types";
import { JWT_EXPIRES_IN } from "../utils/token.utils";
import {
  loginService,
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
  });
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
