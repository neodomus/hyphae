# Detalhamento Técnico do Hyphae Middleware

## Arquitetura Geral
- **Linguagem e runtime:** Node.js 18+, código principal em JavaScript (ESM desativado)
- **Framework HTTP:** Express 5 para roteamento e middlewares
- **Configuração externa:** arquivos `.env` (variáveis sensíveis, incluindo `base_url` e `cors_origins`) e `config.json` (mapeamento de endpoints, com suporte a `transaction: true`, `max_payload_bytes` e `response_schema` para enforcement de contrato) são validados com Ajv na inicialização. O loader persiste os valores normalizados em um cache compartilhado (`runtimeConfig.js`), evitando tocar `process.env` a cada requisição. O `configLoader` também monitora `config.json` em runtime e faz hot reload das rotas/tokens quando as mudanças são válidas.
- **Banco de dados:** Knex.js como camada de acesso; drivers instalados para SQLite, MySQL (`mysql2`), PostgreSQL (`pg`). Implementação preparada para Oracle via `oracledb` (não instalado por padrão). Migrações e seeds versionadas em `backend/db/migrations` e `backend/db/seeds`
- **Documentação:** especificação OpenAPI 3.x em `backend/doc/openapi.yml`, gerada automaticamente por `backend/scripts/buildOpenApi.js` (`npm run docs:build` / `npm run docs:watch`) e servida por Swagger UI
- **Integrações HTTP:** módulo `apiExecutor.js` permite mapear endpoints para serviços externos via `type: "api"` e configuração `upstream`
- **Observabilidade:** endpoints `/health`, `/ready` e `/metrics` expostos via `observability.js` com métricas Prometheus (`prom-client`)
- **Descoberta de schema (opcional):** `backend/src/discovery/databaseDiscoverer.js` gera endpoints CRUD automaticamente para tabelas existentes (`npm run discover`)
- **Testes:** Jest + Supertest, base SQLite resetada via scripts Knex (migrations + seeds) com artefatos SQL legados para referência
- **Manipulação de arquivos:** `utils/csvReader.js` habilita endpoints `type: "csv"` para leitura de arquivos CSV com ou sem cabeçalho.
- **CLI administrativa:** `scripts/cli/index.js` fornece o utilitário `hyphae-cli` para validação de configurações, rotina de banco e relatórios de endpoints (registrado em `bin`).
- **Cache de configuração:** `runtimeConfig.js` expõe `setEnvConfig`/`getEnvConfig`, centralizando valores derivados do `.env` (por exemplo, o caminho seguro de `csv_root`).
- **Validação reutilizável:** `requestValidator.js` monta validadores por endpoint apenas uma vez e os armazena em um `WeakMap`, reutilizando extração e formatação em cada chamada.
- **Tokens em memória eficiente:** `middleware/auth.js` mantém os tokens Bearer em `Map`, garantindo busca em tempo constante.
- **Planejamento de query em cache:** `queryExecutor.js` memoiza os grupos de `query_fields` por endpoint para evitar processamentos repetitivos.

