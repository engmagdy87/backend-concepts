import { z } from "zod";
import { paginationSchema } from "./pagination.schema";
import { ORDER_STATUSES } from "../models/order.model";

/**
 * What `GET /admin/orders` reads from the URL:
 * - `?page=2&limit=20` (from `paginationSchema`)
 * - `?status=pending|paid` (optional; left out → every order)
 */
export const orderListSchema = paginationSchema.extend({
  status: z.enum(ORDER_STATUSES).optional(),
});

export type OrderListQuery = z.infer<typeof orderListSchema>;
