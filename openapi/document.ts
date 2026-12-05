import { z } from "zod";
import { createDocument, type ZodOpenApiResponseObject } from "zod-openapi";
import { productSchema } from "../schemas/product.schema";
import { productListFields } from "../schemas/product-list.schema";
import {
  adminUpdateUserSchema,
  roleBodySchema,
  userListSchema,
  addUserSchema,
  loginSchema,
  tokenRequestSchema,
  refreshTokenSchema,
  updateMeSchema,
  changePasswordSchema,
  deleteMeSchema,
} from "../schemas/user.schema";
import { paginationSchema } from "../schemas/pagination.schema";
import { cartItemSchema } from "../schemas/cart.schema";
import { orderListSchema } from "../schemas/order-list.schema";
import {
  messageSchema,
  validationErrorSchema,
  productResponseSchema,
  pageMetaSchema,
  userResponseSchema,
  cartItemResponseSchema,
  orderResponseSchema,
  adminOrderResponseSchema,
  orderStatsSchema,
} from "./schemas";

/**
 * The OpenAPI document: a machine-readable description of every endpoint.
 * Served as JSON at `GET /openapi.json` and drawn as a web page by Scalar at
 * `GET /docs` (see app.ts).
 *
 * Request bodies and list options use the same zod schemas as the routes,
 * so the docs can't drift from what the API actually checks.
 * When you add or change an endpoint, add or change it here too.
 */

// ---- Small helpers, so each endpoint below stays short ----

/** A JSON response with a body. */
function json(description: string, schema: z.ZodType): ZodOpenApiResponseObject {
  return { description, content: { "application/json": { schema } } };
}

/** A `{ message }` response (most errors, and some successes). */
const message = (description: string) => json(description, messageSchema);

/** `{ message, data }` */
const withData = (description: string, data: z.ZodType) =>
  json(description, z.object({ message: z.string(), data }));

/** `{ data }` */
const dataOnly = (description: string, data: z.ZodType) =>
  json(description, z.object({ data }));

const invalidBody = json("Invalid body (zod)", validationErrorSchema);
const invalidQuery = json("Invalid query (zod)", validationErrorSchema);
/** `{ message, code }` for the admin user rules (one documented code each). */
const coded = (description: string, code: string) =>
  json(description, z.object({ message: z.string(), code: z.literal(code) }));

const userNotFound = coded("User not found (`USER_NOT_FOUND`)", "USER_NOT_FOUND");
const badId = message("id is not a positive whole number");
const unauthorized = message("No token, or an invalid or expired one");
const forbidden = message("Logged in, but not an admin");
const tooManyLogins = message("More than 10 failed logins from your IP in 15 minutes (shared with /auth/token). Wait for `Retry-After` seconds");

/**
 * A login token is needed. Two ways to give one (see `components.securitySchemes`):
 * `login` (Authorize button: email + password, the token is filled in for you)
 * or `bearerAuth` (paste a token from Log in yourself).
 */
const loggedIn: Record<string, string[]>[] = [{ login: [] }, { bearerAuth: [] }];

const idParam = {
  path: z.object({
    id: z.number().int().positive().meta({ description: "A positive whole number", example: 31 }),
  }),
};

const productList = json(
  "One page of products",
  z.object({ data: z.array(productResponseSchema), meta: pageMetaSchema }),
);

const listDescription = `All options are optional and work together, in this order:
filter + search (WHERE) → sort (ORDER BY) → page (LIMIT / OFFSET).

- **Page:** \`page\` (≥ 1, default 1), \`limit\` (1–50, default 10). A page after the last one → 200 with \`data: []\`.
- **Sort:** \`sort\` = \`id\` | \`price\` | \`title\` (default \`id\`), \`order\` = \`asc\` | \`desc\`. Ties are ordered by \`id\`.
- **Filter:** \`minPrice\`, \`maxPrice\` (both ends included).
- **Search:** \`q\` matches title **or** description, any case.

\`meta.totalItems\` counts only the matching products.`;

