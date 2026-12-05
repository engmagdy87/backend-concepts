import User from "../models/user.model";
import { Not, type EntityManager } from "typeorm";
import AppDataSource from "../utils/database.utils";
import { revokeAllRefreshTokens } from "./refresh-token.service";
import type { UserListQuery } from "../schemas/user.schema";
import type {
  AdminUpdateUserBody,
  UserRuleResult,
  UpdateUserResult,
  UserInput,
  UserOutput,
  UserRole,
  UpdateMeBody,
  MyAccountResult,
} from "../types/user.types";
import { hashPassword, verifyPassword } from "../utils/password.utils";
import { isDuplicateKeyError } from "../utils/database.utils";

export const createUserService = async (
  userData: UserInput,
  role: UserRole = "customer",
): Promise<UserOutput | null> => {
  const existingUser = await User.fetchUserByEmail(userData.email);

  if (existingUser) {
    return null;
  }
  const passwordHash = await hashPassword(userData.password);
  const user = new User({ ...userData, password: passwordHash }, role);

  try {
    return await user.save();
  } catch (err) {
    // Two signups with the same email at the same moment: both passed the
    // check above, MySQL's UNIQUE(email) stopped the second. Email taken → 409.
    if (isDuplicateKeyError(err)) return null;
    throw err; // anything else really broke → 500
  }
};

/**
 * Admin edit (PUT): `password` is optional. Left out → the hash stays.
 * Sent → re-hashed, and every refresh token of the user is revoked, so every
 * device must log in again (access tokens just run out, at most JWT_EXPIRES_IN).
 */
export const updateUserService = async (
  userId: number,
  userData: AdminUpdateUserBody,
): Promise<UpdateUserResult> => {
  const existingUser = await User.fetchUserById(userId);

  if (!existingUser) return { status: "not_found" };

  const newEmailOwner = await User.fetchUserByEmail(userData.email);

  if (newEmailOwner && newEmailOwner.id !== userId)
    return { status: "email_in_use" };

  const passwordHash =
    userData.password === undefined ? undefined : await hashPassword(userData.password);

  let updatedUser;
  try {
    // One transaction: the new password and the token revoke succeed or fail together.
    updatedUser = await AppDataSource.transaction(async (manager) => {
      const saved = await User.update(userId, { ...userData, password: passwordHash }, manager);
      if (saved && passwordHash !== undefined) await revokeAllRefreshTokens(userId, manager);
      return saved;
    });
  } catch (err) {
    // Someone else took this email between our check and the save → 409.
    if (isDuplicateKeyError(err)) return { status: "email_in_use" };
    throw err;
  }

  if (!updatedUser) return { status: "not_found" };

  return { status: "ok", user: updatedUser };
};

/**
 * Change a role. Rules (409 each): not your own role; the last admin can't be
 * demoted. The check and the change run in one transaction with the admin
 * rows locked, so two admins can't demote each other at the same moment.
 */
export const changeUserRoleService = async (
  actorId: number,
  userId: number,
  role: UserRole,
): Promise<UserRuleResult> =>
  retryOnDeadlock(() => AppDataSource.transaction(async (manager) => {
    const target = await manager.findOne(User, {
      where: { id: userId },
      lock: { mode: "pessimistic_write" },
    });
    if (!target) return { status: "not_found" } as const;
    if (target.id === actorId) {
      return { status: "rule", code: "CANNOT_CHANGE_OWN_ROLE" } as const;
    }
    if (target.role === role) return { status: "ok", user: target } as const;
    if (target.role === "admin" && role !== "admin" && (await isLastAdmin(manager, target.id))) {
      return { status: "rule", code: "LAST_ADMIN_DEMOTE" } as const;
    }
    target.role = role;
    return { status: "ok", user: await manager.save(target) } as const;
  }));

/** Delete a user. Rules (409 each): not yourself; the last admin can't be deleted. */
export const deleteUserService = async (
  actorId: number,
  userId: number,
): Promise<UserRuleResult> =>
  retryOnDeadlock(() => AppDataSource.transaction(async (manager) => {
    const target = await manager.findOne(User, {
      where: { id: userId },
      lock: { mode: "pessimistic_write" },
    });
    if (!target) return { status: "not_found" } as const;
    if (target.id === actorId) {
      return { status: "rule", code: "CANNOT_DELETE_SELF" } as const;
    }
    if (target.role === "admin" && (await isLastAdmin(manager, target.id))) {
      return { status: "rule", code: "LAST_ADMIN_DELETE" } as const;
    }
    await manager.remove(target);
    return { status: "ok" } as const;
  }));

