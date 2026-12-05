# Learning log

Notes on backend concepts practiced in this repo. Newest entries first.

Update this file when a feature teaches a concept worth keeping. Skip chores, formatting-only changes, and WIP commits.

## 2026-12-05 — Acting on yourself: re-ask the password

- Sensitive self-service actions (new email, new password, delete account) ask for `currentPassword` again: a stolen access token alone isn't enough to take over or destroy the account.
- A wrong password is **400** with `code: WRONG_PASSWORD`, not 401: clients treat 401 as "token expired" and would refresh/log out.
- Change password: revoke every refresh token (other devices out), then issue a NEW pair for this device so the user isn't kicked out of their own session. Old access tokens live until they expire (known limit).
- "Not yours" looks like "not found": `GET /orders/:id` answers 404 for someone else's order, so ids can't be probed (403 would confirm the order exists).
- Self-delete reuses the last-admin rule: check and delete in one transaction with the row locked.

## 2026-12-05 — Guard rails for admin actions

- Some actions are valid requests that should still be refused because of the *state*: deleting yourself, demoting the last admin. Answer **409 Conflict** with a stable machine-readable `code` (`CANNOT_DELETE_SELF`, `LAST_ADMIN_DELETE`...), so a frontend can show the right message without parsing text.
- "Is there another admin?" is a check-then-act race: two admins demoting each other at once could both pass. Do the check and the change in one transaction and lock the admin rows (`SELECT ... FOR UPDATE`).
- Search with `LIKE`: escape `%` and `_` in the user's text, or they act as wildcards.
- A changed password should end old sessions: revoke the refresh tokens. The short-lived access token can't be revoked (later: token versioning or a deny list).
- Optional fields on update: only touch the password hash when a new password was sent.

## 2026-12-04 — What happens to the children when the parent is deleted

- A foreign key's `ON DELETE` rule decides it, in the database: `CASCADE` deletes the child rows too, `SET NULL` keeps them and clears the link, `RESTRICT` refuses to delete the parent.
- Pick per table by asking "does this row still mean something without its parent?" A cart without its user: no → `CASCADE`. An order without its user: yes, it's sales history (money really came in) → `SET NULL`.
- `SET NULL` needs the column to allow `NULL`, and the code must expect it (`number | null`): the payment success skips the cart and the socket message when the buyer is gone.
- TypeORM trap: `findOneBy({ userId: null })` doesn't search for NULL, it drops the condition and matches any row. Check for `null` first (or use `IsNull()`).
- Later: privacy rules (erase vs keep for accounting), "soft delete" (a `deletedAt` column instead of really deleting).

## 2026-12-04 — Check the rule again at the moment that counts

- "Only published products can be bought" was checked when adding to the cart. But data changes later: an admin can hide a product that's already in someone's cart, and checkout still sold it.
- A rule checked at one step isn't automatically true at the next. Check it again where it matters most: right before money is taken (checkout), before anything is saved or sent to Stripe.
- **409 Conflict** (not 400): the request itself is fine, but the current state (the cart) doesn't allow it. The customer fixes the state (removes the line), then the same request works.
- Later: a product hidden in the few seconds between this check and payment still goes through (accepted, very rare).

## 2026-12-04 — Paging a list that joins a one-to-many

- `GET /admin/orders` first loaded orders **and** their items in one paged query. A join gives one row per item, so an order with 3 items is 3 rows: an order showed up on two pages and `lastPage` changed from page to page.
- Fix: **two steps**. 1) Page the orders table alone (`select id … ORDER BY id DESC LIMIT … OFFSET …` + count). 2) Load just those ids with their items and buyer (`WHERE id IN (…)`).
- Test paging with rows that have several children; a list where every order has 1 item hides the bug.
- Dashboard numbers come from **one SQL query** with `COUNT(*)` and `SUM(CASE WHEN status = 'paid' THEN total ELSE 0 END)`, instead of loading every order into JavaScript. MySQL returns the sums as text, so convert them with `Number()`.
- `@ManyToOne("User")` (by name) instead of `() => User`: importing the User model into the Order model made a circular import, and the app didn't start.

## 2026-12-03 — Lost updates (read-modify-write race)

- "Read the row, add 1 in JavaScript, write it back" breaks when two requests run together: both read 3, both write 4, one add is lost. All requests still answer 201, so nothing looks wrong.
- Fix 1: let the database do the math in **one statement** (`quantity = quantity + 1`). MySQL applies each one to the current value, one after the other.
- Fix 2: `INSERT … ON DUPLICATE KEY UPDATE` covers "new row or +1" in one step. It needs the **unique key** `(cartId, productId)`; that key also stops two parallel first adds from making two rows.
- Fix 3 (when you must read before deciding, like "−1 or delete"): a **transaction with a row lock** (`SELECT … FOR UPDATE`). Other requests on the same row wait until commit.
- Tested with 10–15 parallel `curl` requests: 10 adds → 10, then 20; 15 removes → 5; 8 more removes → row gone.
- Later: optimistic locking (a `version` column), isolation levels, deadlock retries.

## 2026-12-01 — Deploying to a host (Railway)

