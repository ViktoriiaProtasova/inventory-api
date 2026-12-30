import { type Request, type Response, Router } from "express";
import { z } from "zod";
import { getCurrentEmployee } from "../auth/require-session.ts";
import type { Database } from "../db/database.ts";
import { describeProblems } from "../describe-problems.ts";
import { sendError } from "../http/errors.ts";
import { idSchema } from "../http/id-schema.ts";
import { findProduct } from "../products/products.ts";
import { listMovements, recordReceipt, recordWriteOff } from "./movements.ts";

const INVALID_QUANTITY = "must be an integer from 1 to 1,000,000";

/** The body of a new receipt or write-off. */
const newMovementSchema = z.object({
  quantity: z
    .number(INVALID_QUANTITY)
    .refine(
      (quantity) =>
        Number.isInteger(quantity) && quantity >= 1 && quantity <= 1_000_000,
      INVALID_QUANTITY,
    ),
  reason: z
    .string("must be a string")
    .trim()
    // Counts characters, not UTF-16 units: an emoji is one character.
    .refine(
      (reason) => [...reason].length <= 500,
      "must have at most 500 characters",
    )
    .transform((reason) => reason || null)
    .default(null),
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

  /** Handles a request that records a receipt or a write-off. */
  function handleNewMovement(
    req: Request<{ id: string }>,
    res: Response,
    record: typeof recordReceipt,
  ) {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) {
      sendError(res, 404, "Product not found");
      return;
    }
    const body = newMovementSchema.safeParse(req.body ?? {});
    if (!body.success) {
      sendError(res, 400, describeProblems(body.error).join("; "));
      return;
    }

    const result = record(db, getCurrentEmployee(res).id, {
      productId: id.data,
      ...body.data,
    });
    if (result === "not-active") {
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
    handleNewMovement(req, res, recordReceipt);
  });

  router.post("/products/:id/write-offs", (req, res) => {
    handleNewMovement(req, res, recordWriteOff);
  });

  return router;
}
