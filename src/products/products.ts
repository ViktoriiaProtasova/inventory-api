import { and, eq, ne, sql } from "drizzle-orm";
import type { Database } from "../db/database.ts";
import { movements, products } from "../db/schema.ts";
import { isActiveAdmin } from "../employees/employees.ts";

type NewProduct = Pick<
  typeof products.$inferInsert,
  "sku" | "name" | "unit" | "minimumStock"
>;

/** The stored part of a product in a response. */
const storedColumns = {
  id: products.id,
  sku: products.sku,
  name: products.name,
  unit: products.unit,
  minimumStock: products.minimumStock,
};

/** Adds `needsReorder`, which is never stored, to complete a response. */
function withNeedsReorder<
  T extends { minimumStock: number | null; stockBalance: number },
>(product: T) {
  const { minimumStock, stockBalance } = product;
  return {
    ...product,
    needsReorder: minimumStock !== null && stockBalance < minimumStock,
  };
}

/** Selects products with their stock balances. */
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
  return selectProducts(db).orderBy(products.id).all().map(withNeedsReorder);
}

export function findProduct(db: Pick<Database, "select">, id: number) {
  const product = selectProducts(db).where(eq(products.id, id)).get();
  return product && withNeedsReorder(product);
}

/** Checks whether a product other than `ownId` has the SKU. */
function isSkuTaken(db: Pick<Database, "select">, sku: string, ownId: number) {
  const other = db
    .select({ id: products.id })
    .from(products)
    .where(and(eq(products.sku, sku), ne(products.id, ownId)))
    .get();
  return other !== undefined;
}

function hasMovements(db: Pick<Database, "select">, productId: number) {
  const movement = db
    .select({ id: movements.id })
    .from(movements)
    .where(eq(movements.productId, productId))
    .limit(1)
    .get();
  return movement !== undefined;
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
      return created
        ? withNeedsReorder({ ...created, stockBalance: 0 })
        : "sku-taken";
    },
    { behavior: "immediate" },
  );
}

/**
 * Changes the given fields of a product on behalf of `actingEmployeeId`.
 *
 * @returns the changed product, or the reason why nothing was changed.
 */
export function changeProduct(
  db: Database,
  actingEmployeeId: number,
  id: number,
  changes: Partial<NewProduct>,
) {
  // "immediate" takes the write lock before the checks, so that no other
  // process can deactivate the acting employee, take the SKU or record a
  // movement before the update.
  return db.transaction(
    (tx) => {
      if (!isActiveAdmin(tx, actingEmployeeId)) return "not-active-admin";

      const product = findProduct(tx, id);
      if (!product) return "product-not-found";

      const { sku, unit } = changes;
      if (sku !== undefined && isSkuTaken(tx, sku, id)) return "sku-taken";
      if (unit !== undefined && unit !== product.unit && hasMovements(tx, id)) {
        return "has-movements";
      }

      tx.update(products).set(changes).where(eq(products.id, id)).run();
      return withNeedsReorder({ ...product, ...changes });
    },
    { behavior: "immediate" },
  );
}

/**
 * Deletes a product without movements on behalf of `actingEmployeeId`.
 *
 * @returns the reason why nothing was deleted, or `undefined` on success.
 */
export function deleteProduct(
  db: Database,
  actingEmployeeId: number,
  id: number,
) {
  // "immediate" takes the write lock before the checks, so that no other
  // process can deactivate the acting employee or record a movement before the
  // deletion.
  return db.transaction(
    (tx) => {
      if (!isActiveAdmin(tx, actingEmployeeId)) return "not-active-admin";
      if (hasMovements(tx, id)) return "has-movements";

      const { changes } = tx.delete(products).where(eq(products.id, id)).run();
      return changes === 0 ? "product-not-found" : undefined;
    },
    { behavior: "immediate" },
  );
}