- The host builds from GitHub and runs the **start command you give it**. The default was `yarn start` (nodemon, for development) → set `yarn start:prod`.
- "Online" in a dashboard doesn't mean the app works: read the deploy logs. Ours crashed on the first run (`DB_HOST is missing in .env`) because settings live in the host's **variables**, not in `.env`.
- Services in one project talk over a **private network** (`mysql.railway.internal`); reference variables (`${{MySQL.MYSQLHOST}}`) copy values so no password is typed twice.
- Keep the database off the internet: a temporary tunnel (`railway connect MySQL`) is enough to run `db/schema.sql` once.
- A container's disk is thrown away on each deploy. Files that must stay (uploads) need a **volume** (or object storage like R2, later).
- What we built earlier paid off: `/health` gates each deploy, `TRUST_PROXY=1` puts the real IP in the logs, morgan → stdout shows up in the host's log viewer, HTTPS came free from the host.

## 2026-11-30 — CI (continuous integration)

- CI = a fresh machine checks every push automatically. It catches "works on my laptop" problems (a file not committed, a lock file out of date, a type error) before a host or a teammate does.
- Without tests, CI can still check a lot: clean install from the lock file (`--immutable`), type-check, build, security audit. Tests are the next thing to add to the same file.
- It should build the way the host will: same Node (`.nvmrc`), same Yarn (corepack), same commands.
- The audit step fails only on high/critical holes in packages the server runs, so a dev-tool warning doesn't block every push.

## 2026-11-29 — Pinning the runtime

- Without a pin, a host runs **its own default** Node version, which may not be yours; small differences break things that worked locally. Pin it where tools look: `engines` in `package.json` (hosts), `.nvmrc` (nvm, many hosts), and the package manager in `packageManager` (corepack picks Yarn 4, not Yarn 1).
- `@types/node` should match the Node you run: types for a newer Node let TypeScript accept functions your runtime doesn't have.
- `yarn install --immutable` (what CI and hosts should run) fails if `yarn.lock` doesn't match `package.json`, so the server gets exactly the versions you tested.

## 2026-11-29 — Rate limiting

- A public login URL gets password-guessing bots within hours. A **rate limit** caps tries per IP per time window; over it → **429 Too Many Requests** with `Retry-After`.
- Count only what matters: for login, only **failed** tries (`skipSuccessfulRequests`), so real users are never blocked. Once blocked, even the right password is refused, or the attacker could still test passwords.
- Routes that check the same secret share one limiter (`/auth/login` and `/auth/token`), or switching routes doubles the tries.
- No limit where guessing is hopeless: a refresh token is 256 random bits.
- The key is `req.ip`, so behind a proxy `trust proxy` must be right; otherwise everyone shares the proxy's IP and one limit (express-rate-limit warns about this).
- In-memory counts reset on restart and aren't shared between app copies; many copies need a shared store (Redis). Login limits per account (not just per IP) and CAPTCHAs are further steps.

## 2026-11-29 — Dependency audit

- Your code is a small part of what runs: Express alone pulls in dozens of packages. Security advisories are published for them all the time. `yarn npm audit --all --recursive` lists the known ones in your whole tree, with severity and the first fixed version.
- Most fixes fit the version ranges already allowed (`^2.0.7` accepts 2.0.8), so refreshing the lock file is enough: `yarn up -R <package>` (`-R` also updates copies deep inside other packages, like Express's own `body-parser`).
- Read where a package is used before panicking: a warning in a dev tool (`nodemon`) never reaches production; one in `body-parser` is hit by every request.
- After upgrading, run the app again: build, then the main paths (login, bad JSON, validation, lists).
- Market habit: run audit in CI or let Dependabot open update pull requests.

## 2026-11-29 — HTTPS at the host, and trust proxy

- HTTPS needs a certificate a browser trusts. The course makes a **self-signed** one with `openssl` and starts `https.createServer`: it works, but browsers warn and phones / Stripe don't trust it. Today the **host or a proxy** (Railway, Render, Cloudflare, nginx + Let's Encrypt) holds a free, auto-renewed certificate, decrypts the request, and passes it to the app as plain HTTP on a private network. This is called **TLS termination**.
- So the app no longer sees the real connection: the IP is the proxy's and the protocol is `http`. The proxy adds headers with the truth: `X-Forwarded-For` (visitor IP), `X-Forwarded-Proto` (`https`).
- Anyone can send those headers, so Express ignores them until told how many proxies to trust (`app.set("trust proxy", n)`). Too low → every visitor looks like the proxy (one rate limit for everyone). Too high, or on with no proxy → visitors can fake their IP.
- Tested: the same request with a fake `X-Forwarded-For: 203.0.113.7` is logged as `::1` with `TRUST_PROXY=0` and as `203.0.113.7` with `1`.

## 2026-11-29 — Health check and clean shutdown

- A **health check** is a URL the host calls every few seconds. 200 → keep sending traffic; anything else → restart the app or route around it. "Alive" isn't enough: check what the app needs (here the database, `SELECT 1`) and answer **503** (Service Unavailable) if it's missing. No error details in the answer.
- Bigger setups split it in two: **liveness** ("restart me?", no DB check) and **readiness** ("send me traffic?", with DB). One endpoint is fine for one app.
- Hosts stop apps with **SIGTERM** on every deploy, then force-kill a few seconds later. Without a handler, requests in the middle (a payment!) are cut off. With one: stop accepting, let open requests finish, close sockets and the DB pool, exit. Add a timer so a stuck request can't block forever.
- Tested by cutting the DB with a small TCP relay (no need to stop MySQL): `/health` went 200 → 503; a slow request sent before SIGTERM still got its answer, and the server exited after it.

