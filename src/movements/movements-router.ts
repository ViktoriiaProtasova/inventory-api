import { type Request, type Response, Router } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth/require-admin.ts";
import { getCurrentEmployee } from "../auth/require-session.ts";
import type { Database } from "../db/database.ts";
import { describeProblems } from "../describe-problems.ts";
import { sendError } from "../http/errors.ts";
import { idSchema } from "../http/id-schema.ts";
import { findProduct } from "../products/products.ts";
import {
  listMovements,
  recordAdjustment,
  recordReceipt,
  recordWriteOff,
} from "./movements.ts";

/** An integer between two limits, except 0. */
function quantitySchema(min: number, max: number, message: string) {
  return z
    .number(message)
    .refine(
      (quantity) =>
        Number.isInteger(quantity) &&
        quantity !== 0 &&
        quantity >= min &&
        quantity <= max,
      message,
    );
}

/** Counts characters, not UTF-16 units: an emoji is one character. */
function countCharacters(text: string): number {
  return [...text].length;
}

/** The body of a new receipt or write-off. */
const newMovementSchema = z.object({
  quantity: quantitySchema(
    1,
    1_000_000,
    "must be an integer from 1 to 1,000,000",
  ),
  reason: z
    .string("must be a string")
    .trim()
    .refine(
      (reason) => countCharacters(reason) <= 500,
      "must have at most 500 characters",
    )
    .transform((reason) => reason || null)
    .default(null),
});

const newAdjustmentSchema = z.object({
  quantity: quantitySchema(
    -1_000_000,
    1_000_000,
    "must be an integer from -1,000,000 to 1,000,000, except 0",
  ),
  reason: z
    .string("must be a string")
    .trim()
    .refine((reason) => {
      const length = countCharacters(reason);
      return length >= 1 && length <= 500;
    }, "must have 1 to 500 characters"),
});

/** Must be mounted after `requireSession` and the JSON body parser. */
export function createMovementsRouter(db: Database): Router {
  const router = Router();

  router.get("/products/:id/movements", (req, res) => {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success || !findProduct(db, id.data)) {
      sendError(res, 404, "Product not found");
      return;
    }
    res.json(listMovements(db, id.data));
  });

  /** Handles a request that records a movement of any type. */
  function handleNewMovement(
    req: Request,
    res: Response,
    schema: typeof newMovementSchema | typeof newAdjustmentSchema,
    record: typeof recordReceipt,
  ) {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) {
      sendError(res, 404, "Product not found");
      return;
    }
    const body = schema.safeParse(req.body ?? {});
    if (!body.success) {
      sendError(res, 400, describeProblems(body.error).join("; "));
      return;
    }

    const result = record(db, getCurrentEmployee(res).id, {
      productId: id.data,
      ...body.data,
    });
    if (result === "not-active" || result === "not-active-admin") {
      sendError(res, 401, "Authentication required");
      return;
    }
    if (result === "product-not-found") {
      sendError(res, 404, "Product not found");
      return;
    }
    if ("problem" in result) {
      const { stockBalance } = result;
      sendError(
        res,
        409,
        `Not enough in stock: the stock balance is ${stockBalance}`,
      );
      return;
    }
    res.status(201).json(result);
  }

  router.post("/products/:id/receipts", (req, res) => {
    handleNewMovement(req, res, newMovementSchema, recordReceipt);
  });

  router.post("/products/:id/write-offs", (req, res) => {
    handleNewMovement(req, res, newMovementSchema, recordWriteOff);
  });

  router.post("/products/:id/adjustments", requireAdmin, (req, res) => {
    handleNewMovement(req, res, newAdjustmentSchema, recordAdjustment);
  });

  return router;
}
