import { z } from "zod";

/**
 * Reads a list's URL options (`?page=&limit=&sort=...`) from `req.query`
 * with the given zod schema, e.g. `parseListQuery(productListSchema, req.query)`.
 * Not a middleware: Express 5's `req.query` is read-only, so the cleaned
 * values can't be put back on it. The controller gets them from here instead.
 */
export function parseListQuery<T extends z.ZodType>(schema: T, query: unknown) {
  const result = schema.safeParse(query);
  if (!result.success) {
    return {
      ok: false as const,
      errors: z.flattenError(result.error).fieldErrors,
    };
  }
  return { ok: true as const, query: result.data }; // e.g. { page, limit, sort, order }
}

/**
 * Everything a frontend needs to draw page buttons
 * (first, previous, current, next, last), worked out from the total count.
 */
export function buildPageMeta(totalItems: number, page: number, limit: number) {
  // 15 items, 3 per page → 5 pages. 0 items still counts as 1 (empty) page.
  const lastPage = Math.max(1, Math.ceil(totalItems / limit));
  const hasNextPage = page < lastPage;
  const hasPreviousPage = page > 1;

  return {
    totalItems,
    currentPage: page,
    lastPage,
    hasNextPage,
    hasPreviousPage,
    nextPage: hasNextPage ? page + 1 : null,
    // Past the end (page 99 of 5), "previous" leads back to the last real page.
    previousPage: hasPreviousPage ? Math.min(page - 1, lastPage) : null,
  };
}
