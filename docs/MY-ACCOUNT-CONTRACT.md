# My account contract (Chapter 10)

All routes: `Authorization: Bearer <access token>` (401 no/bad token). Errors: `{ message, code }` (400 validation keeps `{ message: "Invalid body", errors }`).
User shape (never has `password`): `{ id, email, firstName, lastName, role, createdAt }`.

## PATCH /auth/me  (edit my profile)
Body (at least one field): `{ firstName?, lastName?, email?, currentPassword? }`.
- Name-only change: `currentPassword` not needed.
- `email` that differs from the current one (case-insensitive): `currentPassword` required. Same email as now = treated as no email change.
200 `{ message, data: User }`. 400 validation (empty body, bad email, missing `currentPassword` for email change -> `code: "CURRENT_PASSWORD_REQUIRED"`).
400 `WRONG_PASSWORD` (wrong `currentPassword`; never 401: the client treats 401 as an expired token). 409 `EMAIL_IN_USE` (incl. duplicate-key race). 404 `USER_NOT_FOUND` (token's user gone).
Role can't be sent here (ignored). Email change does NOT revoke tokens; the access token still carries the old email until it expires (documented limit).

## POST /auth/change-password
Body: `{ currentPassword, newPassword }` (`newPassword` 8-72 chars, must differ from current -> 400 `SAME_PASSWORD`).
Session behaviour: ALL the user's refresh tokens are revoked (every other device is logged out), then a NEW pair is issued for this device, so the caller stays logged in.
200 `{ message, data: { accessToken, refreshToken } }` (same shape as login `data`). The client must replace its stored tokens. Old access tokens on other devices work until they expire (<= JWT_EXPIRES_IN; documented limit).
400 `WRONG_PASSWORD`. 404 `USER_NOT_FOUND`. 400 validation. Rate-limited: 10 WRONG_PASSWORD answers / 15 min / user (not IP), own counter separate from login; other errors do not count; over -> 429 `TOO_MANY_ATTEMPTS`.

## DELETE /auth/me  (delete my account)
Body: `{ currentPassword }` (DELETE with JSON body).
In one transaction (user row locked, admin count checked): verify password, last-admin check, revoke all refresh tokens, delete user. Cart + refresh tokens cascade; orders are kept (`orders.userId` SET NULL, same as admin delete).
200 `{ message }`. The client must drop its tokens (the access token still decodes until it expires, but `/auth/me` etc. then give 404/401).
400 `WRONG_PASSWORD`. 409 `LAST_ADMIN_DELETE` (I am the only admin; make someone else admin first). 404 `USER_NOT_FOUND`. 400 validation.
Check order: 404, password (400), last admin (409).

## GET /orders/:id  (one of my orders)
200 `{ data: Order }` (same shape as an item of `GET /orders`, with its lines).
404 `ORDER_NOT_FOUND` when it doesn't exist OR belongs to someone else (never 403). 400 `INVALID_ID` for a non-positive-integer id (same id -> 400 rule as other routes).

## GET /orders  (my orders, now paged)
Query: `page` (>=1, default 1), `limit` (1-50, default 10); bad value -> 400 `{ message: "Invalid query", errors }`.
200 `{ data: Order[], meta: PageMeta }` newest first (`buildPageMeta`). Breaking change: previously a plain array without `meta`; `data` is still the array.

## Error codes
`WRONG_PASSWORD` (400), `CURRENT_PASSWORD_REQUIRED` (400), `SAME_PASSWORD` (400), `EMAIL_IN_USE` (409), `LAST_ADMIN_DELETE` (409), `USER_NOT_FOUND` (404), `ORDER_NOT_FOUND` (404), `INVALID_ID` (400), `TOO_MANY_ATTEMPTS` (429, also on login/signup limits).

## Schema
No table changes (orders.userId SET NULL already in place).
