# List API plan (sort, filter, search)

The rest of the "list knobs" from `docs/BACKEND-REFERENCE.md` → Drafts. Pagination is done (`chapter-pagination`); this adds **sort → filter → search** to the two product lists. No course section for this one; it's our own feature. Implement in order, one step at a time.

## Suggested way (this repo)

| Piece | Choice |
| --- | --- |
| Where | `GET /shop/products` and `GET /admin/products`. Not the cart or orders (small lists). |
| How | More fields in the same query schema as `page` / `limit`, so one `parse…` call in the controller reads everything. All optional: no knobs → today's behavior. |
| Bad query | Unknown sort column, `minPrice=abc`, `minPrice` > `maxPrice` → **400** "Invalid query" (same shape as today). |
| Works with pagination | Filter and search change `totalItems` too (`findAndCount` uses the same `where` for the count). |
| Response | Unchanged: `{ data, meta }`. |

## Steps

### 1. Sort ✅ (2026-11-29)

- `?sort=price|title|id` (default `id`) and `?order=asc|desc` (default `asc`).
- **Allowlist** the columns in the zod schema (`z.enum`). Never pass the client's text straight into SQL: it's unsafe and could sort by `password` on the users list.
- When two rows tie (same price), add `id` as a second sort key, so pages stay stable (same reason as in the pagination plan).
- Test: `?sort=price&order=desc`, `?sort=title`, `?sort=password` → 400, `?order=up` → 400.
- Done: `schemas/product-list.schema.ts` (`productListSchema` = `paginationSchema.extend`), `parseListQuery(schema, query)` in `utils/pagination.utils.ts`, `listOrder()` in the product model. Ties use `id ASC` (kept after discussing `id DESC`). Tested by the user in Postman on 48 seeded products.

### 2. Filter ✅ (2026-11-29)

- Both lists: `?minPrice=` and `?maxPrice=` (numbers ≥ 0). TypeORM `Between`, `MoreThanOrEqual`, `LessThanOrEqual`.
- Admin list only: `?isPublished=true|false` (the shop list is always published-only, so it ignores this).
- `"true"` / `"false"` arrive as strings. `z.coerce.boolean()` would turn `"false"` into `true`, so use `z.enum(["true","false"])` and convert.
- Test: price range, `minPrice` > `maxPrice` → 400, admin `isPublished=false` shows only drafts, `meta.totalItems` matches the filter.
- Done: `minPrice` / `maxPrice` / `isPublished` + `.refine` (min ≤ max) in `productListSchema`; `listWhere()` in the product model; the shop list spreads it and forces `isPublished: true`. Counts checked against SQL; tested by the user in Postman (3 new example requests, cloud synced).

### 3. Search ✅ (2026-11-29)

- `?q=` (1–100 characters, trimmed): match `title` **or** `description`, case-insensitive (our collation `utf8mb4_unicode_ci` already ignores case).
- TypeORM `Like("%word%")`. An "or" in `find` is an array of `where` objects, each with the other filters repeated.
- Escape `%` and `_` in the search text, or `q=%` would match everything.
- Test: a word from a title, from a description, no match → `data: []`, combined with sort + filter + page.
- Done: `q` (trimmed, ≤ 100, empty → no search) in `productListSchema`; `listWhere(query, rules)` returns two `where`s for OR, each with the filters; `escapeLike()`. Counts checked against SQL; draft titles don't leak; tested by the user in Postman (2 new examples, cloud synced). All three steps done.

## Decisions

- **Query knobs, not new routes.** One list URL, more options; a client that sends none gets the same answer as before.
- **Allowlists everywhere.** The client picks from a short list of columns and values; anything else is 400.
- **`LIKE` is enough for now.** Later: MySQL full-text search (`MATCH … AGAINST`), or a search engine for big catalogs.

## After each step

- `npx tsc --noEmit -p .`, then hand-test in Postman.
- Postman: new example requests under Shop / Admin; local file, then cloud sync (with the user's OK).
- README (Pagination section → "Lists"), CHANGELOG, LEARNING in the same commit.
- No `chapter-*` tag (Drafts say: same chapter era, no tag), unless the user wants one.

## Later

- Filter by more fields (category, once products have one).
- Full-text search, ranking by relevance.
- Cursor pagination (infinite scroll).
