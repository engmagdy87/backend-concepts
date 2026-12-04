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
} from "../types/user.types";
import { hashPassword } from "../utils/password.utils";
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
