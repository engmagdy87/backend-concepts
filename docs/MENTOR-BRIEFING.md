# Mentor briefing — what was finished

TypeScript Express learning API: a small shop. Persistence path: JSON → mysql2 → **TypeORM on MySQL**. Covers everything from the first commit (2026-08-21) to 2026-12-03: 107 commits, 16 released chapters. Its shop frontend, Nimble, is live at https://nimble-shop.backend-concepts-web.workers.dev (8 released chapters, own briefing linked below). **Live:** https://backend-concepts-production.up.railway.app (`/docs`, `/health`).

Repo: https://github.com/engmagdy87/backend-concepts · Releases: https://github.com/engmagdy87/backend-concepts/releases · Frontend briefing: https://claude.ai/artifact/PfJwLfHi9wgPznphsu6Q3V

| | |
| --- | --- |
| Stack | Express 5, TypeScript, TypeORM, MySQL, zod, Socket.IO, Stripe (test mode) |
| Tables | 7: users, products, carts, cart_items, orders, order_items, refresh_tokens (`db/schema.sql`, manual SQL, `synchronize: false`) |
| API | 30 operations, documented at `/docs` (Scalar) from `/openapi.json` (built from the zod schemas) |
| Auth | Access JWT (15 min, Bearer) + refresh token (7 days, stored as SHA-256 hash, rotated) |
| Roles | `customer` (default) / `admin` (first admin by SQL) |
| Deploy | Railway (30-day trial): app + MySQL + volume for uploads, Stripe test mode. Everything re-tested online, sockets included |
| Frontend | Nimble (React + Vite + TypeScript, own repo), live on Cloudflare at https://nimble-shop.backend-concepts-web.workers.dev; deploys from CI after its checks pass. Railway's `CORS_ORIGIN` and `FRONTEND_URL` point to it (`CORS_ORIGIN` also keeps `localhost:3000` for dev) |
| Tests | Manual (Postman collection, 44 requests, synced to Postman cloud). GitHub CI on every push: `--immutable` install, `tsc`, build, security audit (skips `tar`, only used by `node-gyp` at install time, until `node-gyp` accepts `tar` 8). No automated tests yet |

## Eras 1–3 (Aug – Nov)

| Chapter (release) | What was built | Key decision |
| --- | --- | --- |
| `chapter-json` | Shop in JSON files: admin vs shop routes, layered types / model / controller, cart +1 / −1 | Learn routing and layers before a database |
| `chapter-mysql-products` | Products on mysql2, cart still a JSON file | Move one part at a time |
| `chapter-mysql2` | Products and cart on raw SQL (`cart_items`) | Write the SQL by hand once before an ORM |
| `chapter-typeorm` | TypeORM entities + repositories | Explicit `@Column({ type })` (`tsx` emits no decorator metadata); schema stays manual |
| `chapter-auth-users` | `users`, signup / login, admin user CRUD, bcrypt | One 401 message for wrong email or password |
| `chapter-auth-jwt` | JWT login, `/auth/me`, `requireAuth` + `requireAdmin`, roles | Role from the token; first admin by SQL; 401 vs 403 |
| `chapter-auth-cart` | Cart per guest (cookie) and per user, merge after login | DB `UNIQUE` is the real guarantee (guest cart removed later) |
| (no tag) Quick wins | SQL logs only in development, bad JSON → 400, strong `JWT_SECRET` | Small safety fixes from a code review |
| (no tag) Login-only cart | Guest cart and cookie removed; `/cart` needs a token | Simpler: nothing to merge |
| (no tag) Duplicate-email race | Parallel signups: 4×500 → 4×409 | Catch the DB duplicate-key error; a check in code can't stop a race |
| `chapter-validation` | zod schemas, `validateBody` → 400 with every bad field | Shape at the door (400), DB rules in services (404 / 409) |

## Eras 4–5 (25 – 29 Nov)

