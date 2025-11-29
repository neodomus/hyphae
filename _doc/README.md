# Installing Hyphae Middleware

This guide walks through preparing and running the middleware after cloning the repository with `git clone`.

## 1. Prerequisites
- Node.js 18 or newer and npm 9 or newer
- Native build tools for optional dependencies (make, gcc, g++)
- Git installed

## 2. Clone the repository
```bash
git clone <REPOSITORY_URL>
cd hyphae-middleware
```

## 3. Configure environment and dependencies
1. Install backend dependencies:
   ```bash
   cd backend
   npm install
   ```
2. Copy and adjust the `.env` file as needed (the project ships with an example). Make sure `db_driver`, `db_address`, `log_file`, `base_url`, `cors_origins`, and other fields match the target environment. The loader normalizes these values once at startup and shares them through `runtimeConfig`, so helpers like the CSV reader consume the resolved settings without re-reading the file.
3. Update `config.json` if you need to change tokens, rate limits, or endpoints. The file is validated at startup via [Ajv](https://ajv.js.org/); structural issues cause the boot process to fail with a detailed error. Endpoints that perform multiple operations can set `transaction: true` so the request runs inside a Knex transaction; use `max_payload_bytes` to cap the maximum JSON response size.

## 4. Prepare the database (migrations + seeds)
1. Ensure the `db/` directory is writable. For SQLite (default), the `db/app.db` file is recreated automatically.
2. Run migrations and seeds via npm scripts:
   ```bash
   npm run migrate       # applies migrations in backend/db/migrations
   npm run seed          # runs seeds in backend/db/seeds
   ```
   For a full reset cycle (rollback, migrate, and seed in sequence), use:
   ```bash
   npm run db:reset
   ```
   These scripts use the Knex CLI pointing to `backend/knexfile.js`, ensuring parity between development and production.

## 5. Automatic table discovery (optional)
```bash
npm run discover            # generates CRUD for every visible table
npm run discover users,cars # restricts generation to the provided tables
npm run discover -- users   # same as above, arguments after --
npm run discover -- --dry-run users # previews the changes without writing
```
The script connects to the database defined in `.env`, inspects columns, and updates `config.json` with CRUD endpoints for each table when needed. If an endpoint with the same `path`/`verb` already exists, it is preserved. The default mode writes updates to the file; use `--dry-run` to review the output before applying.

## 6. Run automated tests
```bash
npm test
```
Jest executes integration tests with Supertest using the freshly prepared SQLite database.

## 7. Generate the OpenAPI documentation
```bash
npm run docs:build
```
This command converts `config.json` into `backend/doc/openapi.yml`. To regenerate automatically while developing, use `npm run docs:watch` (rebuilds whenever `config.json` changes).

## 8. Start the server
```bash
npm start
```
The service listens on the port defined by `PORT` (default 3000). Swagger documentation is available at `http://localhost:3000/docs`.

> The middleware accepts JSON payloads up to **1 MB** per request; increase the limit in code if you need more.

### Observability endpoints
- `GET /health` — liveness probe (no authentication required).
- `GET /ready` — checks critical dependencies (returns 503 when unavailable).
- `GET /metrics` — exposes Prometheus metrics (`text/plain`).

## 9. Structured logging and request correlation
- The middleware now uses [Pino](https://getpino.io) to emit JSON logs enriched with `route`, `statusCode`, and (when available) `requestId`.
- A `X-Request-Id` middleware accepts incoming identifiers or generates UUIDv4 values, propagating them to responses and log entries for traceability.
- Log rotation is handled automatically (daily, 10 MB chunks) through `rotating-file-stream`; if the transport is unavailable the logger falls back to a single rolling file, ready for OS-level rotation (e.g., logrotate).
- Clients can supply their own `X-Request-Id` header to correlate distributed traces; the value is echoed back in responses and surfaced through the `meta.requestId` field returned by API endpoints.

## 10. Live config reload
- `config.json` is watched at runtime. When the file changes, the middleware validates the new structure (Ajv), rebuilds the router, and refreshes bearer tokens without restarting the process.
- Changes to `general_data.root` remount the router automatically; requests start using the new prefix as soon as the update completes.
- Invalid or partial updates keep the last known-good configuration active and emit a structured error log (`config-reload`). Watch the logs to confirm reload success (`config.json reloaded`).

## 11. Resposta validada e erros upstream
- Endpoints podem declarar `response_schema` em `config.json`. Quando configurado, o payload retornado passa por validação Ajv antes de ser enviado ao cliente.
- Schemas ficam em `src/schemas/response` e são versionados como JSON Schema draft-07; alterações inválidas derrubam o reload com logs descritivos.
- Chamadas a serviços externos (`type: "api"`) agora padronizam erros: o middleware retorna `status: error`, inclui `meta.upstreamStatus`, `meta.upstreamUrl` e repassa cabeçalhos whitelistados em `meta.upstreamHeaders`.
- Erros de rede/timeout produzem 502/504 com mensagem consistente (`UpstreamResponseError`). Logs estruturados incluem o contexto para troubleshooting.

## 12. CSV reader endpoint
- `POST /files/csv/read` (exposed under `/api`) receives `{ path, delimiter?, hasHeader? }` in the request body and streams the CSV through the middleware.
- When `hasHeader` is `true` (default), the first row becomes object keys and the endpoint returns an array of dictionaries.
- Without a header, rows are returned as dictionaries keyed by the zero-based column index, simplifying downstream handling even without named columns.
- Responses include metadata (`meta.path`, `meta.delimiter`, `meta.hasHeader`, and derived `rowsAffected`) to aid auditing and troubleshooting.
- Parsing leverages `csv-parse`, supporting custom delimiters and trimming empty lines.

## 13. Administrative CLI (`hyphae-cli`)
- After running `npm install`, the CLI is available as `npx --no-install hyphae-cli` or via `npm run cli -- <command>` within the `backend` folder.
- `hyphae-cli validate` loads `.env` and `config.json`, reporting detailed schema violations when something is misconfigured.
- Database helpers: `hyphae-cli db migrate`, `hyphae-cli db rollback`, `hyphae-cli db seed`, and `hyphae-cli db reset` (equivalent to the init script).
- Endpoint reporting: `hyphae-cli endpoints report` prints counts per verb/type and renders a table; append `--json` to pipe machine-readable output in CI/CD pipelines.
- All commands rely on the same Ajv validators and Knex settings used by the runtime, so results match production behaviour.

## 14. Continuous integration
- GitHub Actions workflow (`.github/workflows/ci.yml`) runs on every push and pull request against `main`, using Node.js 18.x and 20.x.
- Each job executes `npm ci`, `npm run lint`, and `npm test` from the `backend` directory to mirror production checks.
- Dependency updates are automated through Dependabot (`.github/dependabot.yml`) with weekly schedules for npm packages and GitHub Actions.
- Failing jobs block merges, providing fast feedback on regressions and lint violations.
- The workflow caches npm dependencies using `actions/setup-node` for faster subsequent builds.

## 15. Next steps
- Adjust `.env` for other databases (`mysql`, `pgsql`, `oracle`, etc.) and install the appropriate drivers. Knex migrations are driver-agnostic and apply to the selected database.
- Regenerate `doc/openapi.yml` with `npm run docs:build` whenever you add or change endpoints.
- Configure log destinations (file location and rotation) according to your production standards.
- Create `type: "api"` entries in `config.json` to call external services through the proxy, using the `upstream` fields (`base_url`, headers, timeouts, `response_path`, etc.).
