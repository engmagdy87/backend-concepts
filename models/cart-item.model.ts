import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  Unique,
} from "typeorm";
import { AppDataSource } from "../utils/database.utils";
import Cart from "./cart.model";
import Product from "./product.model";

function cartItemRepository() {
  return AppDataSource.getRepository(CartItem);
}

@Entity({ name: "cart_items" })
@Unique("uq_cart_items_cart_product", ["cartId", "productId"])
class CartItem {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "int" })
  cartId!: number;

  @Column({ type: "int" })
  productId!: number;

  @Column({ type: "int" })
  quantity!: number;

  @ManyToOne(() => Cart, (cart) => cart.items)
  @JoinColumn({ name: "cartId" })
  cart!: Cart;

  @ManyToOne(() => Product, (product) => product.cartItems)
  @JoinColumn({ name: "productId" }) // FK column for this relation (same as the productId @Column)
  product!: Product;

  // One SQL statement, so parallel adds can't lose an update: MySQL does
  // "quantity + 1" on the current row value. The unique key
  // (cartId, productId) turns a second "first add" into +1 instead of a new row.
  static async addToCart(cartId: number, productId: number) {
    await AppDataSource.query(
      `INSERT INTO cart_items (cartId, productId, quantity)
       VALUES (?, ?, 1)
       ON DUPLICATE KEY UPDATE quantity = quantity + 1`,
      [cartId, productId],
    );
  }

  // Read, then -1 or delete, inside one transaction. "FOR UPDATE" locks the
  // row, so a parallel add/remove on the same item waits until we commit.
  static async removeFromCart(cartId: number, productId: number) {
    await AppDataSource.transaction(async (manager) => {
      const repo = manager.getRepository(CartItem);
      const item = await repo.findOne({
        where: { cartId, productId },
        lock: { mode: "pessimistic_write" },
      });
      if (!item) {
        return;
      }

      if (item.quantity === 1) {
        await repo.delete(item.id);
      } else {
        await repo.decrement({ id: item.id }, "quantity", 1);
      }
    });
  }

  static async clearForCart(cartId: number) {
    await cartItemRepository().delete({ cartId });
  }

  static async listForCart(cartId: number): Promise<CartItem[]> {
    return cartItemRepository().find({
      where: { cartId },
      relations: { product: true },
    });
  }
}

export default CartItem;
