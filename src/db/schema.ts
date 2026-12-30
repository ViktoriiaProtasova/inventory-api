import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const employees = sqliteTable("employees", {
  id: integer().primaryKey(),
  // Always lowercase, so that uniqueness ignores letter case.
  username: text().notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text({ enum: ["admin", "storekeeper"] }).notNull(),
  active: integer({ mode: "boolean" }).notNull().default(true),
});

export const sessions = sqliteTable("sessions", {
  // SHA-256 of the token. The token itself is only in the employee's cookie.
  tokenHash: text("token_hash").primaryKey(),
  employeeId: integer("employee_id")
    .notNull()
    .references(() => employees.id),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
});

export const products = sqliteTable("products", {
  // AUTOINCREMENT never gives the id of a deleted product to a new one.
  id: integer().primaryKey({ autoIncrement: true }),
  // Always uppercase, so that uniqueness ignores letter case.
  sku: text().notNull().unique(),
  name: text().notNull(),
  unit: text({ enum: ["pcs", "g", "ml", "cm"] }).notNull(),
  // In the unit of the product. Null when no minimum is set.
  minimumStock: integer("minimum_stock"),
});

/** Movements are never changed or deleted. */
export const movements = sqliteTable(
  "movements",
  {
    id: integer().primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => employees.id),
    type: text({ enum: ["receipt", "write-off", "adjustment"] }).notNull(),
    // Signed: the sum of the quantities is the stock balance.
    quantity: integer().notNull(),
    reason: text(),
    // UTC in the format of `Date.prototype.toISOString`, so it sorts as text.
    createdAt: text("created_at").notNull(),
  },
  (table) => [index("movements_product_id_index").on(table.productId)],
);
