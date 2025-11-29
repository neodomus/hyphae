# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Role-based access control (RBAC) for endpoints via `allowed_roles` configuration
- Token roles support via `roles` array in token configuration
- `warn` log level in structured logger

### Changed
- Improved 403 error message for unauthorized endpoint access

### Security
- Isolated Content Security Policy (CSP) for Swagger UI routes

## [1.0.0] - 2024-11-28

### Added
- Initial release of Hyphae Middleware
- JSON-driven endpoint configuration via `config.json`
- Multi-database support (SQLite, MySQL, PostgreSQL, Oracle) via Knex.js
- Bearer token authentication with validity windows
- Rate limiting (per-token and per-route)
- Live configuration reload without server restart
- Automatic CRUD endpoint generation from database tables (`npm run discover`)
- OpenAPI/Swagger documentation generation (`npm run docs:build`)
- CSV file reader endpoint (`type: "csv"`)
- Upstream API proxy (`type: "api"`)
- Response schema validation via Ajv
- Prometheus metrics endpoint (`/metrics`)
- Health check endpoints (`/health`, `/ready`)
- Structured JSON logging with Pino
- Request ID correlation (`X-Request-Id`)
- Log rotation (daily, 10MB chunks)
- Administrative CLI (`hyphae-cli`)
  - Configuration validation
  - Database migrations and seeds
  - Endpoint reporting
- Transaction support for multi-operation endpoints
- Response size limiting (`max_payload_bytes`)
- GitHub Actions CI/CD pipeline
- Dependabot integration for dependency updates
- Comprehensive test suite with Jest and Supertest

### Security
- Helmet.js integration with strict CSP
- CORS whitelist configuration
- SQL injection prevention via parameterized queries
- Request payload size limiting (1MB default)

[Unreleased]: https://github.com/neodomus/hyphae-middleware/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/neodomus/hyphae-middleware/releases/tag/v1.0.0
