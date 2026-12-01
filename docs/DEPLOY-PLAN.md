# Deployment plan (getting ready for production)

Course section 29, "Deploying our App". The course shows the classic way (dotenv, Helmet, `compression`, `morgan` to a log file, a self-signed HTTPS server, Heroku). This plan keeps what the market still does, swaps what it now does differently, and labels the rest "later". Implement in order, one step at a time.

## Course vs market vs this repo

| Topic | Course | Market today | This repo now | Plan |
| --- | --- | --- | --- | --- |
| Settings | `process.env`, set in `nodemon.json` / the host | Same idea ("12-factor": settings come from the environment). Checked **once at startup**, app refuses to start if one is missing | `.env` + `requireEnv` for JWT / Stripe / URLs. DB settings and port are not checked; port `3040` is hard-coded | Step 1 |
| Production keys | Swap Stripe test key for the live key | Separate keys per environment, stored in the host's secret settings, never in Git | Live Stripe keys are **refused on purpose** | Keep test mode (no real money in a learning app) |
| Error messages | Don't show internals to users | Same, plus a request id in logs to find the error | Done: 500 → "Internal server error", details only in the server log | Nothing new |
| Secure headers | `helmet()` | Same, one line | Missing (only `x-powered-by` is off) | Step 2 |
| Compression | `compression()` middleware | Usually the proxy / CDN does it (nginx, Cloudflare, the host). Middleware is fine for a small app | Missing | Step 3 |
| Request logs | `morgan` → `access.log` file | Logs to **stdout** (the screen); the host collects them. Files are lost on redeploy. Big apps use JSON logs (`pino`) | No request logs | Step 4 (`morgan` to stdout) |
| Health + shutdown | Not covered | `GET /health` for the host to check; close cleanly on `SIGTERM` (sent on every redeploy) | Missing | Step 5 |
| HTTPS | `openssl` self-signed cert + `https.createServer` | The **host or proxy** does HTTPS (free Let's Encrypt certs). The app speaks plain HTTP behind it | Plain HTTP | Step 6: no code, just `trust proxy` |
| Hosting | Heroku + `git push heroku` | Heroku has no free plan since 2022. Small apps: Railway, Render, Fly.io (mostly trial / paid now). Companies: Docker on AWS / GCP / Azure | Never deployed | Step 7: Railway trial |

## Steps

### 1. Settings and a production build (lectures 450, 451, 452) ✅ (2026-11-29)

- `PORT` from `.env` (default 3040; hosts set their own `PORT`).
- DB settings through `requireEnv` (today a missing `DB_NAME` only fails at the first query).
- Clean `.env.example` (it lists `STRIPE_SECRET_KEY` and `APP_URL` twice).
- **Real bug for production:** TypeORM finds entities with `models/*.model.ts`. After `tsc` the files are `.js`, so the built app would find **no** entities. Fix: list the entity classes by name (`entities: [User, Product, …]`), which works in both.
- Scripts: `yarn build` (tsc → `dist/`) and `yarn start:prod` (`NODE_ENV=production node dist/app.js`). `yarn start` stays the dev command.
- Test: `yarn build && yarn start:prod` runs; remove `DB_NAME` → refuses to start with a clear message.
- Done: `PORT`, `requireEnv` for `DB_HOST` / `DB_USER` / `DB_NAME` (`DB_PASSWORD` may be empty), entities listed in `utils/database.utils.ts`. Found while doing it: the models imported `decimalToNumber` from `database.utils`, which now imports the models (a circle); moved it to `utils/number.utils.ts`. Tested by Claude Code: build runs on `PORT=3041`, products + `/docs` answer, decimal transformers attached, empty `DB_NAME` → "DB_NAME is missing in .env".

### 2. Secure headers with Helmet (453) ✅ (2026-11-29)

- `app.use(helmet())`. It adds headers like `X-Content-Type-Options: nosniff`, `Strict-Transport-Security`, `X-Frame-Options`, and a Content-Security-Policy.
- The CSP would block the `/docs` page (it loads Scalar from jsDelivr and runs an inline script). Allow just that for `/docs`.
- Remove our `app.disable("x-powered-by")` (Helmet does it).
- Test: headers in Postman; `/docs` still works in the browser.
- Done: `helmet@8` globally; `/docs` gets `script-src 'self' https://cdn.jsdelivr.net 'unsafe-inline'`; found on the way: Helmet's `Cross-Origin-Resource-Policy: same-origin` would stop a frontend on another address from showing `/images/*`, so that path sends `cross-origin`. Tested by Claude Code in Chrome: `/docs` loads (script, `openapi.json`, Scalar fonts) and Test Request → 200. Scalar tries `eval` once; it's blocked and nothing breaks, so `'unsafe-eval'` stays off.

### 3. Compression (454) ✅ (2026-11-29)

- `app.use(compression())`. Big JSON lists and `/openapi.json` get gzipped; JPEG images are skipped (already compressed).
- Test: `Content-Encoding: gzip` on `/openapi.json`; tiny responses (under 1 KB) are left alone.
- Done: `compression@1.8` after Helmet. Measured: `/openapi.json` 35,679 → 5,183 bytes, 50 products 12,974 → 4,481; one product (346 B) and `/docs` (694 B) not compressed; WebP image not compressed; no `Accept-Encoding` → plain.

### 4. Request logging (455) ✅ (2026-11-29)

- `morgan`: `dev` format in development (short, colored), `combined` in production (standard Apache format). Both to stdout, not a file.
- Never log tokens: morgan's formats don't include the `Authorization` header or bodies. Keep it that way.
- Test: one line per request in the terminal.
- Done: `morgan@1.12` after compression. Tested by Claude Code on spare ports: dev (`tsx`, 3042) prints `GET /shop/products?limit=2 200 17.504 ms - 826`; the production build (3041) prints the `combined` line. A login sent with `Authorization: Bearer SECRET-TOKEN` and password `SECRET-PASSWORD` → neither appears in either log.

### 5. Health check and clean shutdown (not in the course) ✅ (2026-11-29)

- `GET /health` → `200 { status: "ok" }` (checks the DB with `SELECT 1`; DB down → 503).
- On `SIGTERM`: stop taking new requests, finish open ones, close Socket.IO and the DB, then exit.
- Test: `/health`; `kill -TERM <pid>` logs a clean shutdown.
- Done: `/health` in `app.ts` (skipped by morgan), shutdown on `SIGTERM` + `SIGINT` with `io.close()` (closes the HTTP server too) → `AppDataSource.destroy()`, forced exit after 10 s. OpenAPI tag "System", Postman folder "System" → "Health check". Tested by Claude Code on the built app (port 3041): 200; DB cut through a TCP relay → 503; SIGTERM with a socket connected → "server shutting down", exit 0; a slow request sent before SIGTERM still got its answer; new requests refused.

### 6. HTTPS (457, 458) ✅ (2026-11-29)

- No HTTPS code in the app: the host gives us `https://…` with a real certificate.
- `app.set("trust proxy", 1)`, so Express knows the original request was HTTPS and sees the real client IP (needed later for rate limits).
- The course's self-signed server: optional experiment only (browsers warn, Stripe and phones don't trust it).
- Done: `TRUST_PROXY` in `.env` (number of proxies, default `0`) instead of a fixed `1`, because the right value depends on where the app runs, and `1` with no proxy lets anyone fake their IP. Tested by Claude Code on the built app: a fake `X-Forwarded-For` is ignored with `0` and logged with `1`.

