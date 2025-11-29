# Hyphae Middleware User Guide

This guide explains how to use the middleware, from file configuration to consuming the REST endpoints.

## 1. Overall Workflow
1. Configure the environment (`.env` and `config.json`).
2. Initialize the reference database with Knex migrations/seeds (optional but recommended for local testing).
3. Generate the OpenAPI file with `npm run docs:build` (or keep `npm run docs:watch` running during development).
4. Start the server with `npm start`.
5. Consume the defined HTTP endpoints (Bearer authentication required).
6. Explore the interactive documentation at `http://localhost:3000/docs`.

## 2. `.env` file
Default location: `backend/.env`

Available fields:
- `db_driver` *(required)*: database driver (`sqlite`, `mysql`, `pg`, `oracle`, etc.).
- `db_address` *(required)*: connection string. Examples:
  - SQLite: `../db/app.db`
  - MySQL/PostgreSQL: `host:port` (for example `localhost:5432`)
- `db_database`: database name (MySQL/PostgreSQL). Leave empty for SQLite.
- `db_username`, `db_password`: credentials when needed.
- `db_pool_min`, `db_pool_max`: minimum/maximum pool size (defaults to 1 and 5).
- `charset`: connection charset (for example `utf8mb4`).
- `ssl_mode`: `none`, `require`, etc., depending on the driver.
- `log_file` *(required)*: log file path (for example `../logs/middleware.log`).
- `log_level`: `1` (log every request) or `2` (log only payloads/errors).
- `db_connection_timeout`: maximum wait time (ms) for the initial connection (default 5000).
- `base_url` *(required)*: public/base URL used in documentation and integrations.
- `cors_origins`: comma-separated list of allowed origins (for example `http://localhost:3000,https://app.example.com`). Use `*` to allow any origin.
- `PORT`: HTTP port (optional; defaults to 3000).

**SQLite example:**
```
db_driver=sqlite
db_address=../db/app.db
log_file=../logs/middleware.log
log_level=1
db_pool_min=1
db_pool_max=5
base_url=http://localhost:3000
```

**PostgreSQL example:**
```
db_driver=pg
db_address=localhost
db_database=hyphae
db_username=hyphae_user
db_password=supersecret
log_file=../logs/middleware.log
ssl_mode=none
base_url=https://middleware.example.com
```

> **Important:** Update directory permissions so the Node process can write to `db/` and `logs/`.
> JSON requests larger than **1 MB** are rejected (default `express.json` limit).

## 3. `config.json`
Default location: `backend/config.json`

> On every startup the file is validated against an Ajv schema. Error messages point to the invalid field (for example `/endpoints/0/request/1/format`). Fix the issue before restarting the server.
> Legacy properties such as `general_data.base_url` are no longer accepted—define `base_url` exclusively in `.env`.
> While the server is running, `config.json` is watched and reloaded automatically. Valid updates swap the router and tokens without downtime; invalid or partially written files keep the previous configuration active and emit a `config-reload` error log.
> Set `response_schema` on any endpoint that needs contract enforcement. The referenced JSON Schema (stored in `src/schemas/response`) is applied to successful responses; mismatches return HTTP 500 with details and block invalid payloads from reaching clients.

### General structure
```json
{
  "general_data": {
    "system_name": "Hyphae Middleware",
    "root": "/api",
    "tokens": [
      {
        "token": "hyphae-token-development",
        "valid_from": "2020-01-01T00:00:00Z",
        "valid_to": "2099-12-31T23:59:59Z",
        "roles": ["admin", "user"]
      }
    ],
    "default_rate_limit": {
      "window": "1m",
      "max": 120
    }
  },
  "endpoints": [
    {
      "endpoint": "users",
      "path": "/users",
      "verb": "GET",
      "type": "table",
      "query_name": "users",
      "description": "List registered users",
      "rate_limit": {
        "window": "1m",
        "max": 300
      },
      "request": [
        { "name": "id", "source": "query", "format": "int" }
      ],
      "query_fields": [
        { "name": "id", "scope": "where", "value": "{id}" }
      ]
    },
    {
      "endpoint": "users-create",
      "path": "/users",
      "verb": "POST",
      "type": "table",
      "query_name": "users",
      "allowed_roles": ["admin"],
      "description": "Create a new user (admin only)"
    }
  ]
}
```

