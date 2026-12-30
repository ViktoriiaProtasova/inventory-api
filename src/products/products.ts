import { eq, sql } from "drizzle-orm";
import type { Database } from "../db/database.ts";
import { movements, products } from "../db/schema.ts";
import { isActiveAdmin } from "../employees/employees.ts";

type NewProduct = Pick<typeof products.$inferInsert, "sku" | "name" | "unit">;

/** The stored part of a product in a response. */
const storedColumns = {
  id: products.id,
  sku: products.sku,
  name: products.name,
  unit: products.unit,
};

/** Selects products in the format of a response, with their stock balances. */
function selectProducts(db: Pick<Database, "select">) {
  return db
    .select({
      ...storedColumns,
      stockBalance: sql<number>`coalesce(sum(${movements.quantity}), 0)`,
    })
    .from(products)
    .leftJoin(movements, eq(movements.productId, products.id))
    .groupBy(products.id);
}

export function listProducts(db: Database) {
  return selectProducts(db).orderBy(products.id).all();
}

export function findProduct(db: Pick<Database, "select">, id: number) {
  return selectProducts(db).where(eq(products.id, id)).get();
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
        .returning(storedColumns)
        .all();
      return created ? { ...created, stockBalance: 0 } : "sku-taken";
    },
    { behavior: "immediate" },
  );
}
