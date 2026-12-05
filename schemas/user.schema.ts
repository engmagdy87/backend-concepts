import { z } from "zod";
import { paginationSchema } from "./pagination.schema";
import { USER_ROLES } from "../types/user.types";

/**
 * A user body for signup, admin add-user, and admin update-user.
 * `role` is not here: signup and update must never set it. If a client sends
 * it anyway, it is dropped (mass-assignment protection).
 */
export const userSchema = z.object({
  email: z.email().max(255),
  // bcrypt only uses the first 72 bytes of a password, so longer ones would be cut silently.
  password: z.string().min(8).max(72),
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
});

/** Admin add-user may also choose a role (default `customer`). */
export const addUserSchema = userSchema.extend({
  role: z.enum(USER_ROLES).default("customer"),
});

/** Admin update-user: like `userSchema`, but `password` is optional (left out → unchanged). */
export const adminUpdateUserSchema = userSchema.extend({
  password: userSchema.shape.password.optional(),
});

/** `PATCH /admin/users/:id/role` body. */
export const roleBodySchema = z.object({ role: z.enum(USER_ROLES) });

/** `GET /admin/users` query: page, limit, search, role filter, sort. */
export const USER_SORT_COLUMNS = ["id", "email", "firstName", "lastName", "role", "createdAt"] as const;
export const userListSchema = paginationSchema.extend({
  search: z.string().trim().max(100).transform((v) => v || undefined).optional(),
  role: z.enum(USER_ROLES).optional(),
  sort: z.enum(USER_SORT_COLUMNS).default("id"),
  order: z.enum(["asc", "desc"]).default("asc"),
});
export type UserListQuery = z.infer<typeof userListSchema>;

/**
 * Login checks only that both fields are there. It does NOT apply the signup
 * rules: older accounts may have shorter passwords, and a login form should not
 * explain the password policy. The real check is the database (401).
 */
export const loginSchema = z.object({
  email: z.string().trim().min(1),
  password: z.string().min(1),
});

/**
 * `POST /auth/token`: the same login, in the standard OAuth2 "password" format.
 * API docs pages (Scalar's Authorize button, Swagger UI) send it as a form:
 * `grant_type=password&username=<email>&password=...`.
 */
export const tokenRequestSchema = z.object({
  grant_type: z.literal("password"),
  username: z.string().trim().min(1),
  password: z.string().min(1),
});

/** `POST /auth/refresh` (and later logout): the refresh token from login. */
export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(1).max(200),
});

/**
 * `PATCH /auth/me`: edit my own profile. Send only what changes (at least one of
 * firstName, lastName, email). Changing the email also needs `currentPassword`
 * (checked in the service, which knows the current email). No `role`: dropped.
 */
export const updateMeSchema = z
  .object({
    firstName: userSchema.shape.firstName.optional(),
    lastName: userSchema.shape.lastName.optional(),
    email: userSchema.shape.email.optional(),
    currentPassword: z.string().min(1).max(72).optional(),
  })
  .refine((b) => b.firstName !== undefined || b.lastName !== undefined || b.email !== undefined, {
    message: "Send at least one of firstName, lastName, email",
  });

/** `POST /auth/change-password` body. */
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(72),
  newPassword: userSchema.shape.password,
});

/** `DELETE /auth/me` body. */
export const deleteMeSchema = z.object({
  currentPassword: z.string().min(1).max(72),
});