#### `general_data`
- `system_name`: label shown in logs/Swagger.
- `root`: route prefix (must start with `/`).
- `tokens`: list of valid tokens with validity window (`valid_from`, `valid_to` in ISO8601) and optional `roles` array.
- `default_rate_limit`: default rate limit (`window`: interval, `max`: requests per token/route).

##### Token roles
Each token can optionally define a `roles` array:
```json
{
  "token": "admin-token",
  "valid_from": "2024-01-01T00:00:00Z",
  "valid_to": "2099-12-31T23:59:59Z",
  "roles": ["admin", "user"]
}
```
Roles are arbitrary strings that you define based on your application needs (e.g., `admin`, `user`, `reader`, `writer`).

#### `endpoints`
Each object describes a REST endpoint:
- `endpoint`: internal identifier.
- `path`: HTTP path (supports Express-style `:param`).
- `verb`: HTTP method (`GET`, `POST`, `PUT`, `DELETE`, `CALL`).
- `type`: backend type (`table`, `view`, `procedure`) or external integration (`api`).
- `query_name`: target table/view/procedure.
- `description`: text displayed in Swagger.
- `allowed_roles`: optional array of roles required to access this endpoint (see [Role-based access control](#role-based-access-control)).
- `rate_limit`: optional override for the default limit.
- `transaction`: optional; when `true`, runs the endpoint operations inside a Knex transaction, rolling back on errors.
- `max_payload_bytes`: optional integer that limits the size of the JSON response (bytes). If exceeded, the middleware returns 413 Payload Too Large.
- `request`: input rules for each field:
  - `name`: name in JSON/params/header.
  - `mandatory`: `Y`/`N`.
  - `format`: type (`int`, `date`, `regex:...`, etc.).
  - `source`: origin (`query`, `body`, `params`, `headers`).
- `query_fields`: mapping to the SQL query:
  - `name`: database column.
  - `scope`: `where`, `value`, `set`, etc.
  - `value`: supports `{placeholder}` templating.
  - `operator`: `=`, `like`, `>`, etc.
  - `default`: default value when missing.

##### `api` endpoints
When `type` is `api`, the middleware proxies the request to an external service defined in `upstream`:

- `upstream.base_url` *(required)*: downstream base URL.
- `upstream.path`: optional relative path (supports `{placeholders}` based on validated fields). When omitted, the endpoint `path` is reused with `:param` converted to `{param}`.
- `upstream.method`: method for the upstream call (defaults to `verb`).
- `upstream.headers`: array of `{ name, value }` header definitions (`value` accepts `{placeholders}`), useful for API keys.
- `upstream.query`: array `{ name, value }` to build the upstream query string.
- `upstream.body`: JSON structure (objects/arrays/strings) with placeholders; used for verbs that send a body.
- `upstream.timeout`: timeout in milliseconds (default 10000).
- `upstream.response_path`: dot notation path for selecting part of the upstream JSON response.
- `upstream.forward_headers`: list of headers to expose in `response.meta.upstreamHeaders`.
- `upstream.forward_status`: when `true`, propagates the upstream HTTP status (otherwise non-2xx becomes 502/504).

> For multi-step endpoints (for example inserting into related tables), enable `transaction: true` to ensure atomicity and automatic rollback if something fails.
> Responses exceeding `max_payload_bytes` return 413 with the message `response payload exceeds configured limit`.

### Automatic table discovery (CLI)

The `npm run discover` command inspects the database defined in `.env`, finds available tables, and generates CRUD endpoints (GET/POST/PUT/DELETE) for each one, updating `config.json` when required.

- `npm run discover` — generates endpoints for all detected tables
- `npm run discover users,cars` — limits generation to the provided tables (comma-separated)
- `npm run discover -- --dry-run users` — prints the output without modifying any files

If an endpoint with the same `path` + `verb` already exists in `config.json`, it is preserved and generation is skipped to avoid duplicates. The created endpoints follow the default pattern (`/table`, `/table/:id`, etc.) and assume `id` (or the first field ending with `_id`) is the primary key.

Responses from `api` endpoints keep the `{ status, data, meta }` format. The `meta` object includes `upstreamStatus`, `rowsAffected` (for array lengths when applicable), and `upstreamHeaders` when configured.

## 4. Bootstrapping and Validation
1. Prepare the database with the available scripts:
  ```bash
  npm run db:reset   # rollback + migrate + seed
  # or run individual commands
  npm run migrate
  npm run seed
  ```
  These scripts apply `backend/db/migrations` and `backend/db/seeds` using the driver defined in `.env`.
2. Run `npm start` from the `backend` directory. Boot fails if `config.json` is invalid, and Ajv returns the detailed error.
3. Send a test request:
   ```bash
   curl -H "Authorization: Bearer hyphae-token-development" http://localhost:3000/api/users
   ```
4. Check logs in `logs/middleware.log` (format `timestamp<TAB>route<TAB>status<TAB>message`).
5. Optionally, hit `http://localhost:3000/health` and `http://localhost:3000/ready` to validate liveness/readiness without authentication.

## 5. Consuming the Endpoints
- Use any HTTP client (curl, Postman, Insomnia) with an `Authorization` header containing a valid token.
- Request bodies must be JSON (when applicable) and responses follow the standard format:
```json
{
  "status": "success",
  "data": {"...": "..."},
  "meta": { "rowsAffected": 1, "requestId": "8f7a4c68-7a06-41fd-8b9a-1c4b7c6ff8a4" }
}
```
Errors look like:
```json
{
  "status": "error",
  "error": {
    "message": "problem description",
    "details": ["field X is required"]
  }
  },
  "meta": { "requestId": "8f7a4c68-7a06-41fd-8b9a-1c4b7c6ff8a4" }
}
```
- The middleware accepts an optional `X-Request-Id` header. When supplied (or auto-generated), it is propagated back via the same header and surfaced as `meta.requestId` in responses for easy log correlation.

## 6. Swagger documentation
- Visit `http://localhost:3000/docs` while the server is running.
- Explore routes, parameters, examples, and standardized responses.
- Regenerate `backend/doc/openapi.yml` with `npm run docs:build` whenever `config.json` changes (or keep `npm run docs:watch` running for automatic regeneration).
- In development the Swagger loader refreshes on every request, so you do not need to restart the server after rebuilding the YAML.

## 7. Troubleshooting tips
- **401 Unauthorized:** check the token value or its validity window (`valid_from`/`valid_to`).
- **403 Forbidden:** the token does not have the required role for this endpoint. Check `allowed_roles` on the endpoint and `roles` on your token.
- **429 Rate Limit:** lower the request frequency or adjust the `rate_limit` configuration.
- **Connection failures:** confirm `db_driver`, credentials, and database availability—logs provide further clues.
- **Invalid fields:** review the endpoint `request` definition in `config.json` and ensure payloads match the expected format.

## 8. Role-based access control
The middleware supports granular access control through roles:

### Defining token roles
Add a `roles` array to each token in `general_data.tokens`:
```json
{
  "token": "admin-token-abc123",
  "valid_from": "2024-01-01T00:00:00Z",
  "valid_to": "2099-12-31T23:59:59Z",
  "roles": ["admin", "user"]
}
```

### Restricting endpoints
Add `allowed_roles` to any endpoint that should be restricted:
```json
{
  "endpoint": "users-create",
  "path": "/users",
  "verb": "POST",
  "type": "table",
  "query_name": "users",
  "allowed_roles": ["admin"],
  "description": "Create a new user (admin only)"
}
```

### How it works
- If an endpoint has `allowed_roles`, the middleware checks if the requesting token has **at least one** matching role.
- If the token lacks a required role, the middleware returns **403 Forbidden** with the message: `"access denied: your token does not have permission to access this endpoint"`.
- Endpoints without `allowed_roles` are accessible by any authenticated token.
- Tokens without `roles` (or with an empty array) can only access endpoints that have no `allowed_roles` restriction.

### Example error response
```json
{
  "status": "error",
  "error": {
    "message": "access denied: your token does not have permission to access this endpoint"
  },
  "meta": {
    "requestId": "8f7a4c68-7a06-41fd-8b9a-1c4b7c6ff8a4"
  }
}
```

## 9. Advanced customization
- Add new endpoints by duplicating existing structures in `config.json`.
- To call stored procedures, use `verb: "CALL"` and define `query_fields` in the order of the procedure parameters.
- Maintain separate `.env` files per environment (e.g., `.env.production`) and load them with external tooling.

## 10. Housekeeping and maintenance
- Rotate logs regularly. The structured logger relies on `rotating-file-stream` to create daily (10 MB) files and falls back to append-only logging if rotation is unavailable.
- Back up the SQLite database (`db/app.db`) before upgrades or use `npm run migrate:rollback` to revert recent changes.
- Periodically update dependencies with `npm outdated` / `npm update`.

## 11. Observability
- `GET /health`: returns the overall status (`ok`), uptime in seconds, and an ISO timestamp—ideal for liveness probes.
- `GET /ready`: checks critical dependencies (database). On failure it responds with 503 and error details.
- `GET /metrics`: exposes Prometheus metrics (`text/plain`). Includes default Node process metrics and the `http_request_duration_seconds` histogram by method/route/status.
- These routes are public to simplify orchestration integrations; secure them externally in production if needed.

## 12. CSV reader endpoint
- `POST /files/csv/read` accepts a JSON body with `path`, optional `delimiter`, and `hasHeader` to parse CSV files located on the server.
- When `hasHeader` is `true` (default), rows are returned as dictionaries keyed by the header columns; otherwise, each record becomes a dictionary keyed by zero-based column indexes.
- Metadata (`meta.path`, `meta.delimiter`, `meta.hasHeader`, `rowsAffected`) is included to help trace data origins and audit usage.
- Use this endpoint for quick ingestion of operational feeds without building dedicated pipelines.

## 13. Administrative CLI (`hyphae-cli`)
- Available after `npm install` as `npx --no-install hyphae-cli` or `npm run cli -- <command>` inside the `backend` directory.
- `hyphae-cli validate` runs the same Ajv checks used at runtime to ensure `.env` and `config.json` are healthy before deployment.
- Database helpers mirror the existing npm scripts: `db migrate`, `db rollback`, `db seed`, and `db reset`.
- `hyphae-cli endpoints report` summarises endpoints by verb/type and prints a table; add `--json` for machine-readable output in CI/CD pipelines.
- All commands share the runtime Knex configuration, so results match production behaviour.

## 14. Variables
- Add a table dedicated to storing variables. Supported types include varchar, int, float, double, and text for JSON blobs.
- `GET /vars/<variable_name>`: returns the stored value for a variable. Variables can use any of the supported data types above.

## 15. Continuous integration
- The repository ships with `.github/workflows/ci.yml`, running on pushes and pull requests targeting `main`.
- Each run installs dependencies with `npm ci`, executes `npm run lint`, and completes the Jest suite via `npm test`.
- Dependabot (`.github/dependabot.yml`) raises weekly update PRs for npm packages and GitHub Actions, keeping the toolchain patched.
- Monitor the Actions tab after creating branches to ensure new changes stay green before merging.