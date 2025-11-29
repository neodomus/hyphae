# Hyphae Middleware

[![CI](https://github.com/neodomus/hyphae-middleware/actions/workflows/ci.yml/badge.svg)](https://github.com/neodomus/hyphae-middleware/actions/workflows/ci.yml)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18.0.0-brightgreen)](https://nodejs.org/)
[![License: ISC](https://img.shields.io/badge/License-ISC-blue.svg)](LICENSE)

A highly configurable Express middleware that transforms JSON configuration files into fully functional REST APIs. Define your endpoints, authentication, rate limiting, and database operations declaratively—no code required.

## ✨ Features

- **Zero-code API generation** — Define endpoints in `config.json`, get a working REST API
- **Multi-database support** — SQLite, MySQL, PostgreSQL, Oracle via Knex.js
- **Bearer token authentication** — With validity windows and role-based access control
- **Rate limiting** — Per-token and per-route configurable limits
- **Live config reload** — Update endpoints without restarting the server
- **Auto-discovery** — Generate CRUD endpoints from existing database tables
- **Upstream proxy** — Call external APIs with configurable headers, timeouts, and response mapping
- **CSV file reader** — Parse and serve CSV files as JSON
- **Response validation** — Ajv-powered schema validation for outgoing payloads
- **Observability** — Prometheus metrics, health checks, structured JSON logging
- **OpenAPI generation** — Auto-generate Swagger documentation from config

## 🚀 Quick Start

```bash
# Clone the repository
git clone https://github.com/neodomus/hyphae-middleware.git
cd hyphae-middleware

# Install dependencies
cd backend
npm install

# Copy example configuration
cp .env.example .env
cp config.example.json config.json

# Initialize database
npm run db:reset

# Start the server
npm start
```

The API will be available at `http://localhost:3000/api` and Swagger docs at `http://localhost:3000/docs`.

## 📖 Documentation

| Document | Description |
|----------|-------------|
| [Installation Guide](_doc/README.md) | Detailed setup instructions |
| [Technical Overview](_doc/TECHNICAL.md) | Architecture and internals |
| [User Guide](_doc/USERGUIDE.md) | Configuration reference |
| [Português 🇧🇷](_doc/pt_br/) | Documentação em português |

## 🔧 Configuration

### Environment Variables (`.env`)

```properties
db_driver=sqlite           # sqlite, mysql, pgsql, oracle
db_address=../db/app.db    # Connection string or file path
base_url=http://localhost:3000
cors_origins=http://localhost:3000
log_file=../logs/middleware.log
log_level=1                # 1=info, 2=error, 3=fatal
```

### Endpoint Configuration (`config.json`)

```json
{
  "general_data": {
    "system_name": "My API",
    "root": "/api",
    "tokens": [
      {
        "token": "your-secure-token",
        "roles": ["admin"],
        "valid_from": "2024-01-01T00:00:00Z",
        "valid_to": "2099-12-31T23:59:59Z"
      }
    ]
  },
  "endpoints": [
    {
      "endpoint": "users",
      "path": "/users",
      "verb": "GET",
      "type": "table",
      "query_name": "users",
      "allowed_roles": ["admin"],
      "rate_limit": { "window": "1m", "max": 100 }
    }
  ]
}
```

## 🛠️ CLI Commands

```bash
# Validate configuration
npm run cli -- validate

# Database operations
npm run cli -- db migrate
npm run cli -- db seed
npm run cli -- db reset

# Generate CRUD endpoints from tables
npm run discover

# Build OpenAPI documentation
npm run docs:build

# Run tests
npm test
```

## 📊 Observability

| Endpoint | Description |
|----------|-------------|
| `GET /health` | Liveness probe |
| `GET /ready` | Readiness check (DB connectivity) |
| `GET /metrics` | Prometheus metrics |

## 🔒 Security Features

- Bearer token authentication with validity windows
- Role-based access control (RBAC) per endpoint
- Rate limiting (per-token and per-route)
- Isolated CSP policies (strict for API, permissive for Swagger UI)
- Input validation via Ajv JSON Schema
- SQL injection prevention via Knex parameterized queries

## 🤝 Contributing

Contributions are welcome! Please read our [Contributing Guide](CONTRIBUTING.md) before submitting a Pull Request.

## 📄 License

This project is licensed under the ISC License - see the [LICENSE](LICENSE) file for details.

## 🏢 Maintainers

Created and maintained by [Neodomus](https://neodomus.com.br).
