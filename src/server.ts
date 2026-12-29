import { createApp } from "./app.ts";
import { type Config, loadConfig } from "./config.ts";
import { openDatabase } from "./db/database.ts";

const HOST = "127.0.0.1";

function readConfigOrExit(): Config {
  try {
    return loadConfig(process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

const config = readConfigOrExit();
const db = openDatabase(config.databasePath);

const server = createApp(db).listen(config.port, HOST, (error) => {
  if (error) {
    console.error("Server failed to start:", error.message);
    db.$client.close();
    process.exitCode = 1;
    return;
  }
  console.log(`Server is listening on http://${HOST}:${config.port}`);
});

function shutDown(): void {
  console.log("Shutting down");
  server.close(() => {
    db.$client.close();
  });
}

process.once("SIGINT", shutDown);
process.once("SIGTERM", shutDown);