## 2026-11-29 — Request logging

- An **access log** is one line per request: who, when, what, status, size, time. It answers "is anyone using it?", "what failed at 3 a.m.?", "which endpoint is slow?".
- Log to **stdout** (the terminal), not a file: hosts and containers collect stdout, and a file on the server's disk is lost on the next deploy ("12-factor": logs are a stream).
- Two formats for two readers: short and colored for you while coding (`dev`), the standard `combined` line for tools in production.
- Never log secrets. Request logs stay safe by leaving out headers (`Authorization`) and bodies (passwords).
- Behind a host's proxy, the IP in the log is the proxy's until Express is told to trust it (`trust proxy`, step 6 of the deploy plan).
- Later: JSON logs (`pino`) with a request id, so one request's lines can be found together.

## 2026-11-29 — Compression

- The client says what it can read (`Accept-Encoding: gzip, br`); the server answers with `Content-Encoding: gzip`, and the client unpacks it. Clients that don't ask get plain text.
- Text (JSON, HTML) shrinks a lot: `/openapi.json` 35 KB → 5 KB. Images, PDFs and zip files are already compressed; gzipping them again wastes CPU for nothing, so `compression` skips them (and anything under 1 KB).
- It costs CPU on every answer. In bigger setups the proxy or CDN in front (nginx, Cloudflare) compresses, so the Node process doesn't have to.

## 2026-11-29 — Secure headers with Helmet

- Response headers tell the **browser** how to treat our answers: don't guess file types (`nosniff`), don't show us inside another site's frame (`X-Frame-Options`, clickjacking), only use HTTPS from now on (`Strict-Transport-Security`), and only run scripts from allowed places (`Content-Security-Policy`). Postman and curl ignore them; they protect browser users.
- `helmet()` sets sane defaults in one line. Defaults are strict on purpose; loosen them **per route** where needed, not for the whole app: `/docs` allows Scalar's CDN script, `/images` allows other sites to show the images.
- Test in a real browser: CSP problems only show up there (console + network tab).

## 2026-11-29 — Settings and a production build

- Settings come from the **environment** (`process.env`), not the code. `.env` is only a convenience for your laptop; a host sets the same names in its dashboard. Check the required ones at startup, so a missing one stops the server with a clear message instead of a 500 later.
- Hosts choose the port: read `PORT`, with a local default.
- Development runs `.ts` files with `tsx`; production runs the `.js` that `tsc` writes into `dist/`. Anything that searches for files by name (`models/*.model.ts`) can break between the two. Listing the entity classes by import works in both, and `tsc` checks it.
- A **circular import** (`database.utils` ↔ models) can hand a decorator a value that doesn't exist yet. `decimalToNumber` moved to `number.utils`, which imports nothing from the app.
- Run the production build locally once (`yarn build && yarn start:prod`) before deploying.

## 2026-11-29 — Logout with refresh tokens

- A JWT can't be "deleted": the server never stores it, it only checks the signature. To log out, the server must remember something. The common professional answer: **short access tokens + refresh tokens stored on the server**. Logout revokes the refresh token; the access token is left to expire (at most 15 min), a window teams accept on purpose.
- Access token = shown on every request, checked by signature only (fast). Refresh token = used only to get a new pair (`/auth/refresh`) and to log out, looked up in the database.
- Store only a **hash** of the refresh token (SHA-256), like a password, so a leaked table can't log anyone in. A fast hash is fine because the token is random and long; bcrypt's salt would also make `WHERE tokenHash = ?` impossible.
- `expiresAt` is set once at creation (the clock's limit); `revokedAt` records an action that ended it early (rotation, logout, logout-all, theft, expired-and-used). Usable = `revokedAt IS NULL AND expiresAt > NOW()`.
- **Rotation**: each refresh revokes the used token and returns a new one. **Reuse detection**: an old token coming back means someone has a copy → revoke all of the user's tokens.
- Testing found the catch: parallel refreshes (two tabs, a retry) look like theft and logged the honest winner out. Fix: a 10 s **grace period** (Auth0 "reuse interval"). And check expiry **before** reuse, so an expired token never sets off the alarm.
- "Only one request wins" again: `UPDATE … WHERE id = ? AND revokedAt IS NULL`, then check `affected = 1`.
- Later: refresh token in an `HttpOnly` cookie (+ CSRF), a cleanup job for old rows (+ an index on `expiresAt`), close open sockets on logout.

## 2026-11-29 — API docs with OpenAPI and Scalar

- **OpenAPI** (the spec once called "Swagger") is one file that describes every endpoint: paths, options, bodies, responses, which ones need a token. Tools read it: docs pages, Postman Import, client code generators, mock servers.
- **Scalar** (like Swagger UI or Redoc) is only the screen: it reads `/openapi.json` and draws a page with a Test Request button. Different data → different API on the same screen.
- Write the spec from the code, not by hand: `zod-openapi` turns the same zod schemas the routes use into OpenAPI, so body rules and list options in the docs can't drift. Responses aren't checked at runtime, so their shapes (`openapi/schemas.ts`) still need care.
- zod's `.int()` quietly adds `±Number.MAX_SAFE_INTEGER` (9007199254740991) as limits; a document-wide `override` hides them in the docs only.
- zod 4 can't `.omit()` fields from a schema with a `.refine()`; keep the plain fields (`productListFields`) and refine on top.
- Docs pages can't run Postman-style "save the token" scripts. The standard way to "log in once" is OAuth2's **password** flow: the page sends a form (`grant_type=password&username&password`) to a token URL and reads `access_token`. Our JSON `/auth/login` doesn't speak that format, so a thin `/auth/token` reuses the same login service and answers the OAuth2 way. (OAuth 2.1 drops this flow for real third-party apps; for a docs page on your own API it's fine.)
- Pin what a page loads from a CDN (`@scalar/api-reference@1.78.1`), or it silently changes when a new version ships.

