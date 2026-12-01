# backend-concepts

Express and TypeScript backend learning project. Products, users, and the cart live in MySQL (admin = full catalog, shop = published only). Each logged-in user has their own cart (`carts`) plus items (`cart_items`). Users sign up and log in for a JWT; `/cart` needs that token, and `/admin` needs an admin token. Admins can upload a product image (saved on local disk, served at `/images/...`), and a logged-in user can download their cart as a PDF quote, pay for it with Stripe (test mode), and see their orders.

- **Frontend:** [backend-concepts-web](https://github.com/engmagdy87/backend-concepts-web) — the React shop that uses this API
- [Changelog](CHANGELOG.md) — shipped API and product changes
- [Learning log](docs/LEARNING.md) — backend concepts practiced here
- [Backend reference](docs/BACKEND-REFERENCE.md) — durable mentor notes (naming, layers, drafts) for later projects
- [Auth plan](docs/AUTH-PLAN.md) — signup/login, JWT, roles (done); cart for logged-in users only (done)
- [Files plan](docs/FILES-PLAN.md) — product image upload and cart quote PDF (done)
- [Pagination plan](docs/PAGINATION-PLAN.md) — `?page&limit` on product lists (done)
- [Payments plan](docs/PAYMENTS-PLAN.md) — Stripe Checkout, orders (done)
- [Postman collection](postman/backend-concepts.postman_collection.json) — import into Postman (`baseUrl` = `http://localhost:3040`). When the API changes, update this file and sync it to Postman cloud (Cursor: Postman MCP; Claude Code: Postman REST API).
- **API docs page:** with the server running, open [http://localhost:3040/docs](http://localhost:3040/docs). The OpenAPI document behind it is at [http://localhost:3040/openapi.json](http://localhost:3040/openapi.json) (see [API docs](#api-docs-openapi--scalar))
- [Postman notes](docs/POSTMAN.md) — body types, environments, Share value vs Invite, Scripts → After response
- [Workflow](docs/WORKFLOW.md) — commits, chapter tags and Releases, docs, handoff (the frontend repo follows it too)
- [Mentor briefing](docs/MENTOR-BRIEFING.md) — snapshot after the auth chapters

## Setup

Requires **Node 22** (`.nvmrc`; `nvm use` picks it) and [Yarn 4](https://yarnpkg.com/) (this repo uses Yarn 4.12, pinned in `packageManager`; `corepack enable` makes `yarn` use that version). `engines` in `package.json` tells hosts to run Node 22.x.

```bash
yarn install
cp .env.example .env   # fill in DB_*, JWT_SECRET, STRIPE_SECRET_KEY, APP_URL, CORS_ORIGIN
yarn start
```

The server listens on [http://localhost:3040](http://localhost:3040) (or `PORT` from `.env`). It refuses to start if `DB_HOST` / `DB_USER` / `DB_NAME` are missing, `JWT_SECRET` is missing or shorter than 32 characters, or `JWT_EXPIRES_IN` / `REFRESH_TOKEN_EXPIRES_IN` is missing or invalid.

| Script | What it does |
| --- | --- |
| `yarn start` | Run `app.ts` with `tsx` and reload on `.ts` / `.json` changes. Sets `NODE_ENV=development`, which turns on SQL query logs (without it, only errors are logged) |
| `yarn build` | Delete `dist/` and compile TypeScript into it again |
| `yarn start:prod` | Run the compiled app (`node dist/app.js`) with `NODE_ENV=production` (no SQL query logs). Run `yarn build` first. Try it locally once before deploying |

### Production (Railway)

Live at **https://backend-concepts-production.up.railway.app** (Railway trial, 2026-12-01). Docs: [/docs](https://backend-concepts-production.up.railway.app/docs), health: [/health](https://backend-concepts-production.up.railway.app/health). Stripe stays in **test mode** (card 4242 4242 4242 4242).

- One Railway project: the app (built from this repo; Railway redeploys on pushes to `main` by default) + a `MySQL` service + a volume at `/app/uploads` (product images survive redeploys).
- Settings: Build `yarn build`, Start `yarn start:prod`, Healthcheck path `/health`. Variables are set in Railway (`.env` is never uploaded); DB values are references like `${{MySQL.MYSQLHOST}}`, `TRUST_PROXY=1`, `APP_URL` = the Railway URL. Railway sets `PORT`.
- Tables: `railway connect MySQL`, then `source db/schema.sql` at the `mysql>` prompt. First admin by SQL, as locally.
- Logs: Railway → service → Deployments → View logs (morgan lines). Socket.IO requests skip Express, so they only show in `railway logs --http`.
- Socket.IO: connect Postman to the same `https://…` URL; a production token is needed (local tokens are signed with another `JWT_SECRET`).
- Step-by-step guide: [`docs/RAILWAY-GUIDE.md`](docs/RAILWAY-GUIDE.md). Decisions and problems met: [`docs/DEPLOY-PLAN.md`](docs/DEPLOY-PLAN.md) → step 7.

### CI

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on every push to `main` and every pull request: Node from `.nvmrc`, Yarn 4 via corepack, `yarn install --immutable`, `tsc`, `yarn build`, and `yarn npm audit` (packages the server runs, high/critical only). Results are on the repo's **Actions** tab and as ✅ / ❌ next to each commit.

### Database

The app never creates tables (`synchronize: false`). `db/schema.sql` builds all of them on an empty database:

```bash
mysql -u root -p -e "CREATE DATABASE backend_concepts CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
mysql -u root -p backend_concepts < db/schema.sql
```

Use the same name as `DB_NAME` in `.env`. When you change a table, change `db/schema.sql` too, so it always matches `models/`.

The first admin is created by hand (sign up, then):

```sql
UPDATE users SET role = 'admin' WHERE email = 'you@example.com';
```

Demo products: `yarn seed` fills an **empty** `products` table with 48 products from 24 categories (from [DummyJSON](https://dummyjson.com)), downloads their photos into `uploads/products/`, and makes about 1 in 6 a draft. It does nothing if the table already has rows.

Uploaded images are saved in `uploads/products/` (created automatically, git-ignored).

Payments need a free Stripe account in **test mode**: put its secret key (`sk_test_...`, Dashboard → Developers → API keys) in `STRIPE_SECRET_KEY`. The server refuses to start without one, or with a live key. `APP_URL` is where this API runs (`http://localhost:3040`).

After paying, Stripe sends the browser back:
- **No `FRONTEND_URL`** (Postman only): to this API's `GET /checkout/success?session_id=...`, which confirms the payment and answers JSON.
- **`FRONTEND_URL` set** (a web app exists, e.g. `http://localhost:5173`): to the web app's `/checkout/success?session_id=...` page (or `/checkout/cancel`). That page calls the API's `GET /checkout/success?session_id=...` itself (public, no token needed) and shows the result. The web app's address must also be in `CORS_ORIGIN`.

## API

JSON request bodies are accepted. Unknown routes return `404` with `{ "message": "API not found" }`.

Paths are REST style: the URL names the thing (`/admin/products`, `/admin/users/:id`) and the HTTP method names the action (`GET` read, `POST` create, `PUT` replace, `DELETE` remove). On every `:id` route, an id that isn't a positive whole number (`abc`) → **400**; a valid id with no row → **404**.

### API docs (OpenAPI + Scalar)

| Path | What |
| --- | --- |
| `GET /docs` | A web page with every endpoint: options, bodies, responses, code samples, and a **Test Request** button ([Scalar](https://scalar.com)) |
| `GET /openapi.json` | The same API as an OpenAPI 3.1 document (JSON). Postman and code generators can import it |

The document is built in `openapi/document.ts` from the **same zod schemas** the routes use, so body rules and list options in the docs always match the code. Response shapes are written in `openapi/schemas.ts`. When you add or change an endpoint, update `openapi/document.ts` too.

Logging in on `/docs`: under **Authentication** (auth type **login**), type your email and password and click **Authorize**. Every locked endpoint then sends the token, and it's kept when the page reloads. The token still lasts 15 minutes. Behind the button is `POST /auth/token` (below).

### CORS

Browsers only let a web page read answers from this API if the page's address is allowed. List the frontend addresses in `CORS_ORIGIN` (comma-separated), e.g. `CORS_ORIGIN=http://localhost:3000`. Missing → no browser page on another address can read the answers. Restart the server after changing it. Postman and curl aren't browsers, so CORS never applies to them.

### Security headers (Helmet)

Every response gets [Helmet](https://helmetjs.github.io/)'s headers, e.g. `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Strict-Transport-Security` (browsers use it only over HTTPS), and a strict `Content-Security-Policy`. `X-Powered-By` is removed. Two exceptions: `/images/*` sends `Cross-Origin-Resource-Policy: cross-origin` (so a frontend on another address can show them), and `/docs` allows the Scalar script from jsDelivr plus its inline start script.

### Compression

Answers over 1 KB are gzipped (`compression`) when the client sends `Accept-Encoding: gzip` (browsers, Postman and most HTTP clients do). `/openapi.json` goes from about 35 KB to 5 KB, a 50-product list from 13 KB to 4.5 KB. Images and PDFs are sent as they are (already compressed).

### Request logs

One line per request in the terminal (`morgan`, to stdout, no log file). `yarn start` (development) prints the short `dev` format: `GET /shop/products 200 17.5 ms - 826`. Anything else (`yarn start:prod`) prints the standard `combined` format with IP, time, user agent: `::1 - - [29/Nov/2026:01:43:11 +0000] "GET /shop/products HTTP/1.1" 200 826 "-" "curl/8.7.1"`. Headers and bodies are never logged, so tokens and passwords stay out of the logs. Socket.IO connections aren't HTTP requests here; they keep their own `socket connected` lines.

### Health check and shutdown

`GET /health` (public) → `200 { "status": "ok" }` when the app runs and MySQL answers (`SELECT 1`), `503 { "status": "error" }` when it doesn't (the reason goes to the server log only). Hosts and uptime monitors call it every few seconds, so it's left out of the request log.

On `SIGTERM` (a host stopping the app, e.g. on redeploy) or `SIGINT` (Ctrl+C), the server stops taking new requests, lets open ones finish, disconnects sockets, closes MySQL and exits. If that takes over 10 s, it exits anyway.

### Rate limits

Per IP address (`express-rate-limit`, counts kept in memory, so a server restart resets them):

| Route | Limit | Over the limit |
| --- | --- | --- |
| `POST /auth/login` + `POST /auth/token` (one shared count) | 10 **failed** tries per 15 min (successful logins don't count) | **429** `{ "message": "Too many failed logins, try again later" }` |
| `POST /auth/signup` | 10 per hour | **429** `{ "message": "Too many sign-ups, try again later" }` |

Answers carry `RateLimit` / `RateLimit-Policy` headers (tries left, seconds until reset) and `Retry-After` once blocked. Once blocked, even the right password gets 429 until the window ends. `/auth/refresh` has no limit: a refresh token is 32 random bytes and can't be guessed. Behind a host, set `TRUST_PROXY` or every visitor shares the proxy's IP (and one limit).

### HTTPS and proxies

The app itself speaks plain HTTP. Online, the host (or Cloudflare) handles HTTPS with a real certificate and passes requests on through its proxy. Set `TRUST_PROXY` to the number of proxies in front (`0` on your laptop, `1` behind a host, `2` with Cloudflare in front of a host), so `req.ip` and the request log show the visitor's IP from `X-Forwarded-For`, and `req.secure` is true for HTTPS visits. With `0`, that header is ignored, so nobody can fake their IP.

### Lists (pagination, sorting, filtering, search)

`GET /shop/products` and `GET /admin/products` return one page:

```
GET /shop/products?page=2&limit=3
```

| Query | Rules |
| --- | --- |
| `page` | Whole number ≥ 1. Default `1` |
| `limit` | Whole number 1–50. Default `10` |

```json
{
  "data": [ { "id": 10, "...": "..." } ],
  "meta": {
    "totalItems": 15,
    "currentPage": 2,
    "lastPage": 5,
    "hasNextPage": true,
    "hasPreviousPage": true,
    "nextPage": 3,
    "previousPage": 1
  }
}
```

`nextPage` / `previousPage` are `null` when there is none. A page after the last one returns **200** with `data: []`. A bad `page` or `limit` (e.g. `abc`, `0`, `1.5`, `limit=500`) returns **400** `{ message: "Invalid query", errors: { field: [...] } }`.

Sorting (both optional):

```
GET /shop/products?sort=price&order=desc
```

| Query | Rules |
| --- | --- |
| `sort` | `id`, `price` or `title`. Default `id` |
| `order` | `asc` or `desc`. Default `asc` |

The list is sorted first, then the page is cut from it, so keep the same `sort` on every page. Products with the same price or title come out in `id` order, so pages stay stable. Any other value (e.g. `sort=password`) returns **400**.

Filtering (all optional, combine freely with sorting and paging):

```
GET /shop/products?minPrice=10&maxPrice=50&sort=price
```

| Query | Rules |
| --- | --- |
| `minPrice` | Number ≥ 0. Price is this or more |
| `maxPrice` | Number ≥ 0. Price is this or less. Must not be below `minPrice` |
| `isPublished` | `true` or `false`. **Admin list only** (`false` = drafts); the shop always shows published products |

Filters change the count: `meta.totalItems` and `lastPage` count only the matching products. A bad value (`minPrice=abc`, `-1`, `minPrice` above `maxPrice`, `isPublished=yes`) returns **400**.

Search (optional):

```
GET /shop/products?q=phone
```

`q` (up to 100 characters) finds products whose `title` **or** `description` contains the text, ignoring upper/lower case. `%` and `_` are plain characters, not wildcards. An empty `q` means no search; longer than 100 → **400**. Search works together with the filters, sorting and paging, and `meta.totalItems` counts only the matches.

In one query: filter + search (`WHERE`) → sort (`ORDER BY`) → page (`LIMIT` / `OFFSET`).

### Validation

Every request body is checked against a [zod](https://zod.dev) schema (`schemas/`) before the controller runs (`validateBody` in `middlewares/validate.middleware.ts`). Auth runs first, so a request without a valid token gets `401` before its body is looked at.

- Bad body → **400** with every problem at once:
  ```json
  { "message": "Invalid body", "errors": { "price": ["Invalid input: expected number, received string"] } }
  ```
- Good body → passed on cleaned: strings trimmed where the schema says so, unknown fields dropped (so a client can't send `id` or `role` where they don't belong).
- Numbers must be JSON numbers (`19.99`, `6`), not strings (`"19.99"`).
- Rules that need the database stay in the services: unknown or unpublished product → **404**, email already taken → **409**, wrong login → **401**.

| Body | Rules |
| --- | --- |
| Product (add, update) | `title` 1–255 chars (trimmed), `price` number ≥ 0, `description` non-empty (trimmed), `isPublished` boolean. No `imageUrl`: it's set by the image upload (a sent one is dropped) |
| User (signup, admin add/update) | `email` valid, ≤ 255 chars; `password` 8–72 chars; `firstName` / `lastName` 1–100 chars (trimmed) |
| Admin add-user | Same as user, plus optional `role`: `customer` (default) or `admin` |
| Login | `email` and `password` present (no password rules, so older accounts can still log in) |
| Cart add / remove | `productId` a positive whole number |

### Auth

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/auth/signup` | Create a `customer` account (`201`; `409` if the email exists) |
| `POST` | `/auth/login` | Returns `{ data: { accessToken, refreshToken } }` (`401` "Invalid email or password") |
| `POST` | `/auth/token` | The same login as an OAuth2 "password" form, for docs tools (see below) |
| `POST` | `/auth/refresh` | `{ refreshToken }` → a new pair; the old refresh token stops working (`401` if unknown, expired or used) |
| `POST` | `/auth/logout` | `{ refreshToken }` → revokes it (`204`, always) |
| `POST` | `/auth/logout-all` | Revokes every refresh token of the caller (needs `Authorization: Bearer <token>`, `204`) |
| `GET` | `/auth/me` | The caller's own user (needs `Authorization: Bearer <token>`) |

Signup body (`role` is dropped if sent — signup is always `customer`):

```json
{
  "email": "you@example.com",
  "password": "secret123",
  "firstName": "Mohamed",
  "lastName": "Magdy"
}
```

Login body:

```json
{
  "email": "you@example.com",
  "password": "secret123"
}
```

The access token is a JWT (`{ userId, email, role }`, HS256, `JWT_EXPIRES_IN` seconds — 15 minutes by default). Send it as `Authorization: Bearer <token>`. `401` = missing, malformed, invalid, or expired token. User responses never include `password`.

**Refresh tokens and logout.** Login also returns a `refreshToken`: 32 random bytes as text, valid for `REFRESH_TOKEN_EXPIRES_IN` seconds (7 days). Only its SHA-256 hash is stored, in `refresh_tokens` (one row per login, i.e. per device).

- Access token expired (401)? `POST /auth/refresh { "refreshToken": "..." }` returns a new access token **and** a new refresh token. The one you sent is revoked (rotation), so always keep the newest.
- Refresh token expired or revoked → 401 "Invalid or expired refresh token" → log in again.
- An already used refresh token sent again **after 10 seconds** looks like a stolen copy: every refresh token of that user is revoked. Within 10 s (two tabs, a retry) it's only refused.
- `POST /auth/logout` revokes one refresh token (this device); `POST /auth/logout-all` revokes all of the caller's. Both answer 204. Access tokens already handed out keep working until they expire (at most 15 minutes), which is why they're short. Clients delete both tokens on logout.

`POST /auth/token` is the same login in the standard OAuth2 "password" format, which API docs pages use for their **Authorize** button. It takes a form (`application/x-www-form-urlencoded`), not JSON, and answers with `access_token` at the top level:

```
grant_type=password&username=you@example.com&password=secret123
→ 200 { "access_token": "eyJ...", "token_type": "bearer", "expires_in": 900 }
```

Wrong email or password → **400** `{ "error": "invalid_grant", "error_description": "Invalid email or password" }` (the OAuth2 way). Missing fields or another `grant_type` → **400** "Invalid body". Apps keep using `/auth/login`.

### Admin

Everything under `/admin` needs an **admin** token: `401` without a valid token, `403` `"Admins only"` for a customer.

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/admin/products` | Create a product |
| `PUT` | `/admin/products/:id` | Replace an existing product (id in the URL; full body) |
| `POST` | `/admin/products/:id/image` | Upload or replace the product's image (multipart form-data, field `image`) |
| `DELETE` | `/admin/products/:id` | Delete a product (id in the URL, no body; also deletes its image file) |
| `GET` | `/admin/products` | List all products, one page at a time (see [Pagination](#pagination)) |
| `GET` | `/admin/products/:id` | Get a product by id |
| `POST` | `/admin/users` | Create a user (optional `role`) |
| `PUT` | `/admin/users/:id` | Replace a user (full body; does not change `role`) |
| `DELETE` | `/admin/users/:id` | Delete a user (id in the URL, no body) |
| `GET` | `/admin/users` | List users |
| `GET` | `/admin/users/:id` | Get a user by id |

Product create body:

```json
{
  "title": "A book",
  "price": 19.99,
  "description": "A useful book",
  "isPublished": true
}
```

MySQL assigns the `id` (`AUTO_INCREMENT` / `insertId`). Product update takes the same fields as create; the `id` is in the URL. A new product has `"imageUrl": null` until an image is uploaded; update never changes it.

Product image upload: `POST /admin/products/:id/image`, body **form-data** with one field `image` (a file). Only JPEG, PNG, or WebP, max 2 MB. The server picks a random file name, saves it in `uploads/products/` (git-ignored), and sets `imageUrl` to `/images/<file>`. **200** with the product; **400** no file or wrong type; **413** too big; **404** product not found (the uploaded file is removed). A new upload deletes the old file. Images are public: `GET /images/<file>`.

User create body (`role` is optional: `customer` by default, or `admin`; anything else → `400`):

```json
{
  "email": "user@example.com",
  "password": "secret123",
  "firstName": "Mohamed",
  "lastName": "Magdy",
  "role": "customer"
}
```

User update takes `email`, `password`, `firstName`, and `lastName` (all required); the `id` is in the URL. A `role` in the body is dropped (update never changes the role).

### Shop

Shop routes return only products with `isPublished: true`.

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/shop/products` | List published products, one page at a time (see [Pagination](#pagination)) |
| `GET` | `/shop/products/:id` | Get a published product by id |

### Cart

Every `/cart` route needs a logged-in user: `Authorization: Bearer <token>`. No token, or a bad one, → **401**. Sign up or log in first. A customer token is enough (admin is not required).

Cart only accepts **published** products. `POST /cart/items` adds **one** unit; repeating the same `productId` increments the stored line quantity. `DELETE /cart/items` decrements by one and drops the line at 0. The cart is the caller's own row (`carts.userId` from the token); the client never sends a `cartId`.

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/cart` | Get cart lines |
| `POST` | `/cart/items` | Add one unit (`productId` only) |
| `DELETE` | `/cart/items` | Remove one unit (`productId` in body) |
| `DELETE` | `/cart` | Clear cart |
| `GET` | `/cart/quote` | Download the cart as a PDF (`quote.pdf`); **400** `"Cart is empty"` |

Add / remove body:

```json
{
  "productId": 2
}
```

### Checkout and orders

Payments use Stripe Checkout in test mode. Card details only ever go to Stripe's own page.

| Method | Path | Login | Description |
| --- | --- | --- | --- |
| `POST` | `/checkout` | yes | Turn your cart into a `pending` order and get Stripe's payment page. No body |
| `GET` | `/checkout/success?session_id=...` | no | Stripe sends the browser here after paying |
| `GET` | `/checkout/cancel` | no | Stripe sends the browser here if the user leaves its page |
| `GET` | `/orders` | yes | Your own orders, newest first, with their items |

1. `POST /checkout` reads your cart and **our** prices, saves a `pending` order (each item copies the product's title and price), and asks Stripe for a Checkout Session. **201** `{ data: { orderId, url } }`; **400** "Cart is empty".
2. Open `url` and pay with the test card `4242 4242 4242 4242` (any future date, any CVC).
3. Stripe redirects to `/checkout/success`. The server asks Stripe whether that session is paid. If yes: the order becomes `paid` and the cart is emptied (one transaction). **200** "Payment received", also on a refresh (nothing changes twice). **402** not paid, **404** unknown session, **400** missing `session_id`. No token is needed: a redirect can't carry one, and the answer comes from Stripe, not from the URL.

### Real-time (Socket.IO)

HTTP is still how a client asks for data. A Socket.IO connection on the **same address** (`http://localhost:3040`) lets the server push news. CORS uses the same `CORS_ORIGIN` list.

| Event | Who gets it | Payload | When |
| --- | --- | --- | --- |
| `products:changed` | everyone connected | `{ action: "created" \| "updated" \| "deleted", productId }` | after an admin adds, replaces, deletes a product or uploads its image (only on success) |
| `order:paid` | only that user (room `user:<id>`, all their tabs) | `{ orderId, total }` | when `/checkout/success` really marks the order paid (not on a refresh) |

`products:changed` never carries the product (it may be unpublished): refetch `GET /shop/products`.

Logging in on the socket is optional:

- no token → guest (gets `products:changed`)
- valid token → also joins `user:<id>` (gets `order:paid`)
- bad or expired token → refused, the client gets `connect_error` "Invalid or expired token"

Browser (`socket.io-client`): `io("http://localhost:3040", { auth: { token } })`. Postman and other tools: header `Authorization: Bearer <token>`.

**Postman:** *New → Socket.IO*, URL `http://localhost:3040`, **Events** tab: listen to `products:changed` / `order:paid`, **Headers**: `Authorization: Bearer <token>` (type the key yourself). Save these in a separate collection (e.g. "backend-concepts sockets"): the exported collection file is HTTP only, and syncing it replaces the cloud copy.

## Layout

```
app.ts                      # Express app, middleware, /admin and /cart locks, 404 + 500 handlers, starts Socket.IO
routes/admin.route.ts       # Admin product + user routes
routes/shop.route.ts        # Shop product routes
routes/cart.route.ts        # Cart routes
routes/auth.route.ts        # Signup, login (JSON + OAuth2 token form), me
routes/checkout.route.ts    # Start checkout (login), success / cancel (public)
routes/orders.route.ts      # Your orders
middlewares/                # requireAuth (Bearer JWT → req.user), requireAdmin, validateBody (schema → 400), image upload (multer)
schemas/                    # zod schemas: what a valid request body (or list query) looks like
openapi/                    # API docs: OpenAPI document built from the zod schemas (served at /openapi.json, drawn at /docs)
controllers/                # HTTP handlers (status codes + JSON)
services/                   # Use-case glue (cart ↔ product, user create/update, login), image files on disk, quote PDF
models/                     # Product / Cart / CartItem / User / Order / OrderItem domain + persistence
types/                      # Shared input / record types (+ req.user in express.d.ts)
utils/                      # DataSource, env, number, password, token, pagination helpers, Stripe client, CORS list, Socket.IO (events)
db/schema.sql               # All tables (run on an empty database; keep in sync with models/)
docs/                       # Learning notes, plans, Postman guide (not API runtime)
uploads/                    # Uploaded product images (git-ignored)
CHANGELOG.md / HANDOFF.md   # Stay at repo root (changelog + session handoff)
```

```mermaid
flowchart LR
  Client["HTTP client"] --> App["app.ts\nExpress :3040"]
  App --> Guard["requireAuth + requireAdmin"]
  Guard --> Admin["routes/admin.route.ts"]
  App --> Shop["routes/shop.route.ts"]
  App --> CartGuard["requireAuth"]
  CartGuard --> CartRt["routes/cart.route.ts"]
  App --> AuthRt["routes/auth.route.ts"]
  App --> CheckoutRt["routes/checkout.route.ts"]
  App --> OrdersGuard["requireAuth"]
  OrdersGuard --> OrdersRt["routes/orders.route.ts"]
  CheckoutRt --> CheckoutSvc["checkout.service.ts"]
  CheckoutSvc --> Stripe["Stripe API"]
  CheckoutSvc --> OrderModel["order.model.ts\norder-item.model.ts"]
  OrdersRt --> OrderModel
  App --> NotFound["404 JSON"]
  Client -. "Socket.IO" .-> Socket["socket.utils.ts\nsame port"]
  ProdCtrl -. "products:changed" .-> Socket
  CheckoutSvc -. "order:paid" .-> Socket
  App --> Images["/images\nexpress.static"]
  Images --> UploadsDir["uploads/products/"]
  Admin --> Upload["upload.middleware.ts\nmulter"]
  Upload --> UploadsDir
  Upload --> ProdCtrl
  Admin --> ProdCtrl["products.controller.ts"]
  Admin --> UsersCtrl["users.controller.ts"]
  Shop --> ProdCtrl
  CartRt --> CartCtrl["cart.controller.ts"]
  AuthRt --> AuthCtrl["auth.controller.ts"]
  ProdCtrl --> ProdModel["product.model.ts"]
  ProdCtrl --> Storage["storage.service.ts"]
  Storage --> UploadsDir
  UsersCtrl --> UserSvc["user.service.ts"]
  AuthCtrl --> AuthSvc["auth.service.ts"]
  AuthSvc --> UserSvc
  UserSvc --> UserModel["user.model.ts"]
  AuthSvc --> UserModel
  CartCtrl --> CartSvc["cart.service.ts"]
  CartSvc --> ProdModel
  CartSvc --> CartModel["cart.model.ts"]
  CartSvc --> CartItemModel["cart-item.model.ts"]
  CartCtrl --> Pdf["pdf.service.ts\nPDFKit"]
```

A request hits `app.ts`, which parses the body and mounts `/admin`, `/shop`, `/cart`, or `/auth`. `/admin` first runs `requireAuth` (verify the Bearer JWT, set `req.user`) and `requireAdmin` (role must be `admin`). Product admin/shop handlers use the product controller and MySQL-backed model. User and auth handlers go through services that hash passwords, keep emails unique, and sign tokens. `/cart` runs `requireAuth` only: the cart belongs to `req.user.userId`. Cart handlers go through a service that checks published products and updates that user's cart in MySQL. Routes that take a body run `validateBody(schema)` before the controller, so a bad body gets a 400 and never reaches it. An image upload runs multer first (it saves the file in `uploads/products/`), then the controller stores `/images/<file>` on the product; `storage.service.ts` deletes old files. `/images` serves those files with `express.static`. `GET /cart/quote` streams the user's cart as a PDF from `pdf.service.ts`, without saving it. `/checkout` turns the cart into an order and talks to Stripe through `checkout.service.ts`; `/orders` (behind `requireAuth`) lists the user's own orders.
