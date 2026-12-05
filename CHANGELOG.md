# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added
- "My account" (contract: `docs/MY-ACCOUNT-CONTRACT.md`): `PATCH /auth/me` (edit name/email; a new email needs `currentPassword`), `POST /auth/change-password` (revokes all refresh tokens, returns a new token pair so the caller stays logged in), `DELETE /auth/me` (needs `currentPassword`; orders kept with `userId` NULL; the last admin gets **409** `LAST_ADMIN_DELETE`), `GET /orders/:id` (someone else's order = **404** `ORDER_NOT_FOUND`)
- New error `code`s: `WRONG_PASSWORD` (**400**, never 401: a 401 means "token expired" to the client), `CURRENT_PASSWORD_REQUIRED`, `SAME_PASSWORD`, `EMAIL_IN_USE`, `ORDER_NOT_FOUND`, `INVALID_ID`
- Rate-limit **429** bodies now carry `code: "TOO_MANY_ATTEMPTS"`; the account routes (`PATCH`/`DELETE /auth/me`, `change-password`) have their own limiter (per user, counts only wrong passwords)
- `PATCH /admin/users/:id/role` (admin): change a role. Safety rules, each its own **409** `code`: `CANNOT_DELETE_SELF`, `CANNOT_CHANGE_OWN_ROLE`, `LAST_ADMIN_DELETE`, `LAST_ADMIN_DEMOTE` (delete also checks these). Contract: `docs/ADMIN-USERS-CONTRACT.md`
- `GET /admin/orders?page=&limit=&status=` (admin): every user's orders, newest first, with their items and the buyer (`user: { id, firstName, lastName, email }`). Paged like the product lists (`{ data, meta }`); `status` = `pending` | `paid` (optional). Bad query → **400**
- `GET /admin/stats` (admin): `{ orders, paidOrders, revenue }` for the dashboard (revenue = sum of paid totals)
- Optional `FRONTEND_URL`: when set, Stripe returns the browser to the web app's `/checkout/success` / `/checkout/cancel` pages instead of the API (the page then calls `GET /checkout/success?session_id=...`). Unset → same as before
- Deployed on Railway (trial): https://backend-concepts-production.up.railway.app — app + MySQL + uploads volume, Stripe test mode. No code changes needed; see README → Production
- GitHub Actions CI (`.github/workflows/ci.yml`): on push to `main` and on pull requests, install with `--immutable`, type-check, build, and audit production packages (high/critical)

### Changed
- `GET /orders` is now paged: `?page=&limit=` → `{ data, meta }` (`data` is still the array of orders; before there was no `meta`). Bad query → **400**
- `GET /admin/users` is now paged and searchable: `?page=&limit=&search=&role=&sort=&order=` → `{ data, meta }` (was a plain `{ data }` of every user). Bad query → **400**
- `PUT /admin/users/:id`: `password` is now optional (left out = unchanged). When sent, all the user's refresh tokens are revoked (logged out everywhere; an access token works until it expires)
- Admin user 404/409 responses now carry a `code` (`USER_NOT_FOUND`, `EMAIL_IN_USE`)
- Deleting a user keeps their orders: `orders.userId` becomes `NULL` (`ON DELETE SET NULL`, was `CASCADE`), so sales history and `GET /admin/stats` revenue stay. `GET /admin/orders` shows those orders with `userId: null`, `user: null`. Needs manual SQL (`docs/PAYMENTS-PLAN.md` step 7, `db/schema.sql`)
- Node pinned to 22: `engines.node` `22.x` in `package.json` (hosts read it) and `.nvmrc`. `@types/node` now `^22` (was `^26`), so TypeScript only allows what Node 22 has

### Fixed
- `POST /checkout` no longer sells products that were hidden (`isPublished: false`) after they went into the cart: **409** "Some items are no longer available. Remove them from your cart to continue.", with no order and no Stripe page. `GET /cart` still shows those lines (`product.isPublished: false`); removing them works as before, adding more is refused (404, as for new adds)
- Cart quantity no longer loses updates when several `POST /cart/items` / `DELETE /cart/items` arrive at once (e.g. two tabs). Add is one SQL statement (`INSERT … ON DUPLICATE KEY UPDATE quantity = quantity + 1`); remove locks the row (`SELECT … FOR UPDATE`) in a transaction, then subtracts one or deletes the row. No API change

### Security
- Audit skips the `tar` package in `.yarnrc.yml` (`npmAuditExcludePackages`; was advisory 1251052 only, then 18 more `tar` 7.x advisories came out): only `node-gyp` uses `tar`, at install time; the fixes need `tar` 8, which `node-gyp` 13 doesn't accept yet. Remove when it does
- Rate limits per IP (`express-rate-limit`): 10 failed logins per 15 minutes on `/auth/login` + `/auth/token` (one shared count), 10 sign-ups per hour on `/auth/signup`. Over the limit → **429** with `Retry-After`
- Updated `proxy-addr` 2.0.8 (critical: IP spoofing with some `trust proxy` settings), `body-parser` 2.4.0 (high: DoS with a crafted compressed body) and `qs` 6.17.1 (moderate: DoS). Only a dev-only `minimatch` warning under `nodemon` remains

### Added
- `TRUST_PROXY` in `.env` (default `0`): how many proxies to believe for `X-Forwarded-For` / `X-Forwarded-Proto`, so logs show the visitor's IP behind a host
- `GET /health`: `200 { status: "ok" }` when the database answers, `503 { status: "error" }` when it doesn't. Not in the request log
- Clean shutdown on `SIGTERM` / `SIGINT`: open requests finish, sockets disconnect, MySQL closes, then exit (forced after 10 s)
- Request logs with `morgan` to stdout: `dev` format in development, `combined` (Apache style) otherwise. No headers or bodies, so no tokens or passwords
- Gzip compression (`compression`) for answers over 1 KB when the client accepts it; images and PDFs are skipped
- Security headers on every response with `helmet` (replaces `app.disable("x-powered-by")`). `/images/*` allows other sites to show the images (`Cross-Origin-Resource-Policy: cross-origin`); `/docs` has a looser Content-Security-Policy for Scalar's script
- `yarn start:prod`: runs the compiled app (`node dist/app.js`) with `NODE_ENV=production`; `yarn build` now clears `dist/` first
- `PORT` in `.env` (default 3040), so a host can pick the port
- Refresh tokens: login (and `/auth/token`) also return a refresh token (random, 7 days, `REFRESH_TOKEN_EXPIRES_IN`), stored as a SHA-256 hash in the new `refresh_tokens` table (SQL in `db/schema.sql`)
- `POST /auth/refresh`: a refresh token → a new access + refresh token; the old one is revoked (rotation). A used token sent again after a 10 s grace period revokes all of the user's refresh tokens (theft detection). Unknown, expired or used → **401**
- `POST /auth/logout` (revoke this refresh token, always **204**) and `POST /auth/logout-all` (logged in; revoke all of the caller's refresh tokens, **204**)
- API docs: `GET /docs` (Scalar page with Test Request) and `GET /openapi.json` (OpenAPI 3.1). Built in `openapi/` from the same zod schemas the routes use (`zod-openapi`, `@scalar/express-api-reference`)
- `POST /auth/token`: the same login as an OAuth2 "password" form (`grant_type`, `username`, `password` → `{ access_token, token_type, expires_in }`; wrong credentials → 400 `invalid_grant`). Powers the **Authorize** button on `/docs`, which then sends the token on every locked endpoint and keeps it after a reload
- Search on the product lists: `?q=` (up to 100 characters) matches `title` or `description`, any case, together with filters, sorting and paging. `%` / `_` are searched as plain text. The shop list never returns drafts, even by exact title
- Filtering on the product lists: `?minPrice` / `?maxPrice` (both lists, both ends included) and `?isPublished=true|false` (admin list only). `meta` counts only the matches. Bad values or `minPrice` > `maxPrice` → **400**
- Sorting on `GET /shop/products` and `GET /admin/products`: `?sort=id|price|title` (default `id`) and `?order=asc|desc` (default `asc`). Ties are ordered by `id`, so pages stay stable. Any other value → **400** "Invalid query"
- `yarn seed` (`db/seed-products.ts`): fills an empty `products` table with 48 demo products from 24 categories (DummyJSON), with downloaded photos and some drafts
- `db/schema.sql`: every table (users, products, carts, cart_items, orders, order_items) in one file, in foreign-key order. On an empty database it rebuilds the whole structure in one command (see README → Database)
- Real-time with Socket.IO on the same port (3040), same `CORS_ORIGIN` list: `products:changed` `{ action, productId }` to everyone after a successful product add / replace / delete / image upload; `order:paid` `{ orderId, total }` only to the paying user's room `user:<id>` when the success route really marks the order paid
- Optional socket login: token in the handshake `auth.token` (browser) or `Authorization: Bearer` header; no token → guest, bad token → `connect_error` "Invalid or expired token"
- CORS (`cors` package): browser pages on the addresses in `CORS_ORIGIN` (comma-separated, in `.env`) may call the API; any other address gets no permission
- Payments with Stripe Checkout (test mode): `POST /checkout` (login) turns the cart into a `pending` order and returns Stripe's payment page `url`; `GET /checkout/success` asks Stripe whether the session is paid, then marks the order `paid` and empties the cart; `GET /checkout/cancel`. Prices always come from the database
- `orders` and `order_items` tables (manual SQL in the README); each order item copies the product's title and price
- `GET /orders` (login): your own orders, newest first, with their items
- `STRIPE_SECRET_KEY` (must be `sk_test_...`) and `APP_URL` in `.env`; the server refuses to start without them
- Pagination on `GET /shop/products` and `GET /admin/products`: `?page` (≥ 1, default 1) and `?limit` (1–50, default 10). Response adds `meta` (`totalItems`, `currentPage`, `lastPage`, `hasNextPage`, `hasPreviousPage`, `nextPage`, `previousPage`). Bad query → **400** "Invalid query"
- `POST /admin/products/:id/image`: upload a product image (multer, form-data field `image`; JPEG/PNG/WebP, max 2 MB). Saved in `uploads/products/` with a random name; `imageUrl` becomes `/images/<file>`. **400** no file / wrong type, **413** too big, **404** unknown product
- `GET /images/<file>` serves uploaded images (`express.static`)
- `GET /cart/quote`: the logged-in user's cart as a PDF download (PDFKit, streamed, not saved). **400** "Cart is empty"
- `users` table (TypeORM `User`, unique `email`) with admin CRUD: `POST /admin/add-user`, `PUT /admin/update-user/:id`, `DELETE /admin/delete-user/:id`, `GET /admin/users`, `GET /admin/users/:id`
- `POST /auth/signup` (`201`; `409` when the email exists) and `POST /auth/login` (`401` "Invalid email or password")
- Passwords hashed with bcrypt (`utils/password.utils.ts`); user responses never include `password`
- Request body validation with [zod](https://zod.dev): schemas in `schemas/` (product, user, cart) and `validateBody` middleware. A bad body returns **400** `{ message: "Invalid body", errors: { field: [...] } }` listing every problem; a good body reaches the controller trimmed and with unknown fields dropped
- Signup and admin add/update user: `email` must be a valid email, `password` 8–72 characters, names 1–100 characters
- Cart API under `/cart` with service layer (published-product check; add/remove one unit)
- `PUT /admin/products/:id` to replace an existing product (id in the URL)
- `DELETE /admin/delete-product/:id` to delete a product (id in the URL)
- JWT access tokens (`utils/token.utils.ts`, HS256): `JWT_SECRET` and `JWT_EXPIRES_IN` (seconds) from `.env`; the server refuses to start if either is missing or invalid
- `.env.example` listing the required environment variables
- `GET /auth/me` returns the caller's own user from the token (`401` for a missing, malformed, invalid, or expired token; `404` if the user no longer exists)
- `requireAuth` middleware (`middlewares/auth.middleware.ts`): reads `Authorization: Bearer <token>`, verifies it, and sets `req.user`
- `users.role` (`customer` | `admin`, default `customer`); first admin created by SQL
- `requireAdmin` middleware: **403** `"Admins only"` when the token is valid but the role is not `admin`
- `POST /admin/add-user` optional `role` (checked against `USER_ROLES`; omitted → `customer`)
- `carts.userId` (`UNIQUE`, FK → `users.id` `ON DELETE CASCADE`); one cart per logged-in user. SQL in `docs/AUTH-PLAN.md`

### Fixed
- The compiled app (`dist/`) found no TypeORM entities: the `models/*.model.ts` pattern doesn't match the built `.js` files. Entities are now listed by class name
- Missing `DB_HOST` / `DB_USER` / `DB_NAME` stop the server at startup with a clear message, instead of failing at the first query
- `.env.example` listed `STRIPE_SECRET_KEY` and `APP_URL` twice
- `GET /admin/products/:id`, `GET /admin/users/:id` and `GET /shop/products/:id` returned **404** for a non-number id like `abc`; every `:id` route now returns **400** for that (and **404** only for a valid id with no row)
- Two signups (or admin add-user) with the same email at the same moment returned **500** for the second one; MySQL's duplicate-email error now returns **409** "Email already exists". Same for update-user changing to an email someone just took (409 "Email already in use")
- `POST /cart/items` with a non-number `productId` (e.g. `"abc"`) returned **404**; it now returns **400**
- Add/update product with a missing or wrong-typed field returned **500** or saved bad data; it now returns **400**
- A non-string `password` (e.g. `123`) on signup crashed bcrypt (**500**); it now returns **400**
- `DELETE /cart/items` returns `400` when `productId` is not a positive integer (controller compared `null` to the service’s `undefined`)
- TypeORM start under `tsx`: `@Column({ type })` so column types are not guessed (`Product#title` crash)
- `GET /admin/products` and get-by-id return `isPublished` as `true`/`false` (MySQL stores `TINYINT` 0/1)
- `POST /cart/items` awaits the product lookup (add-to-cart was treating the Promise as a missing product)
- Deleting a product returns `404` when no MySQL row matches
- Bad JSON body returns **400** and a too-large body **413** (was always **500**); real server errors still return a generic **500**
- SQL query logs (which include emails and password hashes) only print when `NODE_ENV=development`; otherwise only errors are logged
- Every visitor shared one cart (`find({ take: 1 })`): carts are looked up by `userId` with `Cart.getOrCreate(userId)`; concurrent first requests for the same user create one row (duplicate-key → re-read)

### Changed
- `productListSchema` is now built from `productListFields` (the fields without the min ≤ max check), so the docs can reuse the fields; requests are checked exactly as before. `JWT_EXPIRES_IN` is exported from `utils/token.utils.ts`
- `parsePagination` → `parseListQuery(schema, query)` (one helper for any list's URL options); product lists read `productListSchema` (`schemas/product-list.schema.ts`, built on `paginationSchema`). Unused `PaginationQuery` type removed
- Database renamed from `nodejs-shop` to `backend_concepts` (`DB_NAME` in `.env` and `.env.example`), built fresh from `db/schema.sql`. Old data was not copied
- README: the scattered setup SQL (orders tables, `imageUrl` change) is replaced by one "Database" section that points to `db/schema.sql`
- Admin paths are REST style: `POST /admin/products` (was `/admin/add-product`), `DELETE /admin/products/:id` (was `/admin/delete-product/:id`), `POST /admin/users` (was `/admin/add-user`), `PUT /admin/users/:id` (was `/admin/update-user/:id`), `DELETE /admin/users/:id` (was `/admin/delete-user/:id`). The old paths return **404**
- `GET /shop/products` and `GET /admin/products` return at most `limit` products (10 by default) instead of all of them, ordered by `id`. Ask for more pages with `?page=`
- `imageUrl` is no longer part of the add/update product body (a sent one is dropped); it's `null` until an image is uploaded. Manual SQL: `ALTER TABLE products MODIFY imageUrl VARCHAR(255) NULL;`
- Uploading a new image deletes the old file, and deleting a product deletes its image file (only files we own under `/images/`, never external URLs)
- Types for request bodies (`ProductInput`, `UserInput`, `AddUserBody`, `LoginBody`, cart bodies) come from the zod schemas (`z.infer`), so the type and the runtime check can't drift apart
- `productId` in cart bodies must be a JSON number; numeric strings like `"6"` now return **400**
- A `role` sent to signup or update-user is dropped silently instead of being ignored by the controller
- `/cart` requires a logged-in user (`requireAuth`). Missing, malformed, invalid, or expired token → **401**. Sign up or log in first. The cart is that user's row (`carts.userId`)
- `yarn start` sets `NODE_ENV=development`
- The server refuses to start if `JWT_SECRET` is shorter than 32 characters
- `X-Powered-By: Express` header is no longer sent
- `/admin` is locked: `app.use("/admin", requireAuth, requireAdmin, adminRoutes)` — **401** missing/bad token, **403** not admin
- JWT payload includes `role` (`{ userId, email, role }`); `verifyToken` returns `null` if `role` is missing or not in `USER_ROLES`
- `POST /auth/login` returns `{ data: { accessToken } }` (JWT with `userId`, `email`, and `role`, 15 minutes by default) instead of the user
- Delete takes the id in the URL, no JSON body: `DELETE /admin/delete-product/:id` (was `POST /admin/delete-product`) and `DELETE /admin/delete-user/:id` (was `DELETE /admin/delete-user`)
- `parseId` moved from `Product` to `utils/number.utils.ts` (shared by products, cart, and users)
- `GET /cart` loads the user's cart with nested `items.product` in one TypeORM find (same JSON array response)
- Cart is a header (`carts`) plus items (`cart_items` with `cartId`). `GET /cart` loads each item’s `product`. Same `/cart` routes.
- `GET /cart` (and add/remove/clear responses) include the cart line `id`
- Cart persistence is TypeORM on `cart_items` (find then increment or insert; remove/clear/get use the same repository). Leftover mysql2 `db.execute` removed.
- Product persistence is MySQL only (`data/products.json` and `product.utils.ts` removed).
- Replaced `POST /admin/update-product` with `PUT /admin/products/:id` (full body; id in the URL)
- `POST /cart/items` adds one unit (`productId` only); stored line quantity is not a request field. `DELETE /cart/items` decrements by one
- Split product handling into `types/`, `models/`, `utils/`, and thin controllers; routes renamed to `*.route.ts`
- Product ids are positive integers (`Product.parseId`); new rows use MySQL `insertId`
- Renamed admin update API from `edit-product` / `editProduct` to `update-product` / `updateProduct`

### Removed
- `findMissingFields` (`utils/validation.utils.ts`) and the hand-written `isUserRole` check in add-user, replaced by the schemas
- Guest cart (shipped in `chapter-auth-cart`): the `guestCart` cookie, `carts.guestToken`, `optionalAuth`, `resolveCartOwner`, and attaching a guest cart after login
- `cookie-parser` (nothing reads cookies anymore)
- Stale `package-lock.json` (the project uses Yarn; `yarn.lock` is the only lockfile)
- Leftover `data/cart.json` (cart is MySQL `carts` + `cart_items`)

## [0.1.0] - 2026-08-24

### Added

- Express 5 + TypeScript app listening on port 3040
- Admin routes to add a product, list all products, and get a product by id
- Shop routes to list and get **published** products only
- JSON file persistence for products (`data/products.json`)
