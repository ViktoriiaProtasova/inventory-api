# Inventory API

Inventory management API for a small shop. It is currently a skeleton: it has a health check, but no tables or business endpoints.

## Requirements

- Node.js 24 or later
- npm

## Getting started

```bash
npm ci
npm run db:migrate
npm run dev
```

The server listens on <http://127.0.0.1:3000> and accepts requests only from this computer. Check that it works:

```bash
curl -i http://127.0.0.1:3000/health
```

## Configuration

All variables are optional. To change them, copy `.env.example` to `.env`.

| Variable        | Default               | Meaning                          |
| --------------- | --------------------- | -------------------------------- |
| `PORT`          | `3000`                | Port the server listens on       |
| `DATABASE_PATH` | `./data/inventory.db` | Path to the SQLite database file |

## Commands

| Command               | What it does                                            |
| --------------------- | ------------------------------------------------------- |
| `npm run dev`         | Starts the server and restarts it when a file changes   |
| `npm start`           | Starts the server                                       |
| `npm test`            | Runs the tests                                          |
| `npm run typecheck`   | Checks types                                            |
| `npm run lint`        | Checks lint rules and formatting without changing files |
| `npm run format`      | Fixes formatting and safe lint problems                 |
| `npm run db:generate` | Creates a migration from changes in `src/db/schema.ts`  |
| `npm run db:migrate`  | Applies migrations to the database file                 |

The server does not apply migrations on start. Run `npm run db:migrate` after you pull or create a migration.

## API

| Request                          | Status | Body                 |
| -------------------------------- | ------ | -------------------- |
| `GET /health`, database responds | 200    | `{"status":"ok"}`    |
| `GET /health`, database fails    | 503    | `{"status":"error"}` |

All other errors that the application returns use one format:

```json
{ "error": { "code": "NOT_FOUND", "message": "Cannot GET /missing" } }
```

Node.js rejects a request that it cannot parse, such as one with a malformed request line or too large headers, before it reaches the application. These 4xx responses have no JSON body.

## Project structure

Code is grouped by feature, and tests are next to the code they test.

- `src/health/`: health check
- `src/db/`: database connection, schema and migration runner
- `src/http/`: shared error handling
- `drizzle/`: generated migrations
- `docs/adr/`: architecture decisions
