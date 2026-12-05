import { Request, Response } from "express";
import {
  getOrdersService,
  getMyOrderService,
  getAllOrdersService,
  getOrderStatsService,
} from "../services/order.service";
import { buildPageMeta, parseListQuery } from "../utils/pagination.utils";
import { paginationSchema } from "../schemas/pagination.schema";
import { parseId } from "../utils/number.utils";
import { orderListSchema } from "../schemas/order-list.schema";

/** GET /orders?page=&limit=: your own orders (paid and pending), newest first, with their lines. */
export const getOrders = async (req: Request, res: Response) => {
  const list = parseListQuery(paginationSchema, req.query);
  if (!list.ok) {
    return res.status(400).json({ message: "Invalid query", errors: list.errors });
  }
  const { page, limit } = list.query;
  const [orders, totalItems] = await getOrdersService(req.user!.userId, list.query);
  res.json({ data: orders, meta: buildPageMeta(totalItems, page, limit) });
};

/** GET /orders/:id: one of your orders. Someone else's looks the same as a missing one: 404. */
export const getOrder = async (req: Request<{ id: string }>, res: Response) => {
  const id = parseId(req.params.id);
  if (id === null) {
    return res.status(400).json({ message: "id must be a positive integer", code: "INVALID_ID" });
  }
  const order = await getMyOrderService(req.user!.userId, id);
  if (!order) {
    return res.status(404).json({ message: "Order not found", code: "ORDER_NOT_FOUND" });
  }
  res.json({ data: order });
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
