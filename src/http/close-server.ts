import type { Server } from "node:http";

/**
 * Stops accepting connections and lets active requests finish. Connections
 * that are still open after `graceMs` are closed by force.
 */
export function closeServer(server: Server, graceMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => server.closeAllConnections(), graceMs);
    server.close((error) => {
      clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    });
  });
}
