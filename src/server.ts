import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { closeDatabase, openDatabase } from "./db/database.ts";
import { closeServer } from "./http/close-server.ts";

const HOST = "127.0.0.1";
const SHUTDOWN_GRACE_MS = 3000;

function prepareOrExit() {
  try {
    const config = loadConfig(process.env);
    return { config, db: openDatabase(config.databasePath) };
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

const { config, db } = prepareOrExit();
const { port } = config;

const server = createApp(db, config).listen(port, HOST, (error) => {
  if (error) {
    console.error("Server failed to start:", error.message);
    closeDatabase(db);
    process.exitCode = 1;
    return;
  }
  console.log(`Server is listening on http://${HOST}:${port}`);
});

async function shutDown(): Promise<void> {
  console.log("Shutting down");
  try {
    await closeServer(server, SHUTDOWN_GRACE_MS);
  } catch (error) {
    console.error("Server failed to close:", error);
    process.exitCode = 1;
  } finally {
    closeDatabase(db);
  }
}

process.once("SIGINT", shutDown);
process.once("SIGTERM", shutDown);
