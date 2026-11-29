# Refresh tokens + logout plan

The professional way to log out with JWTs: **short access tokens + refresh tokens stored on the server**. Logout revokes the refresh token, so no new access tokens can be made. Not from the course; parked in `docs/AUTH-PLAN.md` → "Nice later" (logout, refresh). Implement in order, one step at a time.

## How it works

```
login    → accessToken  (JWT, 15 min, checked by signature only — as today)
         + refreshToken (random text, 7 days, stored in MySQL as a hash)

access token expired (401 after 15 min)
         → POST /auth/refresh { refreshToken }   (refresh token still valid)
         → new accessToken + NEW refreshToken (the old one is revoked: "rotation")
refresh token expired too (7 days, or after logout)
         → /auth/refresh answers 401 → log in again with email + password

logout   → POST /auth/logout { refreshToken } → that refresh token is revoked
logout-all → POST /auth/logout-all (logged in) → all of my refresh tokens are revoked
```

The access token is **not** revoked by logout: it keeps working for its last minutes (at most 15). That window is accepted on purpose; it's why access tokens are short.

## Decisions

| Piece | Choice | Why |
| --- | --- | --- |
| Refresh token | Random 32 bytes (`crypto.randomBytes`, base64url), **not a JWT** | The server looks it up anyway, so it needs no signature or payload; nothing to decode or leak |
| Stored as | **SHA-256 hash** (`tokenHash`), never the token itself | A leaked database copy can't be used to log in. A fast hash is fine here (unlike passwords): the token is long and random, nobody can guess it |
| Lifetime | `REFRESH_TOKEN_EXPIRES_IN` in `.env`, seconds (e.g. `604800` = 7 days) | Same style as `JWT_EXPIRES_IN` |
| Where the client sends it | JSON body `{ refreshToken }` | Same as the rest of the API (Bearer header, Postman, no cookies). An `HttpOnly` cookie is safer in browsers but needs CSRF care → **later** |
| Rotation | Every `/auth/refresh` revokes the used token and returns a new one | A stolen refresh token stops working as soon as the real user refreshes |
| Reuse detection | A **revoked** token used again → revoke **all** of that user's refresh tokens, 401 | It means someone has an old copy (stolen). Everyone logs in again |
| Grace period | Reused **within 10 s** of being revoked → just 401, no revoke-all (`REUSE_GRACE_MS`) | Found in testing: two tabs / a retry refreshing at once made the losers look like thieves and logged the winner out too. Auth0 "reuse interval", Okta "grace period" |
| Expired token used | 401, and `revokedAt` is set (if still null). Expiry is checked **before** the reuse check | The table shows it's dead (user's request, 2026-11-29). Checked first so an expired token, harmless even if stolen, never sets off the theft alarm and never logs out other devices |
| Two refreshes at once | `UPDATE … SET revokedAt = NOW() WHERE id = ? AND revokedAt IS NULL` and check "1 row changed" | Only one request can win, like marking an order paid. No double tokens |
| Logout answer | **204**, also for an unknown or already revoked token | Logout should always "work" and never tell a caller whether a token exists |
| Logout needs an access token? | `/auth/logout`: no (the refresh token is the proof). `/auth/logout-all`: yes (`requireAuth`) | Logout must still work after the access token expired |
| `/auth/token` (docs Authorize) | Also returns `refresh_token` | Standard OAuth2 answer; harmless |
| Old rows | Expired / revoked rows stay for now. An expired token that is never sent again keeps `revokedAt = NULL`, so "usable" = `revokedAt IS NULL AND expiresAt > NOW()` | Cleanup job (mark or delete expired rows) → later |

## Plan (do in order)

### 1. Table + model ✅ (2026-11-29)

- [ ] SQL (the user runs it; also added to `db/schema.sql`):
  ```sql
  CREATE TABLE refresh_tokens (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    userId INT UNSIGNED NOT NULL,
    tokenHash CHAR(64) NOT NULL,
    expiresAt DATETIME NOT NULL,
    revokedAt DATETIME NULL,
    createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_refresh_tokens_hash UNIQUE (tokenHash),
    CONSTRAINT fk_refresh_tokens_user FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE
  );
  ```
