import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  OneToMany,
  ManyToOne,
  JoinColumn,
} from "typeorm";
import OrderItem from "./order-item.model";
import type User from "./user.model";
import { decimalToNumber } from "../utils/number.utils";

export const ORDER_STATUSES = ["pending", "paid"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/**
 * One checkout. Starts `pending` when the user starts paying; becomes `paid`
 * only after Stripe confirms the payment.
 */
@Entity({ name: "orders" })
class Order {
  @PrimaryGeneratedColumn()
  id!: number;

  /**
   * The buyer. `null` once that user is deleted: the order stays (sales
   * history, revenue), only the link to the person goes (ON DELETE SET NULL).
   */
  @Column({ type: "int", unsigned: true, nullable: true })
  userId!: number | null;

  @Column({ type: "enum", enum: ORDER_STATUSES, default: "pending" })
  status!: OrderStatus;

  /** What the user agreed to pay, worked out on the server from our prices. */
  @Column({ type: "decimal", precision: 10, scale: 2, transformer: decimalToNumber })
  total!: number;

  /**
   * Stripe's id for this payment (UNIQUE: one payment → one order).
   * `select: false`: left out of every find, so it never shows up in API answers.
   * Searching by it (`where`) still works.
   */
  @Column({ type: "varchar", length: 255, nullable: true, select: false })
  stripeSessionId!: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  /**
   * `cascade: ["insert"]`: saving a new order also saves its new items, in one
   * `save` that TypeORM runs as a transaction (all or nothing).
   */
  @OneToMany(() => OrderItem, (item) => item.order, { cascade: ["insert"] })
  items!: OrderItem[];

  /**
   * The buyer. Only loaded when asked for (`relations: { user: true }`),
   * e.g. by the admin order list. Uses the `userId` column above.
   */
  // "User" by name, not `() => User`: importing user.model here would load
  // database.utils → every model → this file again (a circular import).
  @ManyToOne("User")
  @JoinColumn({ name: "userId" })
  user!: User | null;
}

export default Order;
