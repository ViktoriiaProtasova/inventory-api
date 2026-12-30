import { eq } from "drizzle-orm";
import type { Database } from "../db/database.ts";
import { products } from "../db/schema.ts";
import { isActiveAdmin } from "../employees/employees.ts";

type NewProduct = Pick<typeof products.$inferInsert, "sku" | "name" | "unit">;

/** The columns that a response contains. */
const publicColumns = {
  id: products.id,
  sku: products.sku,
  name: products.name,
  unit: products.unit,
};

export function listProducts(db: Database) {
  return db.select(publicColumns).from(products).orderBy(products.id).all();
}

export function findProduct(db: Database, id: number) {
  return db
    .select(publicColumns)
    .from(products)
    .where(eq(products.id, id))
    .get();
}

/**
 * Creates a product on behalf of `actingEmployeeId`.
 *
 * @returns the new product, or the reason why nothing was created.
 */
export function createProduct(
  db: Database,
  actingEmployeeId: number,
  newProduct: NewProduct,
) {
  // "immediate" takes the write lock before the check, so that no other process
  // can deactivate the acting employee between the check and the insert.
  return db.transaction(
    (tx) => {
      if (!isActiveAdmin(tx, actingEmployeeId)) return "not-active-admin";

      const [created] = tx
        .insert(products)
        .values(newProduct)
        .onConflictDoNothing({ target: products.sku })
        .returning(publicColumns)
        .all();
      return created ?? "sku-taken";
    },
    { behavior: "immediate" },
  );
}
