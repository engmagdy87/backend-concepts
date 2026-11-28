import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  OneToMany,
  Between,
  MoreThanOrEqual,
  LessThanOrEqual,
  Like,
  type FindOptionsWhere,
} from "typeorm";
import AppDataSource from "../utils/database.utils";
import type { ProductInput } from "../types/product.types";
import { parseId } from "../utils/number.utils";
import CartItem from "./cart-item.model";
import type { ProductListQuery } from "../schemas/product-list.schema";

function productRepository() {
  return AppDataSource.getRepository(Product);
}

/**
 * The `ORDER BY` for a product list. `sort` is already one of the allowed
 * columns (the schema checked it), so it's safe to use as a key here.
 * Rows with the same price or title are then ordered by `id`, so the same
 * request always gives the same pages (`ORDER BY price DESC, id ASC`).
 */
function listOrder({ sort, order }: ProductListQuery) {
  const direction = order === "desc" ? "DESC" : "ASC";
  if (sort === "id") {
    return { id: direction } as const;
  }
  return { [sort]: direction, id: "ASC" } as const;
}

/**
 * `%` and `_` are wildcards inside LIKE (`\` escapes them). Escape them in
 * the search text, so `?q=50%` looks for "50%" and `?q=%` doesn't match everything.
 */
function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (char) => `\\${char}`);
}

/**
 * The `WHERE` for a product list. Only filters the client sent are added,
 * so no filters → no `WHERE` (every product).
 *   minPrice + maxPrice → price BETWEEN 10 AND 50 (both ends included)
 *   minPrice only       → price >= 10
 *   maxPrice only       → price <= 50
 * `rules` are added last and always win (the shop passes `{ isPublished: true }`).
 *
 * With `?q=`, the result is a list of two `where`s, which TypeORM joins with OR:
 *   (title LIKE '%phone%' AND <filters>) OR (description LIKE '%phone%' AND <filters>)
 * The filters are repeated in both, so a search never escapes them.
 * The search ignores upper/lower case: the table's collation (`utf8mb4_unicode_ci`) does.
 */
function listWhere(
  query: ProductListQuery,
  rules: FindOptionsWhere<Product> = {},
): FindOptionsWhere<Product> | FindOptionsWhere<Product>[] {
  const where = { ...filterWhere(query), ...rules };
  if (!query.q) {
    return where;
  }
  const pattern = Like(`%${escapeLike(query.q)}%`);
  return [
    { ...where, title: pattern },
    { ...where, description: pattern },
  ];
}

/** The price / published filters (no search). */
function filterWhere({ minPrice, maxPrice, isPublished }: ProductListQuery) {
  const where: FindOptionsWhere<Product> = {};
  if (minPrice !== undefined && maxPrice !== undefined) {
    where.price = Between(minPrice, maxPrice);
  } else if (minPrice !== undefined) {
    where.price = MoreThanOrEqual(minPrice);
  } else if (maxPrice !== undefined) {
    where.price = LessThanOrEqual(maxPrice);
  }
  if (isPublished !== undefined) {
    where.isPublished = isPublished;
  }
  return where;
}

@Entity({ name: "products" })
class Product {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "varchar", length: 255 })
  title!: string;

  @Column({ type: "double" })
  price!: number;

  @Column({ type: "text" })
  description!: string;

  // null until an image is uploaded. Only the upload endpoint sets it.
  @Column({ type: "varchar", length: 255, nullable: true })
  imageUrl!: string | null;

  @Column({ type: "boolean" })
  isPublished!: boolean;

  @OneToMany(() => CartItem, (item) => item.product)
  cartItems!: CartItem[];

  constructor(productData?: ProductInput) {
    if (!productData) return;
    this.title = productData.title;
    this.price = productData.price;
    this.description = productData.description;
    this.imageUrl = null;
    this.isPublished = productData.isPublished;
  }

  async save(): Promise<Product> {
    return productRepository().save(this);
  }

  static async update(
    id: number,
    productData: ProductInput,
  ): Promise<Product | undefined> {
    const product = await productRepository().findOneBy({ id });
    if (!product) {
      return undefined;
    }

    product.title = productData.title;
    product.price = productData.price;
    product.description = productData.description;
    product.isPublished = productData.isPublished;

    return productRepository().save(product);
  }

  /**
   * Saves a new image URL on the product. undefined = product not found.
   * Also returns the old URL, so the caller can delete the old file.
   */
  static async setImageUrl(
    id: number,
    imageUrl: string,
  ): Promise<{ product: Product; oldImageUrl: string | null } | undefined> {
    const product = await productRepository().findOneBy({ id });
    if (!product) {
      return undefined;
    }
    const oldImageUrl = product.imageUrl;
    product.imageUrl = imageUrl;
    return { product: await productRepository().save(product), oldImageUrl };
  }

  /** Deletes the product. Returns the deleted product (to clean up its image), or undefined if not found. */
  static async delete(id: number): Promise<Product | undefined> {
    const product = await productRepository().findOneBy({ id });
    if (!product) {
      return undefined;
    }
    return productRepository().remove(product);
  }

  /** One page of all products (published or not) + the total. Same rules as `fetchPublished`. */
  static async fetchProducts(query: ProductListQuery): Promise<[Product[], number]> {
    const { page, limit } = query;
    return productRepository().findAndCount({
      where: listWhere(query),
      order: listOrder(query),
      skip: (page - 1) * limit,
      take: limit,
    });
  }

  static async fetchProductById(id: unknown): Promise<Product | undefined> {
    const parsedId = parseId(id);
    if (parsedId === null) {
      return undefined;
    }
    return (await productRepository().findOneBy({ id: parsedId })) ?? undefined;
  }

  /**
   * One page of published products, plus how many there are in total.
   * `findAndCount` runs two queries: the page (`LIMIT take OFFSET skip`)
   * and a `COUNT(*)` with the same `where`.
   * `order` keeps pages stable: without it MySQL may return rows in any order,
   * so a product could show up on two pages (or on none).
   * Sorting happens first, then the page is cut from the sorted list.
   * Filters narrow both queries, so `totalItems` counts only the matches.
   */
  static async fetchPublished(query: ProductListQuery): Promise<[Product[], number]> {
    const { page, limit } = query;
    return productRepository().findAndCount({
      // Shop: always published only, whatever `?isPublished` says.
      where: listWhere(query, { isPublished: true }),
      order: listOrder(query),
      skip: (page - 1) * limit, // page 1 skips 0, page 2 skips `limit`, ...
      take: limit,
    });
  }

  static async fetchPublishedById(id: unknown): Promise<Product | undefined> {
    const parsedId = parseId(id);
    if (parsedId === null) {
      return undefined;
    }
    return (
      (await productRepository().findOneBy({
        id: parsedId,
        isPublished: true,
      })) ?? undefined
    );
  }
}

export default Product;
