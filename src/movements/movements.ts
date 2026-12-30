import { desc, eq } from "drizzle-orm";
import type { Database } from "../db/database.ts";
import { employees, movements } from "../db/schema.ts";
import { findActiveEmployee } from "../employees/employees.ts";
import { findProduct } from "../products/products.ts";

type NewReceipt = Pick<
  typeof movements.$inferSelect,
  "productId" | "quantity" | "reason"
>;

/** The columns of a movement itself that a response contains. */
const publicColumns = {
  id: movements.id,
  productId: movements.productId,
  type: movements.type,
  quantity: movements.quantity,
  reason: movements.reason,
  createdAt: movements.createdAt,
};

/** Lists the movements of a product from newest to oldest. */
export function listMovements(db: Database, productId: number) {
  return db
    .select({
      ...publicColumns,
      employee: { id: employees.id, username: employees.username },
    })
    .from(movements)
    .innerJoin(employees, eq(movements.employeeId, employees.id))
    .where(eq(movements.productId, productId))
    .orderBy(desc(movements.createdAt), desc(movements.id))
    .all();
}

/**
 * Records a receipt on behalf of `actingEmployeeId`.
 *
 * @returns the new movement, or the reason why nothing was recorded.
 */
export function recordReceipt(
  db: Database,
  actingEmployeeId: number,
  { productId, quantity, reason }: NewReceipt,
) {
  // "immediate" takes the write lock before the checks, so that no other
  // process can deactivate the acting employee before the insert.
  return db.transaction(
    (tx) => {
      const employee = findActiveEmployee(tx, actingEmployeeId);
      if (!employee) return "not-active";

      if (!findProduct(tx, productId)) return "product-not-found";

      const movement = tx
        .insert(movements)
        .values({
          productId,
          employeeId: employee.id,
          type: "receipt",
          quantity,
          reason,
          createdAt: new Date().toISOString(),
        })
        .returning(publicColumns)
        .get();
      return {
        ...movement,
        employee: { id: employee.id, username: employee.username },
      };
    },
    { behavior: "immediate" },
  );
}