const imageUpload = z.object({
  image: z.string().meta({
    description: "JPEG, PNG or WebP, up to 2 MB",
    override: { type: "string", format: "binary" },
  }),
});

// ---- The document ----

/**
 * zod's `.int()` adds "between -9007199254740991 and 9007199254740991"
 * (`Number.MAX_SAFE_INTEGER`, the biggest whole number JavaScript stores
 * exactly). True, but noise in docs, so drop those two limits everywhere.
 * Only the docs change; the real checks stay the same.
 */
function hideSafeIntegerLimits({ jsonSchema }: { jsonSchema: { minimum?: unknown; maximum?: unknown } }) {
  if (jsonSchema.maximum === Number.MAX_SAFE_INTEGER) delete jsonSchema.maximum;
  if (jsonSchema.minimum === Number.MIN_SAFE_INTEGER) delete jsonSchema.minimum;
}

export const openApiDocument = createDocument({
  openapi: "3.1.0",
  info: {
    title: "backend-concepts API",
    version: "1.0.0",
    description: `Express + TypeScript learning project: a small shop.

- **Shop**: published products, public.
- **Auth**: sign up, log in (returns an access token for 15 min and a refresh token for 7 days), refresh, log out, \`/auth/me\`.
- **Cart, Checkout, Orders**: need a login token.
- **Admin**: needs an **admin** token.

**Logging in here:** under **Authentication**, pick **login**, type your email and password, and click **Authorize**. Every locked endpoint then sends the token. It lasts 15 minutes; click Authorize again after that (or use *Refresh tokens* with the refresh token from *Log in*). (Or pick **bearerAuth** and paste a token from *Log in*.)

Live updates (Socket.IO on the same port: \`products:changed\`, \`order:paid\`) are not part of this page; see the README.`,
  },
  servers: [{ url: "http://localhost:3040", description: "Local" }],
  tags: [
    { name: "Shop", description: "Published products. No login." },
    { name: "Auth", description: "Accounts and tokens." },
    { name: "Cart", description: "Your cart. Login needed." },
    { name: "Checkout", description: "Pay with Stripe (test mode). Card 4242 4242 4242 4242." },
    { name: "Orders", description: "Your orders. Login needed." },
    { name: "Admin: products", description: "All products, drafts included. Admin token needed." },
    { name: "Admin: users", description: "Manage users. Admin token needed." },
    { name: "Admin: orders", description: "Every user's orders and the dashboard numbers. Admin token needed." },
    { name: "System", description: "For hosts and monitors. No login." },
  ],
  components: {
    securitySchemes: {
      // The Authorize button: Scalar sends email + password to /auth/token
      // and uses the `access_token` it gets back on every locked endpoint.
      login: {
        type: "oauth2",
        description: "Your email and password. Scalar gets the token from `/auth/token`.",
        flows: { password: { tokenUrl: "/auth/token", scopes: {} } },
      },
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
        description: "The `accessToken` from Log in.",
      },
    },
  },
  paths: {
    // ---------------- System ----------------
    "/health": {
      get: {
        tags: ["System"],
        summary: "Health check",
        description: "Is the app running and can it reach the database? Hosts and uptime monitors call this every few seconds. Not in the request log.",
        responses: {
          "200": json("Running, database answers", z.object({ status: z.literal("ok") })),
          "503": json("Running, but the database doesn't answer", z.object({ status: z.literal("error") })),
        },
      },
    },
    // ---------------- Shop ----------------
    "/shop/products": {
      get: {
        tags: ["Shop"],
        summary: "List published products",
        description: listDescription,
        requestParams: { query: productListFields.omit({ isPublished: true }) },
        responses: { "200": productList, "400": invalidQuery },
      },
    },
    "/shop/products/{id}": {
      get: {
        tags: ["Shop"],
        summary: "Get a published product",
        requestParams: idParam,
        responses: {
          "200": dataOnly("The product", productResponseSchema),
          "400": badId,
          "404": message("No such product, or it's a draft"),
        },
      },
    },

    // ---------------- Auth ----------------
    "/auth/signup": {
      post: {
        tags: ["Auth"],
        summary: "Sign up",
        description: "New accounts are always `customer`. A `role` in the body is dropped. Limit: 10 sign-ups per IP per hour.",
        requestBody: { content: { "application/json": { schema: adminUpdateUserSchema } } },
        responses: {
          "201": withData("Signed up", userResponseSchema),
          "400": invalidBody,
          "409": coded("Email already exists (`EMAIL_IN_USE`)", "EMAIL_IN_USE"),
          "429": message("More than 10 sign-ups from your IP in an hour. Wait for `Retry-After` seconds"),
        },
      },
    },
    "/auth/login": {
      post: {
        tags: ["Auth"],
        summary: "Log in",
        description:
          "Returns two tokens. `accessToken` (JWT, 15 min): send it as `Authorization: Bearer <accessToken>`. `refreshToken` (7 days): keep it, and use it to get a new pair from *Refresh* when the access token expires, and to log out. Each login is a separate \"device\". Limit: 10 failed logins per IP per 15 minutes (successful ones don't count).",
        requestBody: { content: { "application/json": { schema: loginSchema } } },
        responses: {
          "200": withData(
            "Logged in",
            z.object({
              accessToken: z.string().meta({ description: "JWT, 15 minutes" }),
              refreshToken: z.string().meta({ description: "Random text, 7 days. Keep it secret." }),
            }),
          ),
          "400": invalidBody,
          "401": message("Invalid email or password"),
          "429": tooManyLogins,
        },
      },
    },
    "/auth/token": {
      post: {
        tags: ["Auth"],
        summary: "Log in (OAuth2 form, for docs tools)",
        description:
          "The same login as *Log in*, in the standard OAuth2 \"password\" format that docs pages use for their Authorize button: a form with `username` (your email) and `password`, and `access_token` at the top level of the answer. Apps can keep using *Log in*.",
        requestBody: { content: { "application/x-www-form-urlencoded": { schema: tokenRequestSchema } } },
        responses: {
          "200": json(
            "Logged in",
            z.object({
              access_token: z.string(),
              token_type: z.literal("bearer"),
              expires_in: z.number().int().meta({ description: "Seconds until the access token expires" }),
              refresh_token: z.string().meta({ description: "Same as `refreshToken` from Log in" }),
            }),
          ),
          "400": json(
            "Wrong email or password (`invalid_grant`), or a bad form (`Invalid body`)",
            z.union([z.object({ error: z.string(), error_description: z.string() }), validationErrorSchema]),
          ),
          "429": tooManyLogins,
        },
      },
    },
    "/auth/refresh": {
      post: {
        tags: ["Auth"],
        summary: "Refresh tokens",
        description:
          "When the access token has expired (401), send the refresh token to get a **new pair**. The refresh token you sent stops working (rotation): always keep the newest one. Sending an already-used refresh token again logs that user out on every device. No access token needed.",
        requestBody: { content: { "application/json": { schema: refreshTokenSchema } } },
        responses: {
          "200": withData(
            "Tokens refreshed",
            z.object({ accessToken: z.string(), refreshToken: z.string() }),
          ),
          "400": invalidBody,
          "401": message("Invalid or expired refresh token (unknown, expired, or already used) → log in again"),
        },
      },
    },
    "/auth/logout": {
      post: {
        tags: ["Auth"],
        summary: "Log out (this device)",
        description:
          "Revokes this refresh token, so no new access tokens can be made with it. Then delete both tokens on the client. The access token itself keeps working until it expires (at most 15 minutes). Always 204, also for an unknown or already used token. No access token needed.",
        requestBody: { content: { "application/json": { schema: refreshTokenSchema } } },
        responses: {
          "204": { description: "Logged out (no body)" },
          "400": invalidBody,
        },
      },
    },
    "/auth/logout-all": {
      post: {
        tags: ["Auth"],
        summary: "Log out all devices",
        description:
          "Revokes every refresh token of the logged-in user, so no device can get a new access token. Access tokens already handed out keep working until they expire (at most 15 minutes). Needs a valid access token. No body.",
        security: loggedIn,
        responses: {
          "204": { description: "All devices logged out (no body)" },
          "401": unauthorized,
        },
      },
    },
    "/auth/me": {
      get: {
        tags: ["Auth"],
        summary: "Who am I",
        security: loggedIn,
        responses: {
          "200": dataOnly("Your user", userResponseSchema),
          "401": unauthorized,
          "404": message("User no longer exists"),
        },
      },
      patch: {
        tags: ["Auth"],
        summary: "Edit my profile",
        description:
          "Send only what changes (at least one of `firstName`, `lastName`, `email`). Changing the **email** also needs `currentPassword`; name-only changes don't. Tokens are not revoked (the access token keeps the old email until it expires).",
        security: loggedIn,
        requestBody: { content: { "application/json": { schema: updateMeSchema } } },
        responses: {
          "200": withData("Profile updated", userResponseSchema),
          "400": json(
            "Invalid body (zod), or `code`: `CURRENT_PASSWORD_REQUIRED` (email change without it), `WRONG_PASSWORD`. Never 401: a 401 means an expired token",
            z.object({ message: z.string(), code: z.enum(["CURRENT_PASSWORD_REQUIRED", "WRONG_PASSWORD"]).optional(), errors: z.record(z.string(), z.array(z.string())).optional() }),
          ),
          "401": unauthorized,
          "404": userNotFound,
          "409": coded("Email already in use (`EMAIL_IN_USE`)", "EMAIL_IN_USE"),
          "429": tooManyLogins,
        },
      },
      delete: {
        tags: ["Auth"],
        summary: "Delete my account",
        description:
          "Needs `currentPassword` in the JSON body. Deletes the user, their cart and all refresh tokens. Their orders stay (`userId` becomes null). The only admin can't delete themselves (409 `LAST_ADMIN_DELETE`). The client must drop its tokens.",
        security: loggedIn,
        requestBody: { content: { "application/json": { schema: deleteMeSchema } } },
        responses: {
          "200": message("Account deleted"),
          "400": json(
            "Invalid body (zod), or `code` `WRONG_PASSWORD`",
            z.object({ message: z.string(), code: z.literal("WRONG_PASSWORD").optional(), errors: z.record(z.string(), z.array(z.string())).optional() }),
          ),
          "401": unauthorized,
          "404": userNotFound,
          "409": coded("You are the only admin (`LAST_ADMIN_DELETE`)", "LAST_ADMIN_DELETE"),
          "429": tooManyLogins,
        },
      },
    },
    "/auth/change-password": {
      post: {
        tags: ["Auth"],
        summary: "Change my password",
        description:
          "All refresh tokens are revoked (every other device is logged out), and **this device gets a new token pair**, so it stays logged in: replace the stored tokens. Other devices' access tokens work until they expire (at most 15 minutes).",
        security: loggedIn,
        requestBody: { content: { "application/json": { schema: changePasswordSchema } } },
        responses: {
          "200": withData("Password changed. New tokens for this device", z.object({ accessToken: z.string(), refreshToken: z.string() })),
          "400": json(
            "Invalid body (zod), or `code`: `WRONG_PASSWORD`, `SAME_PASSWORD`",
            z.object({ message: z.string(), code: z.enum(["WRONG_PASSWORD", "SAME_PASSWORD"]).optional(), errors: z.record(z.string(), z.array(z.string())).optional() }),
          ),
          "401": unauthorized,
          "404": userNotFound,
          "429": tooManyLogins,
        },
      },
    },

    // ---------------- Cart ----------------
    "/cart": {
      get: {
        tags: ["Cart"],
        summary: "Get my cart",
        security: loggedIn,
        responses: {
          "200": dataOnly(
            "Cart items (empty list if none). Lines whose product was hidden later stay, with `product.isPublished: false`; checkout is refused (409) until they are removed.",
            z.array(cartItemResponseSchema),
          ),
          "401": unauthorized,
        },
      },
      delete: {
        tags: ["Cart"],
        summary: "Clear my cart",
        security: loggedIn,
        responses: {
          "200": withData("Cart cleared", z.array(cartItemResponseSchema)),
          "401": unauthorized,
        },
      },
    },
    "/cart/items": {
      post: {
        tags: ["Cart"],
        summary: "Add one unit",
        description: "Adds 1 of this product. Send it again to add more. Refused (404) for a hidden product, also when it's already in the cart.",
        security: loggedIn,
        requestBody: { content: { "application/json": { schema: cartItemSchema } } },
        responses: {
          "201": withData("Product added to cart", z.array(cartItemResponseSchema)),
          "400": invalidBody,
          "401": unauthorized,
          "404": message("Product not found or not published"),
        },
      },
      delete: {
        tags: ["Cart"],
        summary: "Remove one unit",
        description: "Removes 1 of this product; the line goes away at 0.",
        security: loggedIn,
        requestBody: { content: { "application/json": { schema: cartItemSchema } } },
        responses: {
          "200": withData("Product removed from cart", z.array(cartItemResponseSchema)),
          "400": invalidBody,
          "401": unauthorized,
        },
      },
    },
    "/cart/quote": {
      get: {
        tags: ["Cart"],
        summary: "Download my cart as a PDF",
        security: loggedIn,
        responses: {
          "200": {
            description: "A PDF quote",
            content: { "application/pdf": { schema: z.string().meta({ override: { type: "string", format: "binary" } }) } },
          },
          "400": message("Cart is empty"),
          "401": unauthorized,
        },
      },
    },

    // ---------------- Checkout & orders ----------------
    "/checkout": {
      post: {
        tags: ["Checkout"],
        summary: "Start checkout",
        description:
          "Turns the cart into a `pending` order and returns Stripe's payment page. Open `url` in a browser and pay. Stripe then sends the browser to `/checkout/success?session_id=...`: the web app's page if `FRONTEND_URL` is set (that page calls the endpoint below), otherwise this API's.",
        security: loggedIn,
        responses: {
          "201": withData(
            "Checkout started",
            z.object({ orderId: z.number().int(), url: z.string().meta({ description: "Stripe's payment page" }) }),
          ),
          "400": message("Cart is empty"),
          "401": unauthorized,
          "409": message("Some items are no longer available. Remove them from your cart to continue. (A product in the cart was hidden after it was added; no order or Stripe page is made.)"),
        },
      },
    },
    "/checkout/success": {
      get: {
        tags: ["Checkout"],
        summary: "Payment success (opened by Stripe)",
        description:
          "Public: Stripe redirects the browser here, or the web app's success page calls it with the `session_id` from its own URL. The server asks Stripe whether the session is paid, then marks the order paid and empties the cart.",
        requestParams: {
          query: z.object({ session_id: z.string().meta({ description: "Starts with `cs_`", example: "cs_test_..." }) }),
        },
        responses: {
          "200": withData("Payment received", z.object({ orderId: z.number().int() })),
          "400": message("session_id is missing or invalid"),
          "402": message("Payment not completed"),
          "404": message("Order not found"),
        },
      },
    },
    "/checkout/cancel": {
      get: {
        tags: ["Checkout"],
        summary: "Payment cancelled (opened by Stripe)",
        responses: { "200": message("Payment cancelled. Your cart is unchanged.") },
      },
    },
    "/orders": {
      get: {
        tags: ["Orders"],
        summary: "My orders",
        description: "Newest first, with their items. Paged: `page` (≥ 1, default 1), `limit` (1–50, default 10).",
        security: loggedIn,
        requestParams: { query: paginationSchema },
        responses: {
          "200": json("One page of your orders", z.object({ data: z.array(orderResponseSchema), meta: pageMetaSchema })),
          "400": invalidQuery,
          "401": unauthorized,
        },
      },
    },
    "/orders/{id}": {
      get: {
        tags: ["Orders"],
        summary: "One of my orders",
        description: "Someone else's order looks the same as a missing one: 404 `ORDER_NOT_FOUND` (never 403).",
        security: loggedIn,
        requestParams: idParam,
        responses: {
          "200": dataOnly("The order, with its items", orderResponseSchema),
          "400": coded("id is not a positive whole number (`INVALID_ID`)", "INVALID_ID"),
          "401": unauthorized,
          "404": coded("No such order of yours (`ORDER_NOT_FOUND`)", "ORDER_NOT_FOUND"),
        },
      },
    },

    // ---------------- Admin: products ----------------
    "/admin/products": {
      get: {
        tags: ["Admin: products"],
        summary: "List all products",
        description: `${listDescription}\n\nAdmin only: \`isPublished\` = \`true\` | \`false\` (\`false\` = drafts).`,
        security: loggedIn,
        requestParams: { query: productListFields },
        responses: { "200": productList, "400": invalidQuery, "401": unauthorized, "403": forbidden },
      },
      post: {
        tags: ["Admin: products"],
        summary: "Add a product",
        security: loggedIn,
        requestBody: { content: { "application/json": { schema: productSchema } } },
        responses: {
          "201": withData("Product added", productResponseSchema),
          "400": invalidBody,
          "401": unauthorized,
          "403": forbidden,
        },
      },
    },
    "/admin/products/{id}": {
      get: {
        tags: ["Admin: products"],
        summary: "Get any product",
        security: loggedIn,
        requestParams: idParam,
        responses: {
          "200": dataOnly("The product", productResponseSchema),
          "400": badId,
          "401": unauthorized,
          "403": forbidden,
          "404": message("Product not found"),
        },
      },
      put: {
        tags: ["Admin: products"],
        summary: "Replace a product",
        description: "Send the full product. The image stays as it is.",
        security: loggedIn,
        requestParams: idParam,
        requestBody: { content: { "application/json": { schema: productSchema } } },
        responses: {
          "200": withData("Product updated", productResponseSchema),
          "400": invalidBody,
          "401": unauthorized,
          "403": forbidden,
          "404": message("Product not found"),
        },
      },
      delete: {
        tags: ["Admin: products"],
        summary: "Delete a product",
        description: "Also deletes its image file.",
        security: loggedIn,
        requestParams: idParam,
        responses: {
          "200": message("Product deleted successfully"),
          "400": badId,
          "401": unauthorized,
          "403": forbidden,
          "404": message("Product not found"),
        },
      },
    },
    "/admin/products/{id}/image": {
      post: {
        tags: ["Admin: products"],
        summary: "Upload a product image",
        description: "Form-data with one file in the field `image`. Replaces (and deletes) the old image.",
        security: loggedIn,
        requestParams: idParam,
        requestBody: { content: { "multipart/form-data": { schema: imageUpload } } },
        responses: {
          "200": withData("Image uploaded", productResponseSchema),
          "400": message("No file, wrong type, or a bad id"),
          "401": unauthorized,
          "403": forbidden,
          "404": message("Product not found"),
          "413": message("Image must be 2 MB or smaller"),
        },
      },
    },

    // ---------------- Admin: users ----------------
    "/admin/users": {
      get: {
        tags: ["Admin: users"],
        summary: "List users",
        description:
          "Paged: `page` (≥ 1, default 1), `limit` (1–50, default 10). `search` matches first name, last name or email (any case). `role` = `customer` | `admin`. `sort` = `id` | `email` | `firstName` | `lastName` | `role` | `createdAt` (default `id`), `order` = `asc` | `desc`. `meta.totalItems` counts only matching users.",
        security: loggedIn,
        requestParams: { query: userListSchema },
        responses: {
          "200": json("One page of users", z.object({ data: z.array(userResponseSchema), meta: pageMetaSchema })),
          "400": invalidQuery,
          "401": unauthorized,
          "403": forbidden,
        },
      },
      post: {
        tags: ["Admin: users"],
        summary: "Add a user",
        description: "Like signup, but the admin may choose the `role` (default `customer`).",
        security: loggedIn,
        requestBody: { content: { "application/json": { schema: addUserSchema } } },
        responses: {
          "201": withData("User added", userResponseSchema),
          "400": invalidBody,
          "401": unauthorized,
          "403": forbidden,
          "409": message("Email already exists"),
        },
      },
    },
    "/admin/users/{id}": {
      get: {
        tags: ["Admin: users"],
        summary: "Get a user",
        security: loggedIn,
        requestParams: idParam,
        responses: {
          "200": dataOnly("The user", userResponseSchema),
          "400": badId,
          "401": unauthorized,
          "403": forbidden,
          "404": userNotFound,
        },
      },
      put: {
        tags: ["Admin: users"],
        summary: "Edit a user",
        description:
          "`password` is optional: left out, the password stays. Sent, it is re-hashed and every refresh token of the user is revoked (they must log in again; an access token still works until it expires). The role can't be changed here, use `PATCH /admin/users/{id}/role`.",
        security: loggedIn,
        requestParams: idParam,
        requestBody: { content: { "application/json": { schema: adminUpdateUserSchema } } },
        responses: {
          "200": withData("User updated", userResponseSchema),
          "400": invalidBody,
          "401": unauthorized,
          "403": forbidden,
          "404": userNotFound,
          "409": coded("Email already in use (`EMAIL_IN_USE`)", "EMAIL_IN_USE"),
        },
      },
      delete: {
        tags: ["Admin: users"],
        summary: "Delete a user",
        description: "Also deletes their cart and refresh tokens. Their orders stay (sales history), with `userId: null` and `user: null` in the admin order list.",
        security: loggedIn,
        requestParams: idParam,
        responses: {
          "200": message("User deleted successfully"),
          "400": badId,
          "401": unauthorized,
          "403": forbidden,
          "404": userNotFound,
          "409": json(
            "A safety rule stopped it. `code` is `CANNOT_DELETE_SELF` (your own account) or `LAST_ADMIN_DELETE` (the only admin left)",
            z.object({ message: z.string(), code: z.enum(["CANNOT_DELETE_SELF", "LAST_ADMIN_DELETE"]) }),
          ),
        },
      },
    },
    "/admin/users/{id}/role": {
      patch: {
        tags: ["Admin: users"],
        summary: "Change a user's role",
        description: "You can't change your own role, and the last admin can't be demoted.",
        security: loggedIn,
        requestParams: idParam,
        requestBody: { content: { "application/json": { schema: roleBodySchema } } },
        responses: {
          "200": withData("Role updated", userResponseSchema),
          "400": invalidBody,
          "401": unauthorized,
          "403": forbidden,
          "404": userNotFound,
          "409": json(
            "A safety rule stopped it. `code` is `CANNOT_CHANGE_OWN_ROLE` or `LAST_ADMIN_DEMOTE`",
            z.object({ message: z.string(), code: z.enum(["CANNOT_CHANGE_OWN_ROLE", "LAST_ADMIN_DEMOTE"]) }),
          ),
        },
      },
    },

    // ---------------- Admin: orders ----------------
    "/admin/orders": {
      get: {
        tags: ["Admin: orders"],
        summary: "List every user's orders",
        description:
          "Newest first, with their items and the buyer. Paged like the product lists: `page` (≥ 1, default 1), `limit` (1–50, default 10). `status` = `pending` | `paid` (leave out for all). `meta.totalItems` counts only the matching orders.",
        security: loggedIn,
        requestParams: { query: orderListSchema },
        responses: {
          "200": json(
            "One page of orders",
            z.object({ data: z.array(adminOrderResponseSchema), meta: pageMetaSchema }),
          ),
          "400": invalidQuery,
          "401": unauthorized,
          "403": forbidden,
        },
      },
    },
    "/admin/stats": {
      get: {
        tags: ["Admin: orders"],
        summary: "Dashboard numbers",
        description: "Number of orders, number paid, and money taken (sum of paid totals). Always over every order, also those of deleted users.",
        security: loggedIn,
        responses: {
          "200": dataOnly("The numbers", orderStatsSchema),
          "401": unauthorized,
          "403": forbidden,
        },
      },
    },
  },
}, { override: hideSafeIntegerLimits });
