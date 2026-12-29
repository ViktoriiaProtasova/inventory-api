import { STATUS_CODES } from "node:http";
import type { ErrorRequestHandler, RequestHandler, Response } from "express";

/** Sends an error in the format shared by the whole API. */
export function sendError(
  res: Response,
  status: number,
  message?: string,
): void {
  const reason = STATUS_CODES[status] ?? "Error";
  res.status(status).json({
    error: {
      code: reason.toUpperCase().replace(/[^A-Z]+/g, "_"),
      message: message ?? reason,
    },
  });
}

/** Returns the 4xx status that Express or its body parser put on the error. */
function getClientErrorStatus(error: unknown): number | undefined {
  if (!(error instanceof Error) || !("status" in error)) return undefined;
  const { status } = error;
  return typeof status === "number" && status >= 400 && status < 500
    ? status
    : undefined;
}

export const handleNotFound: RequestHandler = (req, res) => {
  sendError(res, 404, `Cannot ${req.method} ${req.path}`);
};

// Express recognizes an error handler by its four parameters.
export const handleError: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    console.error("Error after the response started:", error);
    next(error);
    return;
  }

  const clientStatus = getClientErrorStatus(error);
  if (clientStatus !== undefined) {
    // http-errors sets `expose` when the message is safe to show to clients.
    sendError(res, clientStatus, error.expose ? error.message : undefined);
    return;
  }

  console.error("Unexpected error:", error);
  sendError(res, 500);
};
