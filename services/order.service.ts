import { In } from "typeorm";
import { AppDataSource } from "../utils/database.utils";
import Order from "../models/order.model";
import type { PaginationQuery } from "../schemas/pagination.schema";
import type { OrderListQuery } from "../schemas/order-list.schema";

/** One page of the user's own orders with their lines, newest first, plus the total. */
export const getOrdersService = async (userId: number, { page, limit }: PaginationQuery) => {
  const repo = AppDataSource.getRepository(Order);
  // Page the order ids first (joining items would make several rows per order).
  const [pageOrders, totalItems] = await repo.findAndCount({
    select: { id: true },
    where: { userId }, // only yours: userId comes from the token
    order: { id: "DESC" },
    skip: (page - 1) * limit,
    take: limit,
  });
  const orders = pageOrders.length
    ? await repo.find({
        where: { id: In(pageOrders.map((o) => o.id)) },
        relations: { items: true },
        order: { id: "DESC", items: { id: "ASC" } },
      })
    : [];
  return [orders, totalItems] as const;
};

/** One of the user's orders, or null (missing OR someone else's: the caller sends 404 for both). */
export const getMyOrderService = async (userId: number, orderId: number): Promise<Order | null> =>
  AppDataSource.getRepository(Order).findOne({
    where: { id: orderId, userId },
    relations: { items: true },
    order: { items: { id: "ASC" } },
  });

/**
 * Admin: one page of every user's orders, newest first, with their lines and
 * the buyer. Returns `[orders, totalItems]` like the product lists.
 */
export const getAllOrdersService = async ({ page, limit, status }: OrderListQuery) => {
  const repo = AppDataSource.getRepository(Order);

  // Step 1: which orders are on this page, and how many match in all.
  // Only the orders table here: paging a query that also joins the items
  // (one row per item) mixed up pages (an order showed up on two pages).
  const [pageOrders, totalItems] = await repo.findAndCount({
    select: { id: true },
    where: status ? { status } : {}, // no status → every order
    order: { id: "DESC" },
    skip: (page - 1) * limit,
    take: limit,
  });

  // Step 2: load just those orders with their items and buyer.
  const orders = pageOrders.length
    ? await repo.find({
        where: { id: In(pageOrders.map((o) => o.id)) },
        relations: { items: true, user: true },
        order: { id: "DESC", items: { id: "ASC" } },
      })
    : [];

  // Only the buyer fields the dashboard needs (no role, no password).
  const data = orders.map(({ user, ...order }) => ({
    ...order,
    user: user
      ? { id: user.id, firstName: user.firstName, lastName: user.lastName, email: user.email }
      : null,
  }));
  return [data, totalItems] as const;
};

/** Admin dashboard numbers: all orders, paid orders, money taken (paid totals). */
export const getOrderStatsService = async () => {
  // One SQL query: COUNT(*) counts rows; SUM(status = 'paid') counts the paid
  // ones (true = 1, false = 0 in MySQL); the CASE adds up only paid totals.
  const row = await AppDataSource.getRepository(Order)
    .createQueryBuilder("o")
    .select("COUNT(*)", "orders")
    .addSelect("COALESCE(SUM(o.status = 'paid'), 0)", "paidOrders")
    .addSelect("COALESCE(SUM(CASE WHEN o.status = 'paid' THEN o.total ELSE 0 END), 0)", "revenue")
    .getRawOne<{ orders: string; paidOrders: string; revenue: string }>();

  // MySQL sends these back as text ("12", "345.50"), so turn them into numbers.
  return {
    orders: Number(row?.orders ?? 0),
    paidOrders: Number(row?.paidOrders ?? 0),
    revenue: Number(row?.revenue ?? 0),
  };
};