## Estrutura de Diretórios Relevantes
```
backend/
  src/
    app.js            // Cria instância Express com middlewares globais
    server.js         // Ponto de entrada HTTP
    configLoader.js   // Leitura do .env e config.json com validação Ajv
    runtimeConfig.js  // Compartilha valores normalizados do ambiente
    logger.js         // Logger estruturado (Pino + rotação)
    db/
      connectionManager.js // Criação e verificação de conexão via Knex (migrations/seeds embutidos)
    middleware/
      auth.js         // Autenticação Bearer
      rateLimiter.js  // Rate limiting por token/rota
      errorHandler.js // Padronização de erros JSON
    requestValidator.js // Validação dinâmica conforme config.json (cache por endpoint)
    queryExecutor.js    // Despacha execução para banco ou API upstream (agrupamentos em cache)
    apiExecutor.js      // Monta chamadas HTTP conforme configuração upstream
    routerFactory.js    // Montagem dinâmica de rotas a partir do config
    discovery/
      databaseDiscoverer.js // Lógica de inspeção de tabelas e geração automática de endpoints CRUD
    utils/
      template.js     // Resolução de placeholders {campo}
      csvReader.js    // Leitura de CSV para endpoints do tipo csv
    swagger.js          // Integração Swagger UI
    observability.js  // Métricas Prometheus e rotas /health, /ready, /metrics
  db/
    migrations/       // Scripts versionados de schema (Knex)
    seeds/            // Dados iniciais/padrão (Knex)
  scripts/
    initDb.js         // Reseta banco (rollback + migrate + seed) usando Knex
    cli/
      index.js        // CLI administrativa (hyphae-cli)
    buildOpenApi.js   // Converte config.json em OpenAPI 3.x (CLI docs:build/docs:watch)
  tests/
    api.test.js       // Testes de integração HTTP
  .env                // Configuração de runtime (ajustar por ambiente)
  config.json         // Definição dos endpoints expostos
  doc/openapi.yml     // Especificação OpenAPI

db/                  // Arquivos de banco (SQLite) gerados em runtime
logs/                // Logs de execução conforme .env
_doc/                // Documentação (README, TECHNICAL, USERGUIDE)
tests/tables.sql     // Script SQL legado (mantido para referência)
tests/seed.sql       // Script SQL legado (mantido para referência)
```

## Validação de `config.json`
- O `configLoader` compila um schema Ajv (JSON Schema) que cobre campos de `general_data`, tokens, rate limits, lista de endpoints (incluindo referências opcionais a `response_schema`) e regras (`request`, `query_fields`).
- O arquivo é validado tanto em `buildApp()` quanto nos scripts auxiliares; qualquer inconsistência dispara um erro descritivo com caminho do campo inválido.
- Valores padrão (`db_pool_min`, `db_pool_max`, `ssl_mode`, `log_level` etc.) são aplicados quando ausentes, mantendo compatibilidade.
- Schemas de resposta apontados pelos endpoints são carregados de `backend/src/schemas/response`, compilados com Ajv e colocados em cache para garantir validação rápida durante a execução.
- Após a validação, propriedades legadas como `general_data.base_url` geram erro explícito orientando a migrar o valor para `.env` (`base_url`).
- Em execução, o arquivo é monitorado: alterações válidas recriam o roteador e atualizam tokens imediatamente; se houver erro, a configuração anterior permanece ativa e um log `config-reload` registra a falha.

## Geração automática do OpenAPI
- `backend/scripts/buildOpenApi.js` lê o `config.json` validado e monta um documento OpenAPI 3.0.3 com paths, parâmetros, request bodies e responses padrão.
- Comandos disponíveis:
  - `npm run docs:build` — gera/atualiza `backend/doc/openapi.yml` uma única vez.
  - `npm run docs:watch` — monitora `config.json` e reexecuta a geração em hot reload (útil em desenvolvimento).
- O `swagger.js` recarrega o YAML a cada requisição quando `NODE_ENV !== 'production'`, permitindo visualizar alterações sem reiniciar o servidor. Em produção o documento é carregado uma única vez.

## Observabilidade
- `observability.js` instancia um `Registry` do `prom-client`, aplica `collectDefaultMetrics` e expõe um `Histogram` (`http_request_duration_seconds`) com labels `method`, `route` e `status`.
- Middleware de métricas registra toda requisição (exceto `/metrics`) com duração em segundos, alimentando a exportação Prometheus.
- Rotas públicas adicionadas:
  - `GET /health` — retorna `{ status: "ok", uptime, timestamp }` para liveness.
  - `GET /ready` — executa `select 1` via Knex; retorna `{ status: "ready" }` ou 503 com detalhes de erro.
  - `GET /metrics` — devolve `text/plain` em formato Prometheus (`register.metrics()`), pronto para coleta por scrapers.