### 6b. Gaps before going public (not in the course)

Found by checking the app against market practice after step 6 (2026-11-29). One at a time:

1. **Dependency security fixes** ✅ (2026-11-29). `yarn npm audit --all --recursive` showed `proxy-addr` 2.0.7 (critical, IP spoofing with some `trust proxy` settings), `body-parser` 2.3.0 (high, DoS with a crafted compressed body), `qs` 6.15.3 (moderate, DoS), plus `undici` / `brace-expansion` under `node-gyp` and `nodemon`. Done: `yarn up body-parser` + `yarn up -R proxy-addr qs body-parser brace-expansion minimatch undici` → `proxy-addr` 2.0.8, `body-parser` 2.4.0 (ours and Express's), `qs` 6.17.1. Left: `minimatch` 10.2.6 (moderate) under `nodemon` 3.1.14, the latest nodemon still asks for `^10.2.1`; dev-only, never runs in production. Tested on the built app: health, login 401, bad JSON 400, zod 400, `/auth/token` form 400, lists, `X-Forwarded-For` with `TRUST_PROXY=1`, clean shutdown.
2. **Rate limits on `/auth`** ✅ (2026-11-29). `express-rate-limit@8`, `middlewares/rate-limit.middleware.ts`: `loginLimiter` (10 **failed** tries / 15 min, `skipSuccessfulRequests`, shared by `/auth/login` and `/auth/token`), `signupLimiter` (10 / hour). Refresh left without a limit (256-bit random token, can't be guessed). `draft-8` `RateLimit` headers, 429 JSON `{ message }`. OpenAPI 429 answers, Postman descriptions. Tested on the built app with `TRUST_PROXY=1` and fake IPs: 3 correct logins not counted; 6 wrong `/login` + 4 wrong `/token` → the next login (even with the right password) and the next token → 429 with `Retry-After: 899`; another IP still 200; 10 sign-ups → 201, 11th → 429. Temp users deleted.
3. **Pin the Node version** ✅ (2026-11-29): `"engines": { "node": "22.x" }` + `.nvmrc` (`22`), so the host doesn't pick its own default. Found on the way: `@types/node` was `^26` while Node 22 runs; now `^22`, `tsc` still passes. Checked: `yarn install --immutable` passes, `corepack yarn --version` → 4.12.0, build + `start:prod` → `/health` 200. On the host: make sure it uses corepack (Yarn 4), not its Yarn 1.
4. **CI check** ✅ (2026-11-30): `.github/workflows/ci.yml` (push to `main` + pull requests): `actions/checkout@v7`, `actions/setup-node@v7` with `.nvmrc`, `corepack enable`, `yarn install --immutable`, `tsc`, `yarn build`, `yarn npm audit --environment production --severity high --recursive`. Same steps pass locally. First GitHub run (46316172724) passed; its warning "Node.js 20 is deprecated" led to `@v7` of both actions (they run on Node 24).

### 7. Deploy on Railway (459, 460, 462) ✅ (2026-12-01)

**Host chosen (user, 2026-12-01): Railway, on the 30-day trial** ($5 credit, no card). After that, about $5/month (Hobby) or move to Render + TiDB (free, but sleeps and loses uploads; see "Hosting options" below). Railway was chosen because app + real MySQL + a disk for uploads live in one project, with no code changes.

Do it in the Railway dashboard, in this order:

1. **Sign up** at railway.com with GitHub (trial).
2. **New Project → Deploy from GitHub repo → `backend-concepts`.** The first deploy will crash (`DB_HOST is missing in .env`): expected, the settings come next.
3. **Add MySQL:** in the project, *+ New → Database → MySQL*. It gets its own volume for its data.
4. **App service → Settings:**
   - Build command: `yarn build`
   - Start command: `yarn start:prod` (**must change**: the default runs `yarn start`, which is nodemon for development)
   - Healthcheck path: `/health` (Railway checks it **while deploying** and only switches traffic to the new version when it answers 200; it doesn't keep checking afterwards)
   - Node 22 comes from `engines` / `.nvmrc`, Yarn 4 from `packageManager` (check the build log says so).
5. **Networking → Generate Domain** → e.g. `https://backend-concepts-production.up.railway.app`.
6. **App service → Variables** (`.env` is never uploaded; `PORT` is set by Railway, don't add it):

   | Variable | Value |
   | --- | --- |
   | `DB_HOST` | `${{MySQL.MYSQLHOST}}` |
   | `DB_PORT` | `${{MySQL.MYSQLPORT}}` |
   | `DB_USER` | `${{MySQL.MYSQLUSER}}` |
   | `DB_PASSWORD` | `${{MySQL.MYSQLPASSWORD}}` |
   | `DB_NAME` | `${{MySQL.MYSQLDATABASE}}` |
   | `JWT_SECRET` | a **new** one: `node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"` |
   | `JWT_EXPIRES_IN` / `REFRESH_TOKEN_EXPIRES_IN` | `900` / `604800` |
   | `STRIPE_SECRET_KEY` | your `sk_test_...` key (test mode stays) |
   | `APP_URL` | the domain from step 5 |
   | `CORS_ORIGIN` | `http://localhost:3000` (or your frontend's address later) |
   | `TRUST_PROXY` | `1` (Railway's proxy) |

   `${{MySQL.…}}` are Railway "reference variables": they copy the MySQL service's values over the private network (the service must be named `MySQL`).
7. **Volume for uploads:** app service → *Attach volume*, mount path `/app/uploads` (Railway runs the app from `/app`; the app writes to `uploads/products`, which multer creates). Without it, images vanish on every deploy.
8. **Create the tables** (once), from the laptop, without opening MySQL to the internet: `railway link` (pick the project + `MySQL` service), then `railway connect MySQL` (opens a `mysql>` prompt through a temporary tunnel), then at that prompt: `source db/schema.sql`. (Typing `source` in zsh instead of at `mysql>` fails harmlessly.)
9. **First admin:** sign up through the live URL (Postman), then in the MySQL service's *Data* tab (or `mysql`): `UPDATE users SET role = 'admin' WHERE email = '<you>';`
10. **Postman:** a new environment "production" with `baseUrl` = the Railway domain.
11. **Test online:** `/health`, `/docs` (Authorize), signup / login, add product + upload image, **redeploy and check the image is still there**, cart → checkout with card 4242, Socket.IO on the same URL, logs in the Railway *Logs* tab (morgan lines).
12. **Watch the trial:** *Usage* tab. Before the 30 days end, decide: Hobby ($5/month), move to Render + TiDB, or delete the project.

Not done online: `yarn seed` (it downloads images to the machine it runs on, not the Railway volume). Add a few products by hand instead.

Done (2026-12-01): live at https://backend-concepts-production.up.railway.app (project "eloquent-friendship", service `backend-concepts`, database service `MySQL`, volume at `/app/uploads`). Railpack built it with Node 22 from `engines`. Checked by Claude Code: `/health` 200 `{"status":"ok"}`, `/docs` 200, unknown path 404, gzip and HSTS headers present. Checked by the user: tables created, admin user, products added by hand with images, image still there after a redeploy, checkout with 4242 → back on the Railway URL → order `paid`, morgan lines with the real IP in the Railway logs. Socket.IO in Postman (user): `products:changed` in both tabs, `order:paid` only in the logged-in tab, bad token refused. Claude Code also checked the raw handshake (polling + WebSocket upgrade through Railway's proxy). Tip: Socket.IO traffic doesn't appear in morgan's logs (Socket.IO answers before Express); use `railway logs --http` to see it.

Problems on the way: the first deploy ran `yarn start` (nodemon) and crashed with `DB_HOST is missing in .env` while the dashboard still said "Online" → set Start command `yarn start:prod` and the variables, then redeploy. `MYSQL_PUBLIC_URL` didn't exist (public access off) → used `railway connect MySQL` instead of turning it on.

Code changes needed: none, so no `chapter-deploy` tag (README "Production" notes instead).

### Hosting options (compared 2026-11-29 / 12-01, mostly blogs; check before signing up)

| Option | Free? | App | MySQL | Uploads kept | Always on |
| --- | --- | --- | --- | --- | --- |
| **Railway** (chosen) | 30-day trial, then ~$5/month | ✅ | Real MySQL, same project | ✅ volume | ✅ |
| Laptop + Cloudflare quick tunnel | ✅ | your laptop | local | ✅ | ❌ laptop must be on |
| Render free + TiDB Cloud Starter | ✅ | ✅ (sleeps after 15 min) | MySQL-compatible, TLS → needs `DB_SSL` | ❌ wiped | ❌ |
| Oracle Always Free VM | ✅ (card) | you install everything | you install it | ✅ | ✅ |
| Fly.io, Heroku | trial / paid | | | | |

Not available for free: Aiven MySQL (closed to new free services 2026-11-06). Cloudflare Workers can't run this app as is; Cloudflare R2 is the later fix for uploads anywhere.

## Decisions

- **Settings come from the environment.** `.env` is only for your laptop; it is git-ignored and never uploaded.
- **Test mode only for Stripe**, also online.
- **The host does HTTPS**, not our code.
- **Logs go to stdout.** The host keeps them; files on a server disk disappear.

## After each step

- `npx tsc --noEmit -p .`, then hand-test.
- README (new "Production" section), CHANGELOG, LEARNING in the same commit.

## Later

- Docker image (`Dockerfile`), so the app runs the same everywhere.
- Validate all settings with one zod schema (`config.ts`).
- JSON logs with `pino` + a request id; error tracking (Sentry).
- Rate limiting on `/auth/*` (`express-rate-limit`).
- CI/CD: build and deploy on every push to `main`.
- Stripe webhooks (need a public URL, so they fit after this chapter).
