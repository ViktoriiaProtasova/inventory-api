import { once } from "node:events";
import { request as httpRequest, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import type { Express } from "express";
import { onTestFinished } from "vitest";

/**
 * Sends a request, POST by default, without its body and waits until the
 * session check has let it through. `finish` sends the body and returns the
 * response status.
 */
export async function startRequest(
  app: Express,
  path: string,
  cookie: string,
  body: object = {},
  method: "POST" | "PATCH" | "DELETE" = "POST",
) {
  const server = app.listen(0, "127.0.0.1");
  onTestFinished(() => {
    server.close();
  });
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  const content = JSON.stringify(body);
  const req = httpRequest({
    host: "127.0.0.1",
    port,
    path,
    method,
    agent: false,
    headers: {
      Cookie: cookie,
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(content),
      Expect: "100-continue",
    },
  });
  req.flushHeaders();
  // Node.js sends "100 Continue" and then runs the application synchronously up
  // to the body parser, which waits for the body.
  await once(req, "continue");
  return {
    async finish() {
      const response = once(req, "response");
      req.end(content);
      const [message] = (await response) as [IncomingMessage];
      message.resume();
      return message.statusCode;
    },
  };
}