| Chapter (release) | What was built | Key decision |
| --- | --- | --- |
| `chapter-files` | Admin image upload (multer, JPEG/PNG/WebP, 2 MB), public `/images`, cart quote as a streamed PDF | Files on local disk for now; S3 / R2 later |
| `chapter-pagination` | `?page` + `?limit` (1–50) on product lists, `{ data, meta }` | Stable order by `id`; bad query → 400 |
| `chapter-payments` | Stripe Checkout (test mode): cart → pending order → paid; `GET /orders` | Prices always from the DB; "mark paid" only if still pending (one transaction); live keys refused |
| `chapter-rest` | CORS allowlist, REST admin paths, `:id` validation | Bad id → 400, missing row → 404; CORS never `*` |
| `chapter-websockets` | Socket.IO on the same port: `products:changed` (everyone), `order:paid` (that user's room) | HTTP to ask, socket for news; events carry ids only |
| (no tag) List APIs | Sort, filter (price, published), search (`?q=` in title/description) | Allowlisted columns; `%` / `_` escaped in `LIKE` |
| (no tag) API docs | OpenAPI 3.1 + Scalar page with Authorize (OAuth2 password form at `/auth/token`) | Docs generated from the same zod schemas, so they can't drift |
| (no tag) Schema file | `db/schema.sql` rebuilds the whole DB | Every table change goes into this file too |
| `chapter-auth-refresh` | Refresh tokens, `/auth/refresh` (rotation), logout, logout on all devices | Hash stored, not the token; reuse after a 10 s grace → revoke all; expiry checked before reuse |
| `chapter-production-ready` | Settings checked at startup, production build, Helmet, compression, request logs, `/health`, clean shutdown, `TRUST_PROXY` | Course vs market balanced (see below) |
| (in `chapter-deploy`) Gaps before going public | Security fixes (`proxy-addr` critical, `body-parser` high, `qs`), rate limits on login + sign-up, Node 22 pinned, GitHub Actions CI | Only failed logins count (10 / IP / 15 min, login + token share one count); no limit on refresh (random 256-bit token); CI builds like the host |
| `chapter-deploy` | Deploy on Railway: app + MySQL + uploads volume from GitHub; tables via `railway connect MySQL`; all flows tested online | Railway trial over Render + TiDB (real MySQL, uploads kept, no code changes); released with the gaps above |
| (no tag) Frontend support | Optional `FRONTEND_URL` (Stripe returns to the web app's `/checkout/success`, which calls the existing `GET /checkout/success`); `docs/WORKFLOW.md` shared with the FE repo (per-repo checks, public `VITE_` env files, a note to the FE on every endpoint change → it regenerates types from `/openapi.json`) | No new endpoint; unset = old behaviour; kept off Railway until the frontend was deployed (set 2026-12-03) |
| (no tag) Cart race fix | Reported by the FE agent: 3 parallel adds raised the quantity by 2. Add is now one `INSERT … ON DUPLICATE KEY UPDATE quantity = quantity + 1`; remove locks the row (`SELECT … FOR UPDATE`) in a transaction, then −1 or delete | Let the database do the math; tested with 10–15 parallel requests (10 → 10, 20 → 20, 15 removes → 5) |
| (no tag) Frontend live | FE on Cloudflare; production `CORS_ORIGIN` + `FRONTEND_URL` set to its address. Checked: API and Socket.IO allow it, other sites still refused | No code change. Stripe return to the live site not yet tested with a real payment |

## Production-ready: course vs what was done

| Topic | Course | Done here | Why |
| --- | --- | --- | --- |
| Settings | `process.env` | Same, required ones checked at startup | Fail fast with a clear message |
| Build | (not covered) | `yarn build` + `yarn start:prod` | Found a real bug: TypeORM's `*.model.ts` glob found no entities in `dist/` |
| Helmet | `helmet()` | Same; looser CSP only for `/docs`, cross-origin images | Loosen per route, keep strict defaults |
| Compression | `compression()` | Same | Proxy/CDN would do it at scale |
| Logs | morgan → file | morgan → stdout | Hosts collect stdout; files vanish on redeploy |
| HTTPS | Self-signed cert in Node | Host / proxy does HTTPS; `TRUST_PROXY` setting | TLS termination is the market norm |
| Hosting | Heroku | Railway (trial) | Heroku has no free plan; Railway keeps real MySQL and uploads with no code changes |
| Not in course | | `/health` (DB check, 503) + clean SIGTERM shutdown | Hosts health-check and stop the app on every deploy |
| Not in course | | Rate limits on login and sign-up (429) | A public login URL gets password-guessing bots within hours |
| Not in course | | Dependency audit + fixes, Node 22 pinned, GitHub CI | Critical/high advisories in packages every request uses; same Node and build as the host |

## Concepts covered (recent chapters)

- Stream big answers (PDF) instead of building them in memory.
- Money: amounts in cents for Stripe; DECIMAL for order totals; copy title/price into order lines.
- Lost updates: "read, +1 in code, write" breaks under parallel requests; do the math in SQL or lock the row.
- "Only one request wins": `UPDATE … WHERE status = 'pending'` / `revokedAt IS NULL`, then check affected rows.
- Allowlists for anything the client picks (sort columns, CORS origins).
- Short access tokens + server-side refresh tokens are how JWT logout works.
- Run the production build locally before deploying.

## Questions for my mentor

1. **Money type:** `products.price` is `DOUBLE`, orders use `DECIMAL(10,2)`. Fix now, or during the Prisma move?
2. **Tests:** automated tests were dropped to keep moving. CI now runs on every push, so tests would be one more step there. Is that a risk worth fixing before Prisma?
3. **After the Railway trial (~2026-12-31):** pay ~$5/month (Hobby), or move to Render free + TiDB (app sleeps, uploads wiped → R2 first)?
4. **Payments:** success is confirmed on the redirect (`sessions.retrieve`), no webhooks yet. Now that there's a public URL, add webhooks next?
5. **Refresh token** in the JSON body (not an HttpOnly cookie). My plan was to switch to an HttpOnly cookie before the frontend went online, but it went online first (2026-12-03): the live site keeps the refresh token in JavaScript-readable storage. How urgent is the switch?
6. **Next era:** Prisma with migrations is next. Is that the right order, or first webhooks / Docker / growing the test frontend?

## Later (parked on purpose)

Docker, JSON logs (pino) + request id, Sentry, CI-gated deploy for the backend (the frontend has it), login limits per account + shared Redis store, Stripe webhooks, R2 for uploads, HttpOnly refresh cookie, full-text search.

---

Source: `HANDOFF.md`, `docs/*-PLAN.md`, GitHub releases.
