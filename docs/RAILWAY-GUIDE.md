# Deploy on Railway — step by step

How this app was put online on 2026-12-01 (Railway trial), in order, with the problems met on the way. Live: https://backend-concepts-production.up.railway.app

Background and decisions: [`DEPLOY-PLAN.md`](DEPLOY-PLAN.md) → step 7.

## Before you start

- The code is on GitHub, and `package.json` has `build`, `start:prod` and `engines: node 22.x`.
- The production build works on your laptop: `yarn build`, then `yarn start:prod`.
- The Railway CLI is installed on your laptop: `brew install railway`, then `railway login`.

---

## Step 1: Create an account

1. Go to **railway.com** and sign up with **GitHub**.
2. You get the **30-day trial** ($5 credit, no card).

## Step 2: Create the project from GitHub

1. **New Project → Deploy from GitHub repo** → pick `backend-concepts`.
2. Railway starts building right away.

⚠️ **The first deploy will crash, and that's expected.** The log says `DB_HOST is missing in .env`, because there are no settings yet. The dashboard may still say **"Online"**: don't trust it, open **View logs**.

## Step 3: Add the database

1. In the project: **+ New → Database → MySQL**.
2. Keep the name **`MySQL`**. The variables in step 5 refer to it by that name.
3. Now there are two boxes: your app (`backend-concepts`) and `MySQL`.

## Step 4: App settings (click the app box → Settings)

| Setting | Value | Why |
| --- | --- | --- |
| Build command | `yarn build` | Compiles TypeScript into `dist/` |
| Start command | `yarn start:prod` | **Must change.** The default runs `yarn start`, which is nodemon, a development tool |
| Healthcheck path | `/health` | Railway switches to the new version only once it answers 200 |

Then **Networking → Generate Domain**, which gives an address like `https://backend-concepts-production.up.railway.app`.

## Step 5: Variables (app box → Variables → Raw Editor)

Your `.env` file is **never uploaded**, so the settings go here. Paste this and fill in the real values:

```
DB_HOST=${{MySQL.MYSQLHOST}}
DB_PORT=${{MySQL.MYSQLPORT}}
DB_USER=${{MySQL.MYSQLUSER}}
DB_PASSWORD=${{MySQL.MYSQLPASSWORD}}
DB_NAME=${{MySQL.MYSQLDATABASE}}
JWT_SECRET=<a NEW long random string>
JWT_EXPIRES_IN=900
REFRESH_TOKEN_EXPIRES_IN=604800
STRIPE_SECRET_KEY=sk_test_...
APP_URL=https://backend-concepts-production.up.railway.app
CORS_ORIGIN=http://localhost:3000
TRUST_PROXY=1
```

- **`${{MySQL.…}}`** copies the values from the MySQL box, so you never type the database password.
- **No `localhost` for the database.** Inside Railway, the database lives at `mysql.railway.internal`, and the references fill that in.
- **`JWT_SECRET` must be new:** `node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"`. Tokens from your laptop won't work online, and that's expected.
- **`TRUST_PROXY=1`** makes the logs show the visitor's real IP instead of Railway's proxy.
- **Don't add `PORT`.** Railway sets it.

Click **Deploy** to apply the changes.

## Step 6: Volume for uploaded images

1. App box → ⋮ (or right-click) → **Attach volume**.
2. Mount path: **`/app/uploads`**.

Without it, every deploy throws away the uploaded product images.

## Step 7: Create the tables (once, from your laptop)

The database stays private. Use a temporary tunnel instead of public access:

```bash
cd ~/Learning/backend-concepts/server
railway link            # pick the project, then the MySQL service
railway connect MySQL   # opens a mysql> prompt
```

Then type this **at the `mysql>` prompt**, not in zsh:

```sql
source db/schema.sql;
SHOW TABLES;            -- you should see 7 tables
exit
```

⚠️ Typing `source db/schema.sql` in zsh fails, but it does no harm.

## Step 8: Make yourself admin

1. In Postman, sign up on the live URL: `POST https://…railway.app/auth/signup`.
2. Run `railway connect MySQL` again, then:
   ```sql
   UPDATE users SET role = 'admin' WHERE email = 'you@example.com';
   ```
3. Log in again, so the new token carries the admin role.

## Step 9: Add products

`yarn seed` isn't used online: it saves images to the machine it runs on, not to Railway. Instead:

1. `POST /admin/products` with your admin token.
2. `POST /admin/products/:id/image` with a file (JPEG / PNG / WebP, up to 2 MB).

## Step 10: Test everything online

| Test | Expected result |
| --- | --- |
| Open `/health` | `{"status":"ok"}` |
| Open `/docs` | The API docs page; Authorize works |
| Upload an image, **Redeploy**, reload the image | The image is still there (the volume works) |
| Cart → `POST /checkout` → pay with **4242 4242 4242 4242** | Stripe sends you back to the Railway URL; `GET /orders` shows `paid` |
| Railway → Deployments → **View logs** | One line per request, with your real IP |
| Postman Socket.IO tab on the `https://…railway.app` URL | `products:changed` in all tabs, `order:paid` only for that user, bad token refused |

⚠️ **For Socket.IO, check the URL has no space before `https`.** A space gives "Unhandled error" in Postman.

💡 Socket.IO requests don't appear in the normal logs, because Socket.IO answers before Express. To see them, run `railway logs --http`.

## Step 11: After going live

- **Every push to `main`** triggers a redeploy (Railway's default). GitHub CI checks the same push.
- **Watch the Usage tab.** The trial ends after 30 days. Then:
  - pay for Hobby (about $5/month);
  - or move to Render + TiDB (free, but the app sleeps and uploads are wiped);
  - or delete the project.

---

## The problems we hit

| Problem | Cause | Fix |
| --- | --- | --- |
| Crash: `DB_HOST is missing in .env`, while the dashboard says "Online" | Default start command (nodemon) and no variables | Start command `yarn start:prod`, add the variables, redeploy |
| No `MYSQL_PUBLIC_URL` | Public access is off (good) | Use `railway connect MySQL` |
| `source` error in the terminal | Typed in zsh instead of at `mysql>` | Run `railway connect MySQL` first |
| Postman Socket.IO "Unhandled error" | A space before `https` in the URL | Remove the space |
