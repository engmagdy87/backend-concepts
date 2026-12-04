# Admin users contract

All routes: `Authorization: Bearer <admin token>` (401 no/bad token, 403 not admin). Errors: `{ message, code }`.
User shape (never has `password`): `{ id, email, firstName, lastName, role: "customer"|"admin", createdAt }`.

## GET /admin/users
Query (all optional; bad value -> 400):
- `page` (>=1, default 1), `limit` (1-50, default 10) - same as other lists.
- `search`: trimmed; empty/whitespace = no filter; max 100 chars; case-insensitive substring of firstName, lastName, email (LIKE, `%`/`_` escaped).
- `role`: `customer|admin`.
- `sort`: `id|email|firstName|lastName|role|createdAt` (default `id`); `order`: `asc|desc` (default `asc`); ties by `id ASC`.
Response 200: `{ data: User[], meta: PageMeta }` (same `PageMeta`/`buildPageMeta` as `/admin/orders`; `meta.totalItems` = total matching filters).

## POST /admin/users
Body: `{ email, password, firstName, lastName, role? }` (role default `customer`). 201 `{ message, data: User }`. 409 `EMAIL_IN_USE`, 400.

## GET /admin/users/:id
200 `{ data: User }`. 404 `USER_NOT_FOUND`.

## PUT /admin/users/:id  (replaces current PUT; edits profile)
Body: `{ email, firstName, lastName, password? }`. `password` optional (8-72 chars); omitted = hash unchanged. `role` in the body is ignored (use the role endpoint).
200 `{ message, data: User }`. 404 user missing, 409 `EMAIL_IN_USE`, 400 validation.
If `password` is sent, ALL the user's refresh tokens are revoked (logs out every device). Access tokens expire on their own (<= JWT_EXPIRES_IN); not revocable (documented limit).
Same session invalidation when an admin changes their own password.

## PATCH /admin/users/:id/role
Body: `{ role: "customer"|"admin" }`. 200 `{ message, data: User }`. 404 missing. Same role as now -> 200, no change.

## DELETE /admin/users/:id
200 `{ message }`. 404 missing. (Orders are kept: `orders.userId` is SET NULL.)

## Safety rules (checked in this order, after 404)
| Rule | Endpoint | Status | code |
|---|---|---|---|
| Admin cannot delete themselves | DELETE | 409 | `CANNOT_DELETE_SELF` |
| Admin cannot change their own role | PATCH role | 409 | `CANNOT_CHANGE_OWN_ROLE` |
| Last admin cannot be deleted | DELETE | 409 | `LAST_ADMIN_DELETE` |
| Last admin cannot be demoted | PATCH role | 409 | `LAST_ADMIN_DEMOTE` |
(The last-admin rules are a backstop: self rules fire first, so they only hit if the token's user no longer exists/other admin race. The count + change run in one transaction with the admin rows locked, so two admins cannot demote each other at once.)

## Other codes
`EMAIL_IN_USE` (409), `VALIDATION_ERROR` (400, existing shape kept), `USER_NOT_FOUND` (404). Existing responses without `code` stay as they are; new `code` is added to the 404/409 of these routes.

## Schema
No table changes. Optional index for search/sort speed (later): none required.
