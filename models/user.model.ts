import {
  type EntityManager,
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
} from "typeorm";
import AppDataSource from "../utils/database.utils";
import {
  USER_ROLES,
  type AdminUpdateUserBody,
  type UserInput,
  type UserOutput,
  type UserRole,
} from "../types/user.types";
import type { UserListQuery } from "../schemas/user.schema";
import { parseId } from "../utils/number.utils";

function userRepository() {
  return AppDataSource.getRepository(User);
}

@Entity({ name: "users" })
class User {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "varchar", length: 255, unique: true })
  email!: string;

  @Column({ type: "varchar", length: 255 })
  password!: string;

  @Column({ type: "varchar", length: 100 })
  firstName!: string;

  @Column({ type: "varchar", length: 100 })
  lastName!: string;

  @Column({ type: "enum", enum: USER_ROLES, default: "customer" })
  role!: UserRole;

  @CreateDateColumn()
  createdAt!: Date;

  constructor(userData?: UserInput, role: UserRole = "customer") {
    if (!userData) return;
    this.email = userData.email;
    this.password = userData.password;
    this.firstName = userData.firstName;
    this.lastName = userData.lastName;
    this.role = role;
  }

  async save(): Promise<User> {
    return userRepository().save(this);
  }

  /** `res.json()` calls this, so the password hash never leaves the API. */
  toJSON(): UserOutput {
    const { password: _password, ...publicUser } = this;
    return publicUser;
  }

  static async update(
    id: number,
    userData: AdminUpdateUserBody,
    manager?: EntityManager, // pass one to run inside the caller's transaction
  ): Promise<User | undefined> {
    const repo = manager ? manager.getRepository(User) : userRepository();
    const user = await repo.findOneBy({ id });
    if (!user) {
      return undefined;
    }

    user.email = userData.email;
    if (userData.password !== undefined) user.password = userData.password;
    user.firstName = userData.firstName;
    user.lastName = userData.lastName;
    return repo.save(user);
  }

  static async delete(id: number): Promise<boolean> {
    const user = await userRepository().findOneBy({ id });
    if (!user) {
      return false;
    }
    return !!(await userRepository().remove(user));
  }

  static async fetchUsers(): Promise<User[]> {
    return userRepository().find();
  }

  /** One page of users: search (name/email), role filter, sort; plus the total that matches. */
  static async list({ page, limit, search, role, sort, order }: UserListQuery): Promise<[User[], number]> {
    const qb = userRepository().createQueryBuilder("user");
    if (role) qb.andWhere("user.role = :role", { role });
    if (search) {
      // Escape LIKE wildcards so "50%" searches for the text, not "anything".
      const like = `%${search.replace(/[\\%_]/g, "\\$&")}%`;
      qb.andWhere(
        "(user.email LIKE :like OR user.firstName LIKE :like OR user.lastName LIKE :like)",
        { like },
      );
    }
    qb.orderBy(`user.${sort}`, order === "desc" ? "DESC" : "ASC");
    if (sort !== "id") qb.addOrderBy("user.id", "ASC");
    return qb.skip((page - 1) * limit).take(limit).getManyAndCount();
  }

  static async fetchUserById(id: unknown): Promise<User | undefined> {
    const parsedId = parseId(id);
    if (parsedId === null) {
      return undefined;
    }
    return (await userRepository().findOneBy({ id: parsedId })) ?? undefined;
  }

  static async fetchUserByEmail(email: string): Promise<User | undefined> {
    return (await userRepository().findOneBy({ email })) ?? undefined;
  }
}

export default User;