const err = (code: Extract<MyAccountResult, { status: "error" }>["code"]) =>
  ({ status: "error", code }) as const;

/** Loads the logged-in user's row with a write lock (inside a transaction). */
const lockUser = (manager: EntityManager, userId: number) =>
  manager.findOne(User, { where: { id: userId }, lock: { mode: "pessimistic_write" } });

/**
 * `PATCH /auth/me`. Name-only changes need no password. A different email
 * needs `currentPassword`. Tokens are not touched.
 */
export const updateMyProfileService = async (
  userId: number,
  body: UpdateMeBody,
): Promise<MyAccountResult> => {
  try {
    return await AppDataSource.transaction(async (manager) => {
      const user = await lockUser(manager, userId);
      if (!user) return err("USER_NOT_FOUND");

      const emailChanges =
        body.email !== undefined && body.email.toLowerCase() !== user.email.toLowerCase();
      if (emailChanges) {
        if (body.currentPassword === undefined) return err("CURRENT_PASSWORD_REQUIRED");
        if (!(await verifyPassword(body.currentPassword, user.password))) return err("WRONG_PASSWORD");
        user.email = body.email!;
      }
      if (body.firstName !== undefined) user.firstName = body.firstName;
      if (body.lastName !== undefined) user.lastName = body.lastName;
      return { status: "ok", user: await manager.save(user) } as const;
    });
  } catch (e) {
    if (isDuplicateKeyError(e)) return err("EMAIL_IN_USE"); // email taken (also the race)
    throw e;
  }
};

/**
 * `POST /auth/change-password`: new hash + every refresh token revoked, in one
 * transaction. The caller (auth service) then issues a fresh pair for this device.
 */
export const changeMyPasswordService = async (
  userId: number,
  currentPassword: string,
  newPassword: string,
): Promise<MyAccountResult> =>
  AppDataSource.transaction(async (manager) => {
    const user = await lockUser(manager, userId);
    if (!user) return err("USER_NOT_FOUND");
    if (!(await verifyPassword(currentPassword, user.password))) return err("WRONG_PASSWORD");
    if (currentPassword === newPassword) return err("SAME_PASSWORD");

    user.password = await hashPassword(newPassword);
    await manager.save(user);
    await revokeAllRefreshTokens(userId, manager);
    return { status: "ok" } as const;
  });

/**
 * `DELETE /auth/me`: needs the password; the last admin can't delete themselves.
 * Refresh tokens are revoked, then the row goes (cart cascades, orders keep, userId → NULL).
 */
export const deleteMyAccountService = async (
  userId: number,
  currentPassword: string,
): Promise<MyAccountResult> =>
  retryOnDeadlock(() => AppDataSource.transaction(async (manager) => {
    const user = await lockUser(manager, userId);
    if (!user) return err("USER_NOT_FOUND");
    if (!(await verifyPassword(currentPassword, user.password))) return err("WRONG_PASSWORD");
    if (user.role === "admin" && (await isLastAdmin(manager, user.id))) return err("LAST_ADMIN_DELETE");

    await revokeAllRefreshTokens(userId, manager);
    await manager.remove(user);
    return { status: "ok" } as const;
  }));

/**
 * Two admins changing each other at once can lock rows in opposite order;
 * MySQL then aborts one transaction (error 1213). Nothing was changed, so run it once more.
 */
const retryOnDeadlock = async <T>(run: () => Promise<T>): Promise<T> => {
  try {
    return await run();
  } catch (err) {
    if (typeof err === "object" && err !== null && "errno" in err && err.errno === 1213) {
      return run();
    }
    throw err;
  }
};

/** True when `adminId` is the only admin left. Locks the admin rows until the transaction ends. */
const isLastAdmin = async (manager: EntityManager, adminId: number): Promise<boolean> => {
  const others = await manager.count(User, {
    where: { role: "admin", id: Not(adminId) },
    lock: { mode: "pessimistic_write" },
  });
  return others === 0;
};

export const listUsersService = (query: UserListQuery) => User.list(query);
