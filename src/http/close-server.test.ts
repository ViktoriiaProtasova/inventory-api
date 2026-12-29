import { once } from "node:events";
import { createServer, type RequestListener } from "node:http";
import { type AddressInfo, connect } from "node:net";
import { expect, it, onTestFinished } from "vitest";
import { closeServer } from "./close-server.ts";

async function startServer(listener: RequestListener) {
  const server = createServer(listener).listen(0, "127.0.0.1");
  onTestFinished(() => server.closeAllConnections());
  await once(server, "listening");
  return { server, port: (server.address() as AddressInfo).port };
}

it.each([
  ["sent nothing", ""],
  [
    "sent half a request",
    "POST / HTTP/1.1\r\nHost: a\r\nContent-Length: 9\r\n\r\n{",
  ],
])("closes a connection that %s", async (_name, data) => {
  const { server, port } = await startServer((req) => req.resume());
  const accepted = once(server, "connection");
  const socket = connect(port, "127.0.0.1");
  socket.on("error", () => {});
  await accepted;
  if (data) {
    const received = once(server, "request");
    socket.write(data);
    await received;
  }

  await closeServer(server, 50);

  expect(server.listening).toBe(false);
});

it("lets an active request finish", async () => {
  const { server, port } = await startServer((_req, res) => {
    res.setHeader("Connection", "close");
    setTimeout(() => res.end("done"), 100);
  });
  const received = once(server, "request");
  const response = fetch(`http://127.0.0.1:${port}`);
  await received;

  await closeServer(server, 3000);

  expect(await (await response).text()).toBe("done");
});