- A geração automática do OpenAPI adiciona estas rotas sob a tag `Observability`, sem exigir autenticação.

## Fluxo de Execução
1. `server.js` invoca `buildApp()` em `app.js`.
2. `app.js` carrega variáveis (`configLoader.loadEnvConfig`), persiste os valores normalizados em `runtimeConfig`, lê `config.json`, cria logger e conexão Knex.
3. Middlewares globais: `helmet` com **políticas CSP isoladas** (estrita para rotas de API; permissiva apenas em `/docs` para suportar Swagger UI), CORS com whitelist proveniente de `cors_origins`, `express.json` limitado a 1 MB, Swagger UI em `/docs`, autenticação Bearer (`auth.js`).
4. `routerFactory` gera rotas: para cada endpoint do `config.json`, aplica rate limiter (específico ou padrão) e handler.
5. Handler executa `validateRequest`, que retorna o validador já em cache para o endpoint, garantindo presença, formato e origem dos campos sem recriar a lógica.
6. Se o endpoint definir `transaction: true` (exceto `type: "api"`), o handler abre uma transação via Knex e executa toda a cadeia dentro dela; qualquer exceção cancela a transação.
7. `queryExecutor` decide se encaminha ao banco (`type` tabelar/procedure) ou ao `apiExecutor` (`type: "api"`), reutilizando os agrupamentos de `query_fields` já memoizados para evitar processamento extra.
8. Antes de enviar a resposta, o handler verifica `max_payload_bytes` (quando definido) e valida o payload contra o `response_schema` quando existir; excessos retornam 413 e divergências do schema retornam 500 com erro padronizado.
9. `queryExecutor` ou `apiExecutor` retornam `{ data, rowsAffected?, meta?, statusCode? }`, permitindo ao handler montar a resposta padrão `{ status, data, meta }`.
10. Logs estruturados em JSON (via Pino) registram `route`, `statusCode`, `requestId` e demais metadados de cada requisição.
11. Erros passam por `errorHandler`, que normaliza a resposta com `status: error`; falhas vindas de serviços externos são encapsuladas em `UpstreamResponseError`, preservando `statusCode`, `details` e metadados (`meta`) para logs e clientes.
12. Opcionalmente, o script `npm run discover` pode ser utilizado para inspecionar o banco e gerar endpoints CRUD, persistindo os resultados em `config.json`.
13. `watchAppConfig` monitora `config.json`; alterações válidas recriam o roteador (incluindo o prefixo montado) e atualizam tokens Bearer sem reiniciar o servidor. Falhas mantêm a configuração anterior ativa e registram erro `config-reload` no log.

## Dependências Principais
- `express`, `cors`, `helmet`: camada HTTP e segurança básica
- `dotenv`: carregamento de variáveis do `.env`
- `knex`, `sqlite3`, `mysql2`, `pg`: acesso a bancos
- `swagger-ui-express`, `yaml`: documentação e parsing
- `prom-client`: coleta de métricas e exportador Prometheus
- `jest`, `supertest`, `cross-env`: testes

## CLI administrativa
- `scripts/cli/index.js` expõe `hyphae-cli`, acessível via `npx --no-install hyphae-cli` ou `npm run cli -- <comando>` após `npm install`.
- `validate`: carrega `.env` e `config.json` reutilizando os validadores Ajv do runtime, exibindo detalhes das falhas.
- `db migrate|rollback|seed|reset`: compartilha a mesma configuração Knex do servidor; o comando `reset` invoca `runDatabaseSetup` (rollback + migrate + seed).
- `endpoints report [--json]`: gera sumário por verbo/tipo reutilizando metadados dos endpoints; o modo JSON é útil para automação.
- O módulo exporta `main` e `buildEndpointReport`, permitindo cobertura com testes Jest.

