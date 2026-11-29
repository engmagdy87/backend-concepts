import { DataSource } from "typeorm";
import { requireEnv } from "./env.utils";
import User from "../models/user.model";
import Product from "../models/product.model";
import Cart from "../models/cart.model";
import CartItem from "../models/cart-item.model";
import Order from "../models/order.model";
import OrderItem from "../models/order-item.model";
import RefreshToken from "../models/refresh-token.model";

export const AppDataSource = new DataSource({
  type: "mysql",
  host: requireEnv("DB_HOST"),
  port: parseInt(process.env.DB_PORT || "3306", 10),
  username: requireEnv("DB_USER"),
  // Not requireEnv: a local MySQL user may have an empty password.
  password: process.env.DB_PASSWORD ?? "",
  database: requireEnv("DB_NAME"),
  // Listed by name, not found by a file pattern like "models/*.model.ts":
  // after `yarn build` the files end in .js, and a pattern would find nothing.
  // Imports work the same with tsx and node, and tsc checks them.
  entities: [User, Product, Cart, CartItem, Order, OrderItem, RefreshToken],
  synchronize: false,
  // Query logs include parameter values (emails, password hashes), so only
  // log queries in development. Everywhere else, log errors only.
  logging:
    process.env.NODE_ENV === "development" ? ["query", "error"] : ["error"],
});

/**
 * True when MySQL refused a row because a UNIQUE value already exists
 * (e.g. the same email twice). That is the user's problem (409), not a crash (500).
 */
export function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    err.code === "ER_DUP_ENTRY"
  );
}

export default AppDataSource;
