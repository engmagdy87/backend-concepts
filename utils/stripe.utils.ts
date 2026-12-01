import Stripe from "stripe";
import { requireEnv } from "./env.utils";

const STRIPE_SECRET_KEY = requireEnv("STRIPE_SECRET_KEY");

// Learning project: only Stripe's test mode (fake cards, no real money).
// A live key (sk_live_...) would charge real cards, so refuse to start with one.
if (!STRIPE_SECRET_KEY.startsWith("sk_test_")) {
  throw new Error("STRIPE_SECRET_KEY must be a test key (sk_test_...)");
}

/** The one Stripe client the app uses. Only the server ever sees the secret key. */
export const stripe = new Stripe(STRIPE_SECRET_KEY);

/** Where this API runs. */
export const APP_URL = requireEnv("APP_URL");

/**
 * Where Stripe sends the browser after paying (or cancelling).
 * - FRONTEND_URL set (a web app exists): its pages /checkout/success and
 *   /checkout/cancel. The success page then calls this API's
 *   GET /checkout/success?session_id=... to confirm the payment.
 * - Not set (Postman only): this API's own /checkout/success, which answers JSON.
 */
export const RETURN_URL = (process.env.FRONTEND_URL || APP_URL).replace(/\/+$/, "");

/** All prices are in this currency. Stripe wants amounts in cents: 19.99 → 1999. */
export const CURRENCY = "usd";