## Integração contínua
- `.github/workflows/ci.yml` roda em pushes e pull requests para `main`, com matriz Node.js 18.x/20.x.
- As etapas utilizam `actions/setup-node` com cache para `backend/package-lock.json` e executam `npm ci`, `npm run lint` e `npm test` dentro de `backend`.
- `.github/dependabot.yml` agenda revisões semanais de dependências npm (diretório `/backend`) e GitHub Actions, abrindo PRs automáticos.
- Falhas na pipeline impedem merge e expõem rapidamente problemas de lint ou testes.

## Endpoints CSV
- Entradas `type: "csv"` acionam `readCsvFile`, que lê o arquivo usando `csv-parse` com delimitador configurável e suporte a cabeçalho. As respostas retornam `meta.path`, `meta.delimiter`, `meta.hasHeader` e `rowsAffected`; sem cabeçalho, cada linha é convertida em objeto com chaves numéricas sequenciais.
- O acesso fica restrito ao diretório definido no `.env` (`csv_root`); qualquer caminho que tente escapar desse diretório via `..` resulta em erro de validação (HTTP 400).

## Estratégia de Logs
- Baseada em Pino, produzindo um JSON por linha com campos como `route`, `statusCode` e (quando disponível) `requestId`.
- O destino é definido por `.env` (`log_file`). A rotação diária (até 10 MB por arquivo) é tratada por `rotating-file-stream`; se a rotação não puder ser configurada, o logger faz fallback para um único arquivo compatível com ferramentas do sistema (ex.: logrotate).
- `log_level=1` mantém o nível `info`; valores maiores que 1 promovem o log para `error` (e `fatal` para 3 ou mais).
- A correlação por requisição utiliza `AsyncLocalStorage`, garantindo que todos os logs emitidos no ciclo compartilhem o mesmo `requestId`.

## Considerações de Segurança
- Autenticação por token Bearer com janelas de validade e **controle de acesso baseado em roles** (tokens podem definir `roles` e endpoints podem exigir `allowed_roles`)
- Rate limit por token/rota, configurável em `config.json`
- Whitelist CORS controlada por `cors_origins` no `.env`
- **CSP isolado:** Content-Security-Policy estrito para rotas de API (sem `unsafe-inline`/`unsafe-eval`); CSP permissivo aplicado apenas em `/docs` para que o Swagger UI funcione corretamente
- O `express.json` rejeita payloads acima de 1 MB por requisição (ajustável em código)
- Limite de resposta por endpoint via `max_payload_bytes` com retorno 413 em excesso
- Necessidade de TLS/HTTPS fica a cargo de configuração externa (reverse proxy recomendado)
- Sanitização básica via validação e uso de bindings do Knex (evita injeção SQL)

## Testes
- `npm run db:reset`: recria o banco (rollback + migrations + seeds) apontando para o driver configurado
- `npm test`: executa `backend/tests/api.test.js` (CRUD usuários, listagem de carros, autenticação)
- Migrações (`npm run migrate`) e seeds (`npm run seed`) podem ser executadas de forma independente ao validar integridade em outros ambientes/bancos
- Possível ampliar com suites específicas para outras bases (MySQL/PostgreSQL) ajustando `.env`

## Extensões Futuras (Atualizado)
- **Observabilidade distribuída:** incluir métricas, tracing distribuído e correlação de chamadas upstream.
- **Catálogo de credenciais externas:** abstrair gestão de chaves (ex.: HashiCorp Vault, AWS Secrets Manager) em vez de valores fixos no `config.json`.
- **Cache e resiliência para upstream:** habilitar circuit breaker, retry/backoff e cache local para respostas HTTP (especialmente para feriados).
- **Geração automatizada de OpenAPI:** derivar `openapi.yml` diretamente do `config.json` para manter documentação sincronizada.
- **CLI de validação e lint:** ferramenta para validar estrutura de `config.json`, inclusive regras específicas para endpoints `api`.