## 2026-11-29 — Searching a list

- Search = a soft text match. `?q=phone` → `title LIKE '%phone%' OR description LIKE '%phone%'`. `%` means "any text", so the word can be anywhere.
- An "or" in TypeORM `find` is an **array** of `where` objects. Each one repeats the filters, otherwise `(title match) OR (description match AND filters)` would let title matches skip the filters (and show drafts in the shop).
- `%` and `_` are wildcards inside `LIKE`. Escape them (`\%`, `\_`) or `?q=%` matches every product.
- Upper/lower case is ignored because of the column collation (`utf8mb4_unicode_ci`), not because of our code.
- `LIKE '%word%'` can't use an index, so MySQL reads every row. Fine for hundreds of products; later: full-text search (`MATCH ... AGAINST`) or a search engine.
- Debugging lesson: when the code changed but the API didn't, check the server first. A stray old process held port 3040, so nodemon's restarts kept failing and the old code kept answering.

## 2026-11-29 — Filtering a list

- Filter = a hard rule on which rows come back (`WHERE`). Sort only changes the order; filter changes the **count**, so `findAndCount` uses the same `where` for the page and for `COUNT(*)`, and `meta.totalItems` stays true.
- Build the `where` from only what the client sent: nothing sent → no `WHERE`. TypeORM helpers: `Between(10, 50)` (both ends included), `MoreThanOrEqual`, `LessThanOrEqual`.
- URL values are always text. `z.coerce.number()` is fine for prices, but `z.coerce.boolean()` turns `"false"` into `true` (any non-empty text is true), so `isPublished` accepts exactly `"true"`/`"false"` and converts.
- Checks across two fields (`minPrice` ≤ `maxPrice`) go in `.refine()` on the whole object; `path: ["maxPrice"]` puts the error on that field.
- The server decides what a caller may see: the shop list always adds `isPublished: true` after the client's filters, so `?isPublished=false` can't reveal drafts.
- Order of work in one query: filter (`WHERE`) → sort (`ORDER BY`) → cut the page (`LIMIT/OFFSET`).

## 2026-11-29 — Sorting a list

- `?sort=price&order=desc` becomes `ORDER BY price DESC`. The client picks from an **allowlist** (`z.enum(["id","price","title"])`): never put the client's text into SQL, and never let it sort by a column it shouldn't see (like `password` on users).
- Sorting happens before the page is cut (`ORDER BY ... LIMIT ... OFFSET ...` in one query), so page 2 means "the next items in this order". Change the sort and you get a different list.
- Ties: two products at 40.00 can come back in any order, so a product could jump between pages. A second sort key (`ORDER BY price DESC, id ASC`) fixes that; the second key only decides between equal prices, it never reorders different prices.
- Sorting changes the order, not the count, so `meta` stays the same. (Filter and search will change the count.)
- Seed data (`yarn seed`) makes lists worth testing: with 48 products in 24 categories, sorting and paging show real differences.

## 2026-11-29 — Database schema file

- With `synchronize: false` the app never creates tables; they existed only in local MySQL and as SQL snippets spread over 6 docs. A new machine (or a wiped database) couldn't be rebuilt reliably.
- `mysqldump --no-data <db>` exports only the structure (no rows). The result was cleaned into `db/schema.sql`: server-only lines removed, tables ordered so each comes after the tables its foreign keys point to (`users` → `carts` → `cart_items`).
- Proof it works: load it into an empty database and compare with the real one. Then build the real database from the file.
- Rule from now on: a table change goes into `db/schema.sql` in the same commit as the model change.
- Name databases (and tables, columns) in lowercase with `_`. A `-` means minus in SQL, so `nodejs-shop` needs backticks everywhere; `backend_concepts` doesn't.
- Later: migrations (numbered files, one change each, run by a tool). Prisma has them built in.

## 2026-11-28 — WebSockets with Socket.IO

