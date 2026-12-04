import { Request, Response } from "express";
import User from "../models/user.model";
import type {
  AddUserBody,
  AdminUpdateUserBody,
  UserRole,
  UserRuleError,
  UserRuleResult,
} from "../types/user.types";
import {
  changeUserRoleService,
  createUserService,
  deleteUserService,
  listUsersService,
  updateUserService,
} from "../services/user.service";
import { buildPageMeta, parseListQuery } from "../utils/pagination.utils";
import { userListSchema } from "../schemas/user.schema";

export const addUser = async (
  req: Request<unknown, unknown, AddUserBody>,
  res: Response,
) => {
  // validateBody(addUserSchema) already checked every field and defaulted `role`.
  const { role, ...userData } = req.body;
  const user = await createUserService(userData, role);

  if (!user) {
    return res.status(409).json({ message: "Email already exists", code: "EMAIL_IN_USE" });
  }

  res.status(201).json({
    message: "User added successfully",
    data: user,
  });
};

export const updateUser = async (
  req: Request<{ id: string }, unknown, AdminUpdateUserBody>,
  res: Response,
) => {
  const parsedId = Number(req.params.id); // already checked by validateIdParam (400)

  const result = await updateUserService(parsedId, req.body);

  if (result.status === "not_found") {
    return res.status(404).json({ message: "User not found", code: "USER_NOT_FOUND" });
  }
  if (result.status === "email_in_use") {
    return res.status(409).json({ message: "Email already in use", code: "EMAIL_IN_USE" });
  }

  res.json({ message: "User updated successfully", data: result.user });
};

const RULE_MESSAGES: Record<UserRuleError, string> = {
  CANNOT_DELETE_SELF: "You can't delete your own account",
  CANNOT_CHANGE_OWN_ROLE: "You can't change your own role",
  LAST_ADMIN_DELETE: "The last admin can't be deleted",
  LAST_ADMIN_DEMOTE: "The last admin can't be demoted",
};

/** Shared by delete and role change: 404, or 409 with the rule's own code. */
const sendRuleFailure = (res: Response, result: UserRuleResult): boolean => {
  if (result.status === "not_found") {
    res.status(404).json({ message: "User not found", code: "USER_NOT_FOUND" });
    return true;
  }
  if (result.status === "rule") {
    res.status(409).json({ message: RULE_MESSAGES[result.code], code: result.code });
    return true;
  }
  return false;
};

export const changeUserRole = async (
  req: Request<{ id: string }, unknown, { role: UserRole }>,
  res: Response,
) => {
  const result = await changeUserRoleService(
    req.user!.userId,
    Number(req.params.id),
    req.body.role,
  );
  if (sendRuleFailure(res, result)) return;
  res.json({ message: "Role updated successfully", data: result.status === "ok" ? result.user : undefined });
};

export const deleteUser = async (
  req: Request<{ id: string }, unknown, unknown>,
  res: Response,
) => {
  const result = await deleteUserService(req.user!.userId, Number(req.params.id));
  if (sendRuleFailure(res, result)) return;
  res.json({ message: "User deleted successfully" });
};

/** GET /admin/users?page=&limit=&search=&role=&sort=&order= */
export const fetchUsers = async (req: Request, res: Response) => {
  const list = parseListQuery(userListSchema, req.query);
  if (!list.ok) {
    return res.status(400).json({ message: "Invalid query", errors: list.errors });
  }
  const [users, totalItems] = await listUsersService(list.query);
  res.json({ data: users, meta: buildPageMeta(totalItems, list.query.page, list.query.limit) });
};

export const fetchUserById = async (
  req: Request<{ id: string }>,
  res: Response,
) => {
  const user = await User.fetchUserById(req.params.id);
  if (!user) {
    return res.status(404).json({ message: "User not found", code: "USER_NOT_FOUND" });
  }
  res.json({ data: user });
};
