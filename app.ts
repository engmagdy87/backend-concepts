import "dotenv/config";
import "reflect-metadata";
import express, { NextFunction, Request, Response } from "express";
import bodyParser from "body-parser";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import morgan from "morgan";
import { apiReference } from "@scalar/express-api-reference";
import { openApiDocument } from "./openapi/document";
import AppDataSource from "./utils/database.utils";
import { allowedOrigins } from "./utils/cors.utils";
import { initSocket } from "./utils/socket.utils";

import adminRoutes from "./routes/admin.route";
import shopRoutes from "./routes/shop.route";
import cartRoutes from "./routes/cart.route";
import authRoutes from "./routes/auth.route";
import checkoutRoutes from "./routes/checkout.route";
import ordersRoutes from "./routes/orders.route";
import { requireAdmin, requireAuth } from "./middlewares/auth.middleware";
import { PRODUCT_IMAGES_DIR } from "./services/storage.service";

const app = express();

// Hosts tell the app which port to use through PORT; on your laptop it's 3040.
const PORT = Number(process.env.PORT) || 3040;

// Secure response headers (Helmet): e.g. nosniff, no framing, HTTPS-only
// (HSTS), a strict Content-Security-Policy. It also removes X-Powered-By,
// so clients don't learn which framework we run.
app.use(helmet());

// Gzip answers when the client says it can read gzip (Accept-Encoding).
// Skips small answers (under 1 KB) and files that are already compressed
// (JPEG, WebP, PDF). On a real host, the proxy/CDN often does this instead.
app.use(compression());

// One log line per request, printed to the terminal (stdout). Hosts collect
// stdout as the app's logs; a log file on the server would be lost on every
// redeploy. "dev" is short and colored; "combined" is the standard Apache
// format (IP, time, request, status, size, referrer, browser).
// Neither prints headers or bodies, so tokens and passwords never get logged.
app.use(morgan(process.env.NODE_ENV === "development" ? "dev" : "combined"));

// CORS: which websites may call this API from a browser (list in .env CORS_ORIGIN).
app.use(cors({ origin: allowedOrigins }));

app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: false }));

// Public product images: GET /images/<file> sends uploads/products/<file>
// (streamed, with Content-Type and caching headers). A missing file falls
// through to the 404 below.
// Helmet's default Cross-Origin-Resource-Policy (same-origin) would stop a
// frontend on another address from showing these in an <img>, so allow that
// here only.
app.use(
  "/images",
  helmet.crossOriginResourcePolicy({ policy: "cross-origin" }),
  express.static(PRODUCT_IMAGES_DIR),
);

app.use("/admin", requireAuth, requireAdmin, adminRoutes);
app.use("/shop", shopRoutes);
// Cart is for logged-in users only. No token or a bad one → 401 (sign up / log in).
app.use("/cart", requireAuth, cartRoutes);
app.use("/auth", authRoutes);
// Payments (Stripe). Each route sets its own login rule.
app.use("/checkout", checkoutRoutes);
// Your own orders: logged-in users only.
app.use("/orders", requireAuth, ordersRoutes);

// API docs. /openapi.json is the description of every endpoint (built from
// the zod schemas in openapi/document.ts); /docs is Scalar's web page that
// draws it, with a "Test Request" button. Both public.
app.get("/openapi.json", (_req, res) => {
  res.json(openApiDocument);
});
app.use(
  "/docs",
  // The docs page loads Scalar from jsDelivr and starts it with a small
  // inline <script>. Helmet's default policy blocks both, so this page gets
  // its own, looser one. The rest of the API keeps the strict default.
  helmet.contentSecurityPolicy({
    directives: {
      scriptSrc: ["'self'", "https://cdn.jsdelivr.net", "'unsafe-inline'"],
    },
  }),
  apiReference({
    url: "/openapi.json",
    pageTitle: "backend-concepts API",
    // The page loads Scalar's viewer from a CDN. A fixed version, so it
    // doesn't change under us when a new one comes out.
    cdn: "https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.78.1",
    // Pre-selects the Authorize button (email + password → token for every
    // locked endpoint), and keeps you logged in when the page reloads
    // (saved in this browser's localStorage).
    authentication: { preferredSecurityScheme: "login" },
    persistAuth: true,
  }),
);

app.use((_req, res) => {
  res.status(404).json({
    message: "API not found",
  });
});

// Errors can carry an HTTP status (e.g. body-parser: 400 bad JSON, 413 body
// too large). 4xx = the client's mistake: send that status. Anything else is
// our bug: log it and send 500 without details.
app.use(
  (
    err: Error & { status?: number; expose?: boolean },
    _req: Request,
    res: Response,
    _next: NextFunction,
  ) => {
    const status =
      err.status && err.status >= 400 && err.status < 500 ? err.status : 500;

    if (status === 500) {
      console.error(err);
      return res.status(500).json({ message: "Internal server error" });
    }

    res
      .status(status)
      .json({ message: err.expose ? err.message : "Bad request" });
  },
);

async function start() {
  await AppDataSource.initialize();
  // app.listen returns Node's HTTP server; Socket.IO attaches to it (same port).
  const httpServer = app.listen(PORT);
  initSocket(httpServer);
  console.log(`Server is running on port ${PORT} (HTTP + Socket.IO)`);
}

start().catch((err) => {
  console.error(err);
  process.exit(1);
});