- HTTP: the client asks, the server answers, done. For live news the client would have to keep asking (polling). A WebSocket starts as an HTTP request that "upgrades" into an open, two-way connection, so the server can send first.
- Other ways to get live updates: short polling, long polling, SSE (one way, server → client, built into browsers as `EventSource`), WebRTC (browser to browser). SSE would be enough for our two events; we use Socket.IO like the course.
- Use both: HTTP for asking (`GET /shop/products`), the socket only says "something changed".
- Socket.IO attaches to the same HTTP server (`app.listen` returns it), so same port. Its requests (`/socket.io/...`) never reach Express, so it needs its own `cors` option (same list).
- `io.emit` → everyone; `io.to(room).emit` → one room; `socket.emit` → this one connection. A room is a server-side group of sockets; clients can't join one themselves.
- One socket = one connection (tab), and its id changes on every reconnect. One user = many sockets, so private news goes to the room `user:<id>`.
- Login on the socket: an `io.use` middleware (like `requireAuth`) reads the token from the handshake (`auth.token`, since browsers can't set headers on a socket) and uses the same `verifyToken`. A bad token is refused, not turned into a guest, so the client notices.
- Send events only after the database change succeeded (after the transaction), and only once (`affected = 1`), so a message is always true.
- Messages stay small: `products:changed` has no product data, because an unpublished product must not reach guests.
- `socket.io-client` reconnects by itself (with growing waits); Postman doesn't.
- Later: SSE, chat, scaling with the Redis adapter, token expiry on an open socket.

## 2026-11-26 — REST basics and CORS

- REST: the URL names a thing (a resource: `/admin/products`, `/admin/products/7`), the HTTP method names the action (`GET` read, `POST` create, `PUT` replace, `DELETE` remove). Paths like `/add-product` put the action in the URL instead, which is the older "RPC" style.
- Stateless: every request carries everything needed (the JWT), so the server keeps no session.
- One rule for ids: not a number → 400 (the request is wrong), a number with no row → 404 (the thing doesn't exist). One middleware (`validateIdParam`) on every `:id` route keeps it consistent.
- CORS is a **browser** rule. A page on `http://localhost:3000` calling `http://localhost:3040` is another "origin"; the server still answers, but the browser hides the answer from the page unless the API sends `Access-Control-Allow-Origin` for that address. Postman and curl don't care.
- Requests with an `Authorization` header make the browser ask first with an `OPTIONS` "preflight"; the `cors` package answers it.
- Allow a list of known addresses (`CORS_ORIGIN`), not `*`, so random websites can't use the API from a visitor's browser.

## 2026-11-26 — Payments with Stripe

- Card data never touches our server. Stripe's hosted Checkout page collects it; our server only says "this user wants to pay X" (a Checkout Session) and later asks "did they?".
- Prices come from the database, never from the request: `POST /checkout` has no body.
- Never trust the success URL. Anyone can open `/checkout/success`; the server asks Stripe (`sessions.retrieve`) and only marks the order paid when `payment_status` is `paid`.
- Idempotent: `UNIQUE (stripeSessionId)` and "update only if still pending" mean a refresh, or two requests at once, can't pay or empty the cart twice.
- A redirect can't carry the `Authorization` header, so the success route is public. That's fine because it trusts Stripe's answer, not the caller.
- An order copies each product's title and price, so editing or deleting the product later never changes an old order (`productId` → `NULL` on delete).
- Money: Stripe counts in cents (`Math.round(price * 100)`); add up in cents. `DECIMAL` columns come back from MySQL as text, so a small transformer turns them into numbers.
- All or nothing: saving an order with its items is one cascade `save` (TypeORM wraps it in a transaction). Marking paid + emptying the cart touch two unrelated tables, so that one is a hand-written `transaction`.
- `select: false` keeps an internal column (the Stripe session id) out of every API answer.
- Later: webhooks (`checkout.session.completed`), so the order is paid even if the user closes the tab before the success page; stock, refunds, tax, invoices.

## 2026-11-25 — Pagination

- Don't send the whole table. The client asks for one page (`?page=2&limit=3`) and the server sends only those rows plus a `meta` block to draw page buttons from.
- skip / take is LIMIT / OFFSET: `skip: (page - 1) * limit`, `take: limit` becomes `LIMIT 3 OFFSET 3` in the SQL log. `findAndCount` also runs a `COUNT(*)` with the same `where`, the total the course gets from `countDocuments()`.
- Always `order` when paginating. Without `ORDER BY`, MySQL may return rows in any order, so a product could appear on two pages or on none.
- `meta` is plain math on the total: `lastPage = ceil(total / limit)` (at least 1), next / previous only when they exist (`null` otherwise). The API sends numbers; the frontend draws the buttons.
- Query values are always strings, so the zod schema uses `z.coerce.number()`. Cap `limit` (50), or one request can ask for the whole table.
- Express 5's `req.query` is read-only, so the query is parsed in the controller with a shared helper (`parsePagination`), not replaced by a middleware like `req.body`.
- Write it once, use it twice: `utils/pagination.utils.ts` serves the shop and admin lists (lecture 344).
- A page past the end is a normal empty answer (**200**, `data: []`), not an error.
- Later: sort / filter / search on the same lists, and cursor pagination (`?after=<id>`) for infinite scroll on big tables.

## 2026-11-25 — File upload and download

- JSON can't carry a file. An upload uses **multipart/form-data**: the body is split into parts, one per field. multer reads it, saves the file, and gives the controller `req.file`.
- Never trust the client with the file: the server picks the name (random UUID, so two `photo.jpg` never clash), the folder, and the size limit (2 MB → **413**). The type check uses the `mimetype` the client sends, so it's a basic check; reading the real content is "later".
- Two requests, one Save button: create the product (JSON, zod as before), then upload its image. Every file belongs to a product that exists, and the same endpoint handles "change image".
- Files and the database can get out of step. Delete the file **after** the database change, and a leftover file is only logged, never a failed request. Only delete files we own (`/images/...`), never an external URL.
- Uploaded files are data, not code: `uploads/` is git-ignored. Served publicly with `express.static` under `/images`.
- Download: headers tell the client what's coming (`Content-Type: application/pdf`) and to save it (`Content-Disposition: attachment; filename="quote.pdf"`). The cart comes from the token, so you can only download your own.
- Streaming vs preloading: PDFKit pipes the PDF into the response piece by piece (`doc.pipe(res)`, then `doc.end()`). Nothing is held whole in memory or saved to disk.
- Later: cloud storage (R2/S3) with presigned URLs. All disk code lives in `services/storage.service.ts`, so only that file would change.

## 2026-11-22 — Error handling: user mistake or real breakage?

- The main question for any error: did the **user** do something wrong (4xx), or did something really **break** (500)? Our layers already split this: schema → 400, auth → 401/403, services → 404/409, and the error handler in `app.ts` turns anything unexpected into a generic 500.
- Express 5 catches errors from `async` routes and sends them to that error handler. Express 4 (older courses) needs `try/catch` + `next(err)` in every route.
- A database error isn't always a technical failure. Two signups with the same email at the same moment both pass the "is it taken?" check, then MySQL's `UNIQUE (email)` rejects the second one (`ER_DUP_ENTRY`). That means "email taken" → **409**, not 500. Catch that one error code, and re-throw everything else.
- Reproduce a bug before fixing it: 5 parallel signups gave `201 500 500 500 500` before, `201 409 409 409 409` after.

## 2026-11-22 — Input validation with zod

- A TypeScript interface is a promise at compile time only. At runtime `req.body` is whatever the client sent, which is why `"price": "abc"` reached MySQL. A zod schema runs on every request, and `z.infer` turns it into the type, so the check and the type come from one place.
- One middleware, `validateBody(schema)`, sits on the route like `requireAuth`. It's about 10 lines: `safeParse`, then either **400** with every bad field at once, or `req.body = result.data` and `next()`. The controller can then trust the body completely.
- Order: auth guards first (401/403), then the body check. Don't describe your expected body to someone who isn't logged in.
- Shape vs business rule. "Is `productId` a positive integer?" needs no database → schema, 400. "Does product 99999 exist and is it published?" needs MySQL → service, 404. Before this chapter, `"abc"` got a 404 because the service mixed both questions.
- A schema cleans as it checks: trims strings, fills defaults (`role` → `customer`), and drops unknown fields. That blocks mass assignment: `role` sent to signup, or `id` sent to add-product, simply disappears.
- Login gets a looser schema than signup on purpose: older accounts may not meet new password rules, and a login form shouldn't teach the policy. Every wrong login is the same 401.
- Validate input, escape output. zod normalizes (trim, defaults); SQL injection is stopped by parameterized queries (TypeORM), and XSS by escaping where the text is shown.

## 2026-11-21 — Cart is for logged-in users only

- One identity is enough. The guest cookie was a second way to answer "whose cart?". Now there is one answer: the `userId` inside the JWT.
- Lock the router once: `app.use("/cart", requireAuth, cartRoutes)`. A missing or bad token is **401** before any cart code runs. That is the "sign up or log in" gate. A customer token is enough; admin is a separate lock on `/admin`.
- The server still picks the cart. The client sends `productId`, never `cartId`. `Cart.getOrCreate(userId)` finds or creates that user's row. `UNIQUE (userId)` is what stops two carts for one person.
- Removing a feature is also work: delete its middleware, its types, its package (`cookie-parser`), and its database column. Leftover code that nothing calls only confuses the next reader.

## 2026-10-14 — Small safety habits

- Logs are data too. SQL query logs print the values, so every login wrote an email and a password hash to the terminal. Turn them on only in development (`NODE_ENV=development`, set by `yarn start`).
- 4xx means the client made a mistake, 5xx means the server did. Broken JSON is a client mistake: body-parser marks it `status: 400`, so the error handler now passes that on instead of always sending 500. Real bugs still get a generic 500, so internals stay hidden.
- Check config when the app starts, not when it's first used: a `JWT_SECRET` shorter than 32 characters stops the server immediately with a clear message.
- Don't advertise your stack: `app.disable("x-powered-by")`.
- One package manager, one lockfile. A stale `package-lock.json` next to `yarn.lock` gives anyone running `npm install` a different, broken install.

## 2026-10-14 — One cart per owner (guest cookie or user)

- "Give me the first row" is not a lookup. Every query for someone's data needs a `where` with *their* key. The old `find({ take: 1 })` gave every visitor the same cart.
- A guest has no account, so the server hands out an id: a long random token in an `HttpOnly` cookie. `HttpOnly` means page JavaScript can't read it; `Path=/cart` means the browser only sends it to `/cart`.
- Logged in → `userId` from the token; guest → token from the cookie. Both are `UNIQUE` columns on `carts`, so one owner can never get two carts. The database rule is the real guarantee, not the `if` in our code.
- `optionalAuth`: no header is fine (guest), but a header that's present must be valid (**401**). Silently treating a bad token as a guest would hide bugs.
- After login, the guest cart is *attached* (its `userId` is set), not copied. That happens on the first `/cart` request, because the cookie path means `/auth/login` never sees the cookie. Merging two carts is a later step.
- A foreign key column must have exactly the same type as the column it points to: `users.id` is `INT UNSIGNED`, so `carts.userId` must be too (MySQL error 3780).

## 2026-10-11 — Roles and locking `/admin`

- "Logged in" is not "allowed". Signup is public, so `requireAuth` alone would let any customer manage users. `requireAdmin` after it: **401** who are you, **403** I know you and you may not.
- Lock the router once (`app.use("/admin", requireAuth, requireAdmin, adminRoutes)`). New admin routes inherit the lock; you cannot forget one.
- Role is a **separate constructor / service argument**, not a field copied from the body. Signup calls `createUserService(userData)` → always `customer`. Admin add-user checks `isUserRole` then passes the second argument. `"role": "admin"` on signup is ignored.
- `USER_ROLES` is the one list for the TypeScript type, the MySQL `ENUM`, and the 400 message. `synchronize: false` means the column still needs a hand-written `ALTER TABLE`.
- First admin is SQL, not an API: until an admin exists, `/admin` cannot create one.
- Role lives in the JWT. Fast, no DB read per request. A demoted admin keeps access until `exp` (15 minutes). Re-read from the DB later if that window is too long. Change-role on an existing user stays a later endpoint (`PATCH`), not part of full-replace `PUT`.

## 2026-09-29 — Auth middleware and `GET /me`

- Middleware sits between the route and the controller: `router.get("/me", requireAuth, me)`. It either answers early (`401`) or sets `req.user` and calls `next()`. Controllers behind it never parse headers.
- The server trusts the token, not the request: `/me` takes no id, so a user can only ever see themselves. The same `req.user` will drive `/admin` and the per-user cart.
- `req.user` needs declaration merging (`types/express.d.ts` adds `user?: TokenPayload` to Express's `Request`). Optional, because public routes never run the middleware. `(req as any).user` would compile but lose all checks.
- `401` = "who are you?" (no/bad/expired token). `404` from `/me` = the token is valid but the user was deleted — a JWT stays valid until it expires, even if its user is gone.
- A stolen token works for anyone until `exp`; the signature only stops editing and forging. Short expiry limits the damage; real revoke needs `tokenVersion`, refresh tokens, or a denylist.

## 2026-09-29 — Login issues a JWT

- A JWT is signed, not encrypted: anyone can base64-decode the payload (jwt.io). Put only ids in it (`userId`, `email`), never the hash or secrets. The signature only proves the server made it and nobody edited it.
- Pin the algorithm on both sides (`JWT_ALGORITHM = "HS256"`, `algorithms: [JWT_ALGORITHM]` on verify) so a token can't pick its own, e.g. `alg: none`.
- `jwt.verify` throws for expired, tampered, or wrong-secret tokens. `verifyToken` turns that into `null`, so the middleware only has to send `401`.
- `parseInt("15m")` is `15`, and a numeric `expiresIn` means seconds — 15 minutes silently became 15 seconds. Store seconds (`900`), read with `Number` (`"15m"` → `NaN`), and throw at startup if it isn't a positive integer.
- Fail fast on config: `requireEnv` stops the server when `JWT_SECRET` is missing, instead of signing with `undefined`. `.env.example` lists what a fresh clone needs.

## 2026-09-28 — Resource id in the path, not the body

- The URL names the resource; the method names the action. `DELETE /admin/delete-product/:id` matches `GET` / `PUT /products/:id`, so the id always lives in the same place.
- A body on `DELETE` has no defined meaning in HTTP. Some clients, proxies, and caches drop it, so an id sent there can silently disappear.
- Path params are strings (`req.params.id`), so `parseId` still returns `400` for `abc` or `-1`. No body also means no `req.body?.` guard.
- Authorization (plan step 6): "logged in" is not "allowed". Public signup means any user could reach `/admin`, so a role check (`403`) must come with locking it, not later.

## 2026-09-28 — One create path for admin and signup

- "Email must be unique" is a user rule, not a route rule. Admin add-user and signup both call `createUserService` (check email → hash → save), so there is one check, not two.
- The app check gives a friendly `409`; the DB `UNIQUE (email)` is the real guarantee when two requests race. `synchronize: false` means `unique: true` on the column does nothing until the `ALTER TABLE` runs.
- `409 Conflict` (clashes with existing data) vs `400` (the request itself is malformed).

## 2026-09-28 — Service results with more than one failure

- Update can fail two ways (not found, email taken). Returning the other user's object as a signal made the controller guess by comparing ids — and it guessed backwards.
- A result union `{ status: "ok", user } | { status: "not_found" } | { status: "email_in_use" }` names each outcome; TypeScript only allows `result.user` when `status === "ok"`.

## 2026-09-28 — Keeping the password hash out of responses

- `res.json()` calls `JSON.stringify`, which calls an object's `toJSON()` if it has one. `User#toJSON` drops `password`, so every endpoint is covered, while code can still read `user.password` for login.
- It is implicit: `{ ...user }` makes a plain copy without `toJSON` and leaks the hash. Prisma returns plain objects, so the next chapter uses `omit` instead.
- Login uses one message ("Invalid email or password") for a wrong email and a wrong password, so nobody can probe which emails have accounts.
- Express 5 leaves `req.body` `undefined` when no JSON body is sent. Destructuring it throws a `500`; read with `req.body?.` and return `400`.

## 2026-09-22 — Nested relations vs a second list query

- `GET /cart` used `getOrCreateGuest` then `listForCart` (two round-trips). Same lines in one find: `relations: { items: { product: true } }` on the cart, return `cart.items`.
- Keep a thin `getOrCreateGuest` for writes — no need to JOIN lines before add/remove/clear. Nested load is for read.

## 2026-09-20 — Cart vs cart item (relation follows the FK)

- A cart is the basket. A cart item is one `{ product, quantity }` row. `@ManyToOne` sits on the item (`cartId`, `productId`); Product does not belong to a cart.
- In JSON that list is an array; in MySQL each object is a `cart_items` row. Unique `(cartId, productId)` is one product per cart, not globally.
- Clear that cart with `delete({ cartId })`. `clear()` / `TRUNCATE` would wipe every cart.
- TypeORM 1: `relations: { product: true }`, not `relations: ["product"]`.

## 2026-08-30 — Match the sentinel the service actually returns

- `removeFromCartService` returns `undefined` for a bad `productId`. `cart === null` never runs. Check `undefined` (or return `null` from both sides).

## 2026-08-30 — `tsx` cannot guess `@Column()` types

- Empty `@Column()` needs decorator metadata. `tsx` does not emit it. Spell the SQL type (`varchar`, `double`, `text`, `boolean`, `int`).
- `import "reflect-metadata"` in `app.ts` is still required; it does not replace explicit types.

## 2026-08-30 — Return the entity unless you must hide fields

- `getCart` returns `repository.find()`. Do not `.map` to drop `id` when every other column is already public.

## 2026-08-30 — TypeORM entity needs columns on the class

- `@Entity` alone is an empty TypeScript class. `cart.quantity` fails until you declare `@Column()` fields like Product (`id`, `productId`, `quantity`).
- Map `@Entity({ name })` to the real table (`cart_items`). Register the class on `DataSource.entities`.

## 2026-08-25 — Cart add: SELECT then UPDATE or INSERT

- File logic (`find` → quantity++ / `push`) becomes SQL: `SELECT` by `productId`, then `UPDATE quantity = quantity + 1` or `INSERT` with quantity 1.
- One store per entity. A leftover `INSERT` plus a JSON write meant `GET` (SQL) and add (file) disagreed.
- When the model is `async`, the service must `await` both `addToCart` and `getCart`.

## 2026-08-25 — Products leave the JSON file

- Catalog, shop, get-by-id, update, and delete all hit MySQL. `data/products.json` is gone. Cart still uses `data/cart.json`.
- When a model method becomes `async`, every caller must `await` (cart add did not, so it always looked like “not found”).
- `DELETE` can use `affectedRows > 0` for 404. `UPDATE` cannot — unchanged values also report 0.

## 2026-08-25 — PUT for a simple full replace

- Update is `PUT /admin/products/:id`: id in the URL, body is the full product (same fields as create).
- Model `SET`s every column in one statement. PATCH’s dynamic `SET` is extra machinery when the client already sends the whole resource.
- After `UPDATE`, `SELECT` the row for 404. `affectedRows === 0` is not “not found” — MySQL also reports 0 when the row exists but nothing changed.

## 2026-08-25 — PATCH is partial, id in the URL

- Practiced `PATCH` first: partial body and a `SET` built only from present fields.
- Switched to PUT so the SQL stays one fixed `UPDATE` instead of assembling columns.

## 2026-08-25 — Create returns insertId

- `save()` `INSERT`s with `?` and returns a `ProductRecord` whose `id` is `ResultSetHeader.insertId`.
- The controller sends that row in `201` `data`. DB errors still throw to the app `500` handler.
- mysql2 returns `isPublished` as `0`/`1`; the model maps it with `Boolean(...)` so JSON is `true`/`false`.

## 2026-08-24 — Cart add/remove are +1 / −1

- Quantity lives on the **cart line** (stored state), not on the add request.
- `POST /cart/items` is a command: add one. Repeat to increase. `DELETE /cart/items` subtracts one and removes the line at 0.
- A client-chosen quantity belongs on a later update endpoint if you need bulk add.

## 2026-08-24 — Cart service layer

- Added a cart **service** because add-to-cart talks to Product (published?) and Cart (lines).
- Service returns `{ ok, reason }` / cart data; controller maps that to HTTP (`400` / `404` / `201`).
- Cart model increments stored quantity when the same `productId` is added again.

## 2026-08-24 — Product id rules

- Ids are positive integers; next id is `max(existing id) + 1` (safe after deletes).
- One parser (`Product.parseId`) accepts a number or numeric string for URL params and body `id`.
- Records always store `id` first; file writes use pretty-printed JSON.

## 2026-08-24 — Update and delete

- Distinguished create (`save`) from update/delete: mutate the in-memory array by index, then write the JSON file.
- Kept verb-style admin routes (`POST /update-product`, `POST /delete-product`) with `id` in the body; REST would use `PUT`/`PATCH`/`DELETE` on `/products/:id`.
- Switched new ids to `max(id) + 1` so deleting a product cannot make the next create reuse an existing id.

## 2026-08-24 — Layered product modules

- Split types, model, utils, and controller so HTTP stays thin and product rules live on the model.
- Kept one in-memory product list as the source of truth; utils only load/save the JSON file.
- Moved shop filtering onto `Product.fetchPublished` / `fetchPublishedById` instead of re-reading the file in utils.

## 2026-08-24 — Express product API on JSON files

- Split HTTP routes by role: `admin` (full catalog + create) vs `shop` (published catalog only).
- Kept request handling in a controller, with a `Product` class for save/fetch and JSON file I/O.
- Loaded products into memory on startup and wrote the array back on create (`fs.writeFileSync`).
- Filtered the shop catalog with `isPublished` so unpublished admin products stay off the storefront.
- Ran TypeScript directly with `tsx` and `nodemon` instead of compiling on every save.
