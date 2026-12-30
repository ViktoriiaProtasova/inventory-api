import { desc, eq } from "drizzle-orm";
import type { Database } from "../db/database.ts";
import { employees, movements } from "../db/schema.ts";
import { findActiveEmployee } from "../employees/employees.ts";
import { findProduct } from "../products/products.ts";

type Movement = typeof movements.$inferSelect;

/** What an employee enters: only an adjustment can have a negative quantity. */
type NewMovement = Pick<Movement, "productId" | "quantity" | "reason">;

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

/** Records a receipt. See `recordMovement` for the result. */
export function recordReceipt(
  db: Database,
  actingEmployeeId: number,
  receipt: NewMovement,
) {
  return recordMovement(db, actingEmployeeId, { ...receipt, type: "receipt" });
}

/** Records a write-off. See `recordMovement` for the result. */
export function recordWriteOff(
  db: Database,
  actingEmployeeId: number,
  writeOff: NewMovement,
) {
  return recordMovement(db, actingEmployeeId, {
    ...writeOff,
    type: "write-off",
    quantity: -writeOff.quantity,
  });
}

/** Records an adjustment. See `recordMovement` for the result. */
export function recordAdjustment(
  db: Database,
  actingEmployeeId: number,
  adjustment: NewMovement,
) {
  return recordMovement(db, actingEmployeeId, {
    ...adjustment,
    type: "adjustment",
  });
}

/**
 * Records a movement with a signed quantity on behalf of `actingEmployeeId`.
 *
 * @returns the new movement, or the reason why nothing was recorded.
 */
function recordMovement(
  db: Database,
  actingEmployeeId: number,
  {
    productId,
    type,
    quantity,
    reason,
  }: Pick<Movement, "productId" | "type" | "quantity" | "reason">,
) {
  // "immediate" takes the write lock before the checks, so that no other
  // process can deactivate the acting employee, change their role or change the
  // stock balance before the insert.
  return db.transaction(
    (tx) => {
      const employee = findActiveEmployee(tx, actingEmployeeId);
      if (!employee) return "not-active";
      if (type === "adjustment" && employee.role !== "admin") {
        return "not-active-admin";
      }

      const product = findProduct(tx, productId);
      if (!product) return "product-not-found";

      const { stockBalance } = product;
      if (stockBalance + quantity < 0) {
        return { problem: "not-enough-stock" as const, stockBalance };
      }

      const movement = tx
        .insert(movements)
        .values({
          productId,
          employeeId: employee.id,
          type,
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
