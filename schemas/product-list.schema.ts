import { z } from "zod";
import { paginationSchema } from "./pagination.schema";

/** Columns a product list may be sorted by. Anything else (e.g. `password`) → 400. */
export const PRODUCT_SORT_COLUMNS = ["id", "price", "title"] as const;

/** A price in the URL (`?minPrice=10`): text → number, must be 0 or more. */
const priceParam = z.coerce.number().nonnegative();

/**
 * Everything `GET /shop/products` and `GET /admin/products` read from the URL:
 * - `?page=2&limit=3` (from `paginationSchema`)
 * - `?sort=price&order=desc`
 * - `?minPrice=10&maxPrice=50` (both ends included)
 * - `?isPublished=true|false` (admin list only; the shop list always shows published)
 * - `?q=phone` (search in title or description)
 * All optional. Nothing sent → every product, sorted by `id` (same as before).
 *
 * The fields alone, without the min ≤ max check. The API docs use this one,
 * because zod can't `.omit()` fields from a schema that has a `.refine()`.
 */
export const productListFields = paginationSchema.extend({
  sort: z.enum(PRODUCT_SORT_COLUMNS).default("id"),
  order: z.enum(["asc", "desc"]).default("asc"),
  minPrice: priceParam.optional(),
  maxPrice: priceParam.optional(),
  // URL values are text. `z.coerce.boolean()` would turn "false" into true
  // (any non-empty text is true), so accept exactly "true"/"false" instead.
  isPublished: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
  // Search text. Trimmed; an empty `?q=` (empty search box) means "no search".
  q: z
    .string()
    .trim()
    .max(100)
      .transform((value) => value || undefined)
      .optional(),
});

/** What the routes use: the fields plus the check across two of them. */
export const productListSchema = productListFields.refine(
  (q) => q.minPrice === undefined || q.maxPrice === undefined || q.minPrice <= q.maxPrice,
  { message: "maxPrice must be greater than or equal to minPrice", path: ["maxPrice"] },
);

export type ProductListQuery = z.infer<typeof productListSchema>;
