import { z } from "zod";
import { USER_ROLES } from "../types/user.types";

/**
 * Response shapes, for the API docs only.
 * Request bodies and list options are NOT here: the docs reuse the real
 * zod schemas from `schemas/`, the same ones the API checks requests with.
 * Responses aren't checked at runtime, so these describe what the
 * controllers send; keep them in step when a response changes.
 *
 * `.meta({ id })` makes each one a named, reusable schema in the docs
 * (`components/schemas/Product`), instead of being repeated everywhere.
 */

export const messageSchema = z
  .object({ message: z.string() })
  .meta({ id: "Message", example: { message: "Product not found" } });

export const validationErrorSchema = z
  .object({
    message: z.string(),
    errors: z.record(z.string(), z.array(z.string())),
  })
  .meta({
    id: "ValidationError",
    description: "Every bad field, with what's wrong with it.",
    example: { message: "Invalid body", errors: { price: ["Invalid input: expected number, received string"] } },
  });

export const productResponseSchema = z
  .object({
    id: z.number().int(),
    title: z.string(),
    price: z.number(),
    description: z.string(),
    imageUrl: z.string().nullable().meta({ description: "`/images/<file>`, or null until an image is uploaded" }),
    isPublished: z.boolean(),
  })
  .meta({
    id: "Product",
    example: {
      id: 31,
      title: "iPhone 6",
      price: 299.99,
      description: "The iPhone 6 is a stylish and capable smartphone...",
      imageUrl: "/images/0b6f3c1e-8d2a-4c55-9f1e-2a7b9c4d5e6f.webp",
      isPublished: true,
    },
  });

export const pageMetaSchema = z
  .object({
    totalItems: z.number().int(),
    currentPage: z.number().int(),
    lastPage: z.number().int(),
    hasNextPage: z.boolean(),
    hasPreviousPage: z.boolean(),
    nextPage: z.number().int().nullable(),
    previousPage: z.number().int().nullable(),
  })
  .meta({
    id: "PageMeta",
    description: "Counts only the items that match the filters and search.",
    example: {
      totalItems: 40,
      currentPage: 2,
      lastPage: 8,
      hasNextPage: true,
      hasPreviousPage: true,
      nextPage: 3,
      previousPage: 1,
    },
  });

export const userResponseSchema = z
  .object({
    id: z.number().int(),
    email: z.string(),
    firstName: z.string(),
    lastName: z.string(),
    role: z.enum(USER_ROLES),
    createdAt: z.string().meta({ format: "date-time" }),
  })
  .meta({ id: "User", description: "Never includes the password." });

export const cartItemResponseSchema = z
  .object({
    id: z.number().int(),
    cartId: z.number().int(),
    productId: z.number().int(),
    quantity: z.number().int(),
    product: productResponseSchema,
  })
  .meta({ id: "CartItem" });

export const orderItemResponseSchema = z
  .object({
    id: z.number().int(),
    orderId: z.number().int(),
    productId: z.number().int().nullable().meta({ description: "null if the product was deleted later" }),
    title: z.string().meta({ description: "Copied at checkout" }),
    price: z.number().meta({ description: "Copied at checkout" }),
    quantity: z.number().int(),
  })
  .meta({ id: "OrderItem" });

export const orderResponseSchema = z
  .object({
    id: z.number().int(),
    userId: z.number().int(),
    status: z.enum(["pending", "paid"]),
    total: z.number(),
    createdAt: z.string().meta({ format: "date-time" }),
    items: z.array(orderItemResponseSchema),
  })
  .meta({ id: "Order" });

export const orderBuyerSchema = z
  .object({
    id: z.number().int(),
    firstName: z.string(),
    lastName: z.string(),
    email: z.string(),
  })
  .meta({ id: "OrderBuyer" });

export const adminOrderResponseSchema = orderResponseSchema
  .extend({
    userId: z.number().int().nullable().meta({ description: "null if the user was deleted (the order stays)" }),
    user: orderBuyerSchema.nullable().meta({ description: "The buyer; null if the user was deleted" }),
  })
  .meta({ id: "AdminOrder", description: "An order as in `GET /orders`, plus the buyer." });

export const orderStatsSchema = z
  .object({
    orders: z.number().int().meta({ description: "All orders (pending and paid)" }),
    paidOrders: z.number().int().meta({ description: "Paid orders" }),
    revenue: z.number().meta({ description: "Sum of the paid orders' totals" }),
  })
  .meta({ id: "OrderStats", example: { orders: 12, paidOrders: 9, revenue: 1234.5 } });