- [ ] `models/refresh-token.model.ts` (TypeORM entity), `REFRESH_TOKEN_EXPIRES_IN` in `.env` / `.env.example` (checked at startup like `JWT_EXPIRES_IN`).

### 2. Login returns both tokens ✅ (2026-11-29)

- [ ] `POST /auth/login` → `data: { accessToken, refreshToken }` (adds a field; old clients still work).
- [ ] `POST /auth/token` → also `refresh_token`.
- Test: login twice → two rows; the raw token is not in the table (only its hash).

### 3. `POST /auth/refresh` (rotation + reuse detection) ✅ (2026-11-29)

- [ ] Body `{ refreshToken }` (zod). Valid → new pair; the old row gets `revokedAt`.
- [ ] Unknown, expired → **401**. Already revoked → revoke all of the user's tokens, **401**.
- Test: refresh works once; the same token again → 401 and the new token stops working too (reuse); expired token → 401; two refreshes at the same moment → one 200, one 401.
- Done: `consumeRefreshToken` + `revokeAllRefreshTokens` (`services/refresh-token.service.ts`), `refreshService` (re-reads the user, so a changed role counts), one 401 message for every failure. Tested: rotation; retry within 10 s → 401 only; old token after the grace → all devices out; expired; unknown; 5 parallel → one 200 and the winner keeps working.

### 4. `POST /auth/logout` ✅ (2026-11-29)

- [ ] Body `{ refreshToken }` → revoke it → **204**. Unknown or revoked → still 204.
- Test: logout → refresh with that token → 401; the access token still works until it expires (expected).
- Done: `revokeRefreshToken` (one `UPDATE … WHERE tokenHash = ? AND revokedAt IS NULL`), controller sends 204 with no body. Tested with two devices: A logged out → A refresh 401, A access token still 200, B unaffected; repeat / unknown → 204; missing → 400.
- Note: using a logged-out token again after the 10 s grace counts as reuse (theft) and logs out the other devices too. Clients must delete both tokens on logout.

### 5. `POST /auth/logout-all` ✅ (2026-11-29)

- [ ] `requireAuth` → revoke every refresh token of `req.user` → **204**.
- Test: log in twice (two "devices"), logout-all → both refresh tokens → 401.
- Done: `logoutAll` controller reuses `revokeAllRefreshTokens(req.user.userId)`. Tested with two users: user 1 (2 devices) logout-all → 204, both refresh → 401, access token still 200 until it expires; user 2 untouched (200); no / bad token → 401.

### 6. Postman, API docs, docs ✅ (2026-11-29)

- [ ] Postman: Login saves `refreshToken` too; new requests Refresh, Logout, Logout all devices (+ "→ 401" examples); cloud sync (with OK).
- [ ] `openapi/document.ts`: the three endpoints, login/token responses.
- [ ] README (Auth), CHANGELOG, LEARNING, AUTH-PLAN (logout + refresh → done), HANDOFF.

## Later

- Refresh token in an `HttpOnly` cookie (+ CSRF protection) once there's a browser frontend.
- **Cleanup of old rows** (skipped by the user 2026-11-29, discussed): each login and each refresh (~every 15 min while active) adds a row, so the table grows forever. Any row with `expiresAt` in the past is safe to delete (expired → 401 either way, and theft detection only matters inside the 7 days): `DELETE FROM refresh_tokens WHERE expiresAt < NOW()`. Suggested: an hourly timer in the app (`setInterval` from `app.ts`), plus `CREATE INDEX idx_refresh_tokens_expires ON refresh_tokens (expiresAt);` so the DELETE doesn't scan the whole table. Show `EXPLAIN` before/after (`type: ALL` → `range`) as a first lesson on indexes.
- "Log out everywhere" on password change (calls the same revoke-all).
- Close open Socket.IO connections on logout.
- Redis for the token store when there are many servers.
