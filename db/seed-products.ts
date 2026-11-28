/**
 * Fills an empty `products` table with demo products of many kinds, with images.
 *
 *   yarn seed
 *
 * Source: https://dummyjson.com (a free fake store API). Takes 2 products from
 * each category (beauty, laptops, groceries, furniture, ...), downloads each
 * photo into `uploads/products/` with a random name (like a real upload) and
 * saves the product with `imageUrl = /images/<file>`. About 1 in 6 is saved
 * as a draft (`isPublished = false`), so the admin and shop lists differ.
 *
 * Refuses to run when `products` already has rows, so it never mixes with
 * (or duplicates) real data. Uses the same `.env` database as the app.
 */
import "dotenv/config";
import "reflect-metadata";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import AppDataSource from "../utils/database.utils";
import Product from "../models/product.model";
import { PRODUCT_IMAGES_DIR, productImageUrl } from "../services/storage.service";

const SOURCE_URL =
  "https://dummyjson.com/products?limit=0&select=title,description,price,category,thumbnail";
const PER_CATEGORY = 2;
const DRAFT_EVERY = 6; // every 6th product is a draft
const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // same 2 MB limit as the upload route

type SourceProduct = {
  title: string;
  description: string;
  price: number;
  category: string;
  thumbnail: string;
};

/** Downloads one image and returns its new file name, or null if it fails. */
async function downloadImage(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > MAX_IMAGE_BYTES) return null;
    const ext = path.extname(new URL(url).pathname) || ".webp";
    const fileName = `${randomUUID()}${ext}`;
    await fs.writeFile(path.join(PRODUCT_IMAGES_DIR, fileName), bytes);
    return fileName;
  } catch {
    return null; // the product is still saved, just without an image
  }
}

async function main() {
  await AppDataSource.initialize();
  const repo = AppDataSource.getRepository(Product);

  const existing = await repo.count();
  if (existing > 0) {
    console.log(`products already has ${existing} rows. Seed skipped (it only fills an empty table).`);
    return;
  }

  const res = await fetch(SOURCE_URL);
  if (!res.ok) throw new Error(`DummyJSON answered ${res.status}`);
  const { products } = (await res.json()) as { products: SourceProduct[] };

  // 2 per category, in category order, so the list is mixed but predictable.
  const perCategory = new Map<string, SourceProduct[]>();
  for (const p of products) {
    const list = perCategory.get(p.category) ?? [];
    if (list.length < PER_CATEGORY) list.push(p);
    perCategory.set(p.category, list);
  }
  const picked = [...perCategory.values()].flat();

  await fs.mkdir(PRODUCT_IMAGES_DIR, { recursive: true });
  console.log(`Downloading ${picked.length} images...`);
  // All downloads at once is fine for ~50 small files.
  const fileNames = await Promise.all(picked.map((p) => downloadImage(p.thumbnail)));

  const rows = picked.map((p, i) =>
    repo.create({
      title: p.title,
      description: p.description,
      price: p.price,
      isPublished: (i + 1) % DRAFT_EVERY !== 0,
      imageUrl: fileNames[i] ? productImageUrl(fileNames[i]) : null,
    }),
  );
  await repo.save(rows);

  const withImage = fileNames.filter(Boolean).length;
  const drafts = rows.filter((r) => !r.isPublished).length;
  console.log(
    `Seeded ${rows.length} products from ${perCategory.size} categories ` +
      `(${withImage} with images, ${drafts} drafts).`,
  );
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exitCode = 1;
  })
  .finally(() => AppDataSource.isInitialized && AppDataSource.destroy());
