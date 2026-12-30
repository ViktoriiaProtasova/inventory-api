# Inventory API

Inventory management API for a small shop. Employees can log in, and admins can create, list and deactivate employees. Admins can create, change and delete products and adjust stock balances. Every employee can view products with their stock balances, see which ones need reordering, record receipts and write-offs, and view the history of movements.

## Requirements

- Node.js 24.19 or later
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

## First admin

1. Copy `.env.example` to `.env`.
2. Set `ADMIN_USERNAME` and `ADMIN_PASSWORD` in `.env`.
3. Run `npm run db:migrate` if you have not done it yet: the script does not apply migrations.
4. Run `npm run admin:create`.
5. Clear `ADMIN_PASSWORD` in `.env`.

A username has 3 to 32 characters: Latin letters, digits, `.`, `_` and `-`. Letter case does not matter. A password has 12 to 128 characters. In `.env`, put the password in quotes if it contains `#` or spaces.

If any admin exists, the script changes nothing and exits with code 0. It never prints the password.

Keep two admins. There is no password reset, so if the only admin forgets the password, the only way to help is to edit the database. Create the second admin with [`POST /employees`](#employees).

## Configuration

The server needs none of these variables. To change them, copy `.env.example` to `.env`.

| Variable         | Default               | Meaning                                     |
| ---------------- | --------------------- | ------------------------------------------- |
| `NODE_ENV`       | `development`         | `development`, `test` or `production`       |
| `PORT`           | `3000`                | Port the server listens on                  |
| `DATABASE_PATH`  | `./data/inventory.db` | Path to the SQLite database file            |
| `ADMIN_USERNAME` | none                  | First admin, read only by `admin:create`    |
| `ADMIN_PASSWORD` | none                  | Their password, read only by `admin:create` |

**Warning:** the session cookie is `Secure` only when `NODE_ENV` is `production`. With any other value, browsers also send it over plain HTTP, where others on the network can read it.

## Commands

| Command                | What it does                                            |
| ---------------------- | ------------------------------------------------------- |
| `npm run dev`          | Starts the server and restarts it when a file changes   |
| `npm start`            | Starts the server                                       |
| `npm test`             | Runs the tests                                          |
| `npm run typecheck`    | Checks types                                            |
| `npm run lint`         | Checks lint rules and formatting without changing files |
| `npm run format`       | Fixes formatting and safe lint problems                 |
| `npm run db:generate`  | Creates a migration from changes in `src/db/schema.ts`  |
| `npm run db:migrate`   | Applies migrations to the database file                 |
| `npm run admin:create` | Creates the first admin                                 |

The server does not apply migrations on start. Run `npm run db:migrate` after you pull or create a migration.

## API

Every endpoint requires a session, except `GET /health` and `POST /auth/login`. Without a valid session, any other request returns 401, also for an unknown path. New routes are protected by default: `src/app.ts` checks the session once, before all of them.

| Request                          | Status | Body                 |
| -------------------------------- | ------ | -------------------- |
| `GET /health`, database responds | 200    | `{"status":"ok"}`    |
| `GET /health`, database fails    | 503    | `{"status":"error"}` |

### Login

```bash
curl -i http://127.0.0.1:3000/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"your password"}'
```

| Request                                                                                | Status | Body                                                       |
| -------------------------------------------------------------------------------------- | ------ | ---------------------------------------------------------- |
| `POST /auth/login`, correct credentials                                                | 200    | `{"id":1,"username":"admin","role":"admin","active":true}` |
| `POST /auth/login`, invalid JSON or a missing or non-string field                      | 400    | Error                                                      |
| `POST /auth/login`, unknown username or wrong password, or the employee is deactivated | 401    | Error, the same in all cases                               |

A successful login sets the `session` cookie for 7 days. Send the cookie with every other request. The session ends 7 days after login, and using it does not extend it.

If the login request sends the cookie of a valid session, the new session replaces that one. A successful login also deletes all expired sessions from the database. There is no background cleanup.

### Current employee

```bash
curl -i http://127.0.0.1:3000/auth/me -H 'Cookie: session=token from the login response'
```

| Request                             | Status | Body                                                       |
| ----------------------------------- | ------ | ---------------------------------------------------------- |
| `GET /auth/me`, valid session       | 200    | `{"id":1,"username":"admin","role":"admin","active":true}` |
| `GET /auth/me`, no or wrong session | 401    | Error                                                      |

### Logout

```bash
curl -i -X POST http://127.0.0.1:3000/auth/logout -H 'Cookie: session=token from the login response'
```

| Request                                  | Status | Body  |
| ---------------------------------------- | ------ | ----- |
| `POST /auth/logout`, valid session       | 204    | None  |
| `POST /auth/logout`, no or wrong session | 401    | Error |

Logout deletes the current session and clears the cookie. Other sessions of the same employee keep working.

### Employees

Only an admin can use these endpoints. Employees are deactivated, never deleted.

```bash
curl -i http://127.0.0.1:3000/employees \
  -H 'Cookie: session=token from the login response' \
  -H 'Content-Type: application/json' \
  -d '{"username":"taras","password":"initial password","role":"storekeeper"}'

curl -i http://127.0.0.1:3000/employees -H 'Cookie: session=token from the login response'

curl -i -X POST http://127.0.0.1:3000/employees/2/deactivate -H 'Cookie: session=token from the login response'
```

| Request                                                       | Status | Body                                                             |
| ------------------------------------------------------------- | ------ | ---------------------------------------------------------------- |
| `POST /employees`, valid values                               | 201    | `{"id":2,"username":"taras","role":"storekeeper","active":true}` |
| `POST /employees`, invalid JSON or values                     | 400    | Error                                                            |
| `POST /employees`, taken username                             | 409    | Error                                                            |
| `GET /employees`                                              | 200    | Array of all employees, in the same format                       |
| `POST /employees/:id/deactivate`                              | 204    | None, also if the employee is already deactivated                |
| `POST /employees/:id/deactivate`, own `id`                    | 409    | Error                                                            |
| `POST /employees/:id/deactivate`, unknown or non-integer `id` | 404    | Error                                                            |
| All, no or wrong session                                      | 401    | Error                                                            |
| All, session of a storekeeper                                 | 403    | Error                                                            |

`role` is `admin` or `storekeeper`. The username and password follow the rules in [First admin](#first-admin). The username is stored in lowercase, so names that differ only in letter case are the same. The new employee can log in immediately.

Deactivation ends all sessions of the employee immediately, and they cannot log in again. They stay in the list with `"active":false`, and their username stays taken. Admins cannot deactivate themselves, so at least one active admin always remains.

There is no password change and no reactivation. If the password of an employee was exposed, replace the employee:

1. Deactivate the employee, so that the exposed password stops working.
2. Create a new employee with the same role, a different username and a new password.

If it is the password of the only admin, create a second admin, log in as the second one and deactivate the first.

### Products

Only an admin can create, change and delete products. Both roles can view them with their stock balances and see which ones need reordering. A product that has movements keeps its unit and cannot be deleted, so that history keeps its meaning.

```bash
curl -i http://127.0.0.1:3000/products \
  -H 'Cookie: session=token from the login response' \
  -H 'Content-Type: application/json' \
  -d '{"sku":"ab-1","name":"Green tea","unit":"g","minimumStock":100}'

curl -i http://127.0.0.1:3000/products -H 'Cookie: session=token from the login response'

curl -i http://127.0.0.1:3000/products/1 -H 'Cookie: session=token from the login response'

curl -i -X PATCH http://127.0.0.1:3000/products/1 \
  -H 'Cookie: session=token from the login response' \
  -H 'Content-Type: application/json' \
  -d '{"name":"Black tea"}'

curl -i -X DELETE http://127.0.0.1:3000/products/1 -H 'Cookie: session=token from the login response'
```

| Request                                                          | Status | Body                                                                                                          |
| ---------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------- |
| `POST /products`, valid values                                   | 201    | `{"id":1,"sku":"AB-1","name":"Green tea","unit":"g","minimumStock":100,"stockBalance":0,"needsReorder":true}` |
| `POST /products`, invalid JSON or values                         | 400    | Error                                                                                                         |
| `POST /products`, session of a storekeeper                       | 403    | Error                                                                                                         |
| `POST /products`, taken SKU                                      | 409    | Error                                                                                                         |
| `GET /products`                                                  | 200    | Array of all products sorted by `id`, in the same format                                                      |
| `GET /products/:id`                                              | 200    | One product, in the same format                                                                               |
| `GET /products/:id`, unknown or non-integer `id`                 | 404    | Error                                                                                                         |
| `PATCH /products/:id`, valid values                              | 200    | The changed product, in the same format                                                                       |
| `PATCH /products/:id`, invalid JSON or values, or no known field | 400    | Error                                                                                                         |
| `PATCH /products/:id`, SKU taken by another product              | 409    | Error                                                                                                         |
| `PATCH /products/:id`, different `unit`, product has movements   | 409    | Error                                                                                                         |
| `DELETE /products/:id`, product without movements                | 204    | None                                                                                                          |
| `DELETE /products/:id`, product has movements                    | 409    | Error                                                                                                         |
| `PATCH` and `DELETE`, session of a storekeeper                   | 403    | Error                                                                                                         |
| `PATCH` and `DELETE`, unknown or non-integer `id`                | 404    | Error                                                                                                         |
| All, no or wrong session                                         | 401    | Error                                                                                                         |

- `sku` has 1 to 32 characters: Latin letters, digits, `.`, `_` and `-`. It is stored in uppercase and is unique, so `ab-1` and `AB-1` are the same SKU.
- `name` has 1 to 200 characters. Spaces at both ends are removed. Several products can have the same name.
- `unit` is `pcs`, `g`, `ml` or `cm`.
- `minimumStock` is an integer of 1 or more, or `null`. It is optional and is `null` when it is not sent on creation. `PATCH` with `"minimumStock":null` removes it.
- `stockBalance` is the sum of the movements of the product. It is 0 for a product without movements.
- `needsReorder` is `true` when `minimumStock` is set and `stockBalance` is lower than it. Otherwise, also when they are equal, it is `false`. The server calculates it, so a value sent in the body has no effect.
- `PATCH` accepts `sku`, `name`, `unit` and `minimumStock`, and changes only the fields that were sent. Changing the unit does not convert `minimumStock`. Sending the current SKU, in any letter case, or the current unit is allowed. If it returns an error, nothing changes, including the other fields sent.
- The SKU of a deleted product can be used again. Its `id` is never given to another product.

### Movements

Both roles can record receipts and write-offs and view the history. Only an admin can record adjustments. A receipt adds goods to the stock balance of a product, and a write-off takes them off. An adjustment corrects a mistake, up or down, and the original movement stays in the history. The stock balance never becomes negative. Movements are permanent: no endpoint changes or deletes them.

```bash
curl -i http://127.0.0.1:3000/products/1/receipts \
  -H 'Cookie: session=token from the login response' \
  -H 'Content-Type: application/json' \
  -d '{"quantity":10,"reason":"Supplier"}'

curl -i http://127.0.0.1:3000/products/1/write-offs \
  -H 'Cookie: session=token from the login response' \
  -H 'Content-Type: application/json' \
  -d '{"quantity":4,"reason":"Damaged"}'

curl -i http://127.0.0.1:3000/products/1/adjustments \
  -H 'Cookie: session=token from the login response' \
  -H 'Content-Type: application/json' \
  -d '{"quantity":-2,"reason":"Counted again"}'

curl -i http://127.0.0.1:3000/products/1/movements -H 'Cookie: session=token from the login response'
```

| Request                                                      | Status | Body                                                                                                                                                              |
| ------------------------------------------------------------ | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /products/:id/receipts`, valid values                  | 201    | `{"id":1,"productId":1,"type":"receipt","quantity":10,"reason":"Supplier","createdAt":"2026-12-30T10:15:00.000Z","employee":{"id":2,"username":"taras"}}`         |
| `POST /products/:id/receipts`, invalid JSON or values        | 400    | Error                                                                                                                                                             |
| `POST /products/:id/write-offs`, valid values                | 201    | `{"id":2,"productId":1,"type":"write-off","quantity":-4,"reason":"Damaged","createdAt":"2026-12-30T10:20:00.000Z","employee":{"id":2,"username":"taras"}}`        |
| `POST /products/:id/write-offs`, invalid JSON or values      | 400    | Error                                                                                                                                                             |
| `POST /products/:id/write-offs`, more than the stock balance | 409    | Error                                                                                                                                                             |
| `POST /products/:id/adjustments`, valid values               | 201    | `{"id":3,"productId":1,"type":"adjustment","quantity":-2,"reason":"Counted again","createdAt":"2026-12-30T10:25:00.000Z","employee":{"id":1,"username":"admin"}}` |
| `POST /products/:id/adjustments`, invalid JSON or values     | 400    | Error                                                                                                                                                             |
| `POST /products/:id/adjustments`, session of a storekeeper   | 403    | Error                                                                                                                                                             |
| `POST /products/:id/adjustments`, below a stock balance of 0 | 409    | Error                                                                                                                                                             |
| `GET /products/:id/movements`                                | 200    | Array of all movements of the product, newest first, in the same format                                                                                           |
| All, unknown or non-integer `id`                             | 404    | Error                                                                                                                                                             |
| All, no or wrong session                                     | 401    | Error                                                                                                                                                             |

- `quantity` in a request for a receipt or a write-off is an integer from 1 to 1,000,000. For an adjustment, it is an integer from -1,000,000 to 1,000,000, except 0.
- `quantity` in a response is negative for a write-off and keeps its sign for an adjustment, so the sum of the quantities is the stock balance.
- The 409 error names the current stock balance, and nothing is recorded.
- `reason` has at most 500 characters. Spaces at both ends are removed. It is optional for a receipt and a write-off, where an empty reason is stored as `null`. It is required for an adjustment and must not be empty.
- `createdAt` is set by the server, in UTC.
- `employee` is the author: the employee of the session. An author sent in the body has no effect.

### Errors

All other errors that the application returns use one format:

```json
{ "error": { "code": "NOT_FOUND", "message": "Cannot GET /missing" } }
```

Node.js rejects a request that it cannot parse, such as one with a malformed request line or too large headers, before it reaches the application. These 4xx responses have no JSON body.

## Project structure

Code is grouped by feature, and tests are next to the code they test.

- `src/auth/`: login, logout, sessions, access rules and password hashing
- `src/employees/`: creating, listing and deactivating employees, username and password rules, first admin script
- `src/products/`: creating, changing, deleting and viewing products with their stock balances
- `src/movements/`: recording receipts, write-offs and adjustments, and viewing the history of movements
- `src/health/`: health check
- `src/db/`: database connection, schema and migration runner
- `src/http/`: shared error handling and `id` validation
- `drizzle/`: generated migrations
- `docs/adr/`: architecture decisions
