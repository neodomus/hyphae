# Security Policy

## Supported Versions

We release patches for security vulnerabilities for the following versions:

| Version | Supported          |
| ------- | ------------------ |
| 1.x.x   | :white_check_mark: |

## Reporting a Vulnerability

We take security seriously at Hyphae Middleware. If you discover a security vulnerability, please follow these steps:

### 1. Do NOT Create a Public Issue

Please do not report security vulnerabilities through public GitHub issues.

### 2. Report Privately

Send your report to **security@neodomus.com.br** with:

- A description of the vulnerability
- Steps to reproduce the issue
- Potential impact of the vulnerability
- Any suggested fixes (if you have them)

### 3. What to Expect

- **Acknowledgment**: We will acknowledge receipt within 48 hours
- **Assessment**: We will assess the vulnerability within 7 days
- **Resolution**: We aim to release a fix within 30 days for critical issues
- **Disclosure**: We will coordinate with you on public disclosure timing

## Security Best Practices

When deploying Hyphae Middleware, we recommend:

### Authentication

- Use strong, unique bearer tokens (minimum 32 characters)
- Rotate tokens periodically
- Use role-based access control (`allowed_roles`) for sensitive endpoints
- Set appropriate validity windows for tokens

### Network

- Deploy behind a reverse proxy (nginx, Traefik, etc.)
- Enable TLS/HTTPS at the proxy level
- Restrict CORS origins to known domains
- Use firewall rules to limit access

### Configuration

- Never commit `.env` or `config.json` with real credentials
- Use environment variables for sensitive data in production
- Set appropriate rate limits to prevent abuse
- Review `allowed_roles` on sensitive endpoints

### Monitoring

- Enable structured logging
- Monitor `/metrics` endpoint for anomalies
- Set up alerts for authentication failures
- Review access logs regularly

## Known Security Features

Hyphae Middleware includes the following security features:

- **Helmet.js** - HTTP security headers including CSP
- **Rate Limiting** - Per-token and per-route limits
- **Input Validation** - Ajv JSON Schema validation
- **SQL Injection Prevention** - Knex parameterized queries
- **Request Size Limits** - 1MB default payload limit
- **Role-Based Access Control** - Endpoint-level permissions

## Security Updates

Security updates are released as patch versions (e.g., 1.0.1) and announced in:

- GitHub Releases
- CHANGELOG.md
- Security Advisories (for critical issues)

We recommend enabling Dependabot or similar tools to receive automatic security updates.
