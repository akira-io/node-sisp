# Documentation

Framework-agnostic Node.js client for the SISP/Vinti4 payment gateway (Cabo Verde), ported from [akira-io/laravel-sisp](https://github.com/akira-io/laravel-sisp).

## Guides

| # | Guide | Description |
|---|-------|-------------|
| 01 | [Installation](01-installation.md) | Package install, database drivers, migrations, CLI |
| 02 | [Configuration](02-configuration.md) | Every `createSisp` option and its default |
| 03 | [Quick Start](03-quick-start.md) | First payment with the sandbox in five minutes |
| 04 | [Payment Flow](04-payment-flow.md) | Pipelines, validation, form fields, callback handling |
| 05 | [Transaction Management](05-transaction-management.md) | Retry, cancel, refund, reconciliation, audit logs |
| 06 | [Adapters](06-adapters.md) | Express, Fastify, and NestJS integrations |
| 07 | [Security](07-security.md) | Fingerprints, payload encryption, signed URLs, guards |
| 08 | [Sandbox and Testing](08-sandbox-testing.md) | Fake gateway, golden vectors, test strategies |
| 09 | [API Reference](09-api-reference.md) | Public exports of every entry point |
| 10 | [Architecture](10-architecture.md) | Actions, builders, pipelines, drivers, contracts |
| 11 | [Idempotency and Attempts](11-idempotency.md) | Payment intents, retries, attempt audit trail, collision handling |
| 12 | [Storage Adapters](12-storage-adapters.md) | SispStorage port, Prisma and Drizzle quick starts, custom ORM adapters |
| 13 | [Stateless Mode](13-stateless-mode.md) | Zero-database mode, the correlation port, security trade-offs, growing into stateful |
| 14 | [Upgrading](14-upgrading.md) | Migrations, removed exports and behaviour changes between releases |

## Examples

Patterns validated against the live gateway. See [examples](examples/00-index.md).

Grouped by HTTP adapter; each adapter carries its storage variants (knex, Prisma, Drizzle) plus frontend and behavior patterns.

| Adapter | Examples |
|---------|----------|
| Fastify | [Fastify examples](examples/fastify/00-index.md) |

Express and NestJS follow the same per-adapter layout as they are added.

**Next:** [Installation](01-installation.md)
