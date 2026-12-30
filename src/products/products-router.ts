import { Router } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth/require-admin.ts";
import { getCurrentEmployee } from "../auth/require-session.ts";
import type { Database } from "../db/database.ts";
import { products } from "../db/schema.ts";
import { describeProblems } from "../describe-problems.ts";
import { sendError } from "../http/errors.ts";
import { idSchema } from "../http/id-schema.ts";
import {
  changeProduct,
  createProduct,
  deleteProduct,
  findProduct,
  listProducts,
} from "./products.ts";

const units = products.unit.enumValues;

const MINIMUM_STOCK_MESSAGE = "must be an integer of 1 or more, or null";

const newProductSchema = z.object({
  sku: z
    .string("must be a string")
    .regex(
      /^[A-Za-z0-9._-]{1,32}$/,
      'must have 1 to 32 characters: Latin letters, digits, ".", "_" and "-"',
    )
    .toUpperCase(),
  name: z
    .string("must be a string")
    .trim()
    .refine((name) => {
      // Counts characters, not UTF-16 units: an emoji is one character.
      const { length } = [...name];
      return length >= 1 && length <= 200;
    }, "must have 1 to 200 characters"),
  unit: z.enum(units, `must be one of: ${units.join(", ")}`),
  // No default here: `partial` would keep it, and a change without this field
  // would remove the minimum stock.
  minimumStock: z
    .int(MINIMUM_STOCK_MESSAGE)
    .min(1, MINIMUM_STOCK_MESSAGE)
    .nullish(),
});

const productChangesSchema = newProductSchema
  .partial()
  .refine(
    (changes) => Object.keys(changes).length > 0,
    `must have at least one of: ${Object.keys(newProductSchema.shape).join(", ")}`,
  );

/** Must be mounted after `requireSession` and the JSON body parser. */
export function createProductsRouter(db: Database): Router {
  const router = Router();

  router.get("/products", (_req, res) => {
    res.json(listProducts(db));
  });

  router.get("/products/:id", (req, res) => {
    const id = idSchema.safeParse(req.params.id);
    const product = id.success ? findProduct(db, id.data) : undefined;
    if (!product) {
      sendError(res, 404, "Product not found");
      return;
    }
    res.json(product);
  });

  router.post("/products", requireAdmin, (req, res) => {
    const body = newProductSchema.safeParse(req.body ?? {});
    if (!body.success) {
      sendError(res, 400, describeProblems(body.error).join("; "));
      return;
    }

    const result = createProduct(db, getCurrentEmployee(res).id, body.data);
    if (result === "not-active-admin") {
      sendError(res, 401, "Authentication required");
      return;
    }
    if (result === "sku-taken") {
      sendError(res, 409, "The SKU is already taken");
      return;
    }
    res.status(201).json(result);
  });

  router.patch("/products/:id", requireAdmin, (req, res) => {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) {
      sendError(res, 404, "Product not found");
      return;
    }
    const body = productChangesSchema.safeParse(req.body ?? {});
    if (!body.success) {
      sendError(res, 400, describeProblems(body.error).join("; "));
      return;
    }

    const result = changeProduct(
      db,
      getCurrentEmployee(res).id,
      id.data,
      body.data,
    );
    if (result === "not-active-admin") {
      sendError(res, 401, "Authentication required");
      return;
    }
    if (result === "product-not-found") {
      sendError(res, 404, "Product not found");
      return;
    }
    if (result === "sku-taken") {
      sendError(res, 409, "The SKU is already taken");
      return;
    }
    if (result === "has-movements") {
      sendError(
        res,
        409,
        "The unit cannot change because the product has movements",
      );
      return;
    }
    res.json(result);
  });

  router.delete("/products/:id", requireAdmin, (req, res) => {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) {
      sendError(res, 404, "Product not found");
      return;
    }

    const problem = deleteProduct(db, getCurrentEmployee(res).id, id.data);
    if (problem === "not-active-admin") {
      sendError(res, 401, "Authentication required");
      return;
    }
    if (problem === "product-not-found") {
      sendError(res, 404, "Product not found");
      return;
    }
    if (problem === "has-movements") {
      sendError(
        res,
        409,
        "The product cannot be deleted because it has movements",
      );
      return;
    }
    res.status(204).end();
  });

  return router;
}
