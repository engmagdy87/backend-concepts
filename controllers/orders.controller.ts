import { Request, Response } from "express";
import {
  getOrdersService,
  getAllOrdersService,
  getOrderStatsService,
} from "../services/order.service";
import { buildPageMeta, parseListQuery } from "../utils/pagination.utils";
import { orderListSchema } from "../schemas/order-list.schema";

/** GET /orders: your own orders (paid and pending), newest first, with their lines. */
export const getOrders = async (req: Request, res: Response) => {
  res.json({ data: await getOrdersService(req.user!.userId) });
};

/** GET /admin/orders?page=&limit=&status=: every user's orders, paged, newest first. */
export const getAllOrders = async (req: Request, res: Response) => {
  const list = parseListQuery(orderListSchema, req.query);
  if (!list.ok) {
    return res.status(400).json({ message: "Invalid query", errors: list.errors });
  }
  const { page, limit } = list.query;

  const [orders, totalItems] = await getAllOrdersService(list.query);
  res.json({ data: orders, meta: buildPageMeta(totalItems, page, limit) });
};

/** GET /admin/stats: numbers for the admin dashboard's home page. */
export const getStats = async (_req: Request, res: Response) => {
  res.json({ data: await getOrderStatsService() });
};
