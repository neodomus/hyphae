# Guia do Usuário – Hyphae Middleware

Este guia orienta o uso do middleware, desde a configuração dos arquivos até o consumo dos endpoints REST.

## 1. Fluxo Geral de Uso
1. Configure o ambiente (.env e config.json).
2. Inicialize a base de dados de referência com as migrations/seeds do Knex (opcional, porém recomendado para testes locais).
3. Gere o arquivo OpenAPI com `npm run docs:build` (ou mantenha `npm run docs:watch` ativo durante o desenvolvimento).
4. Inicie o servidor `npm start`.
5. Consuma os endpoints definidos via HTTP (com autenticação Bearer).
6. Consulte a documentação interativa em `http://localhost:3000/docs`.

## 2. Arquivo `.env`
Localização padrão: `backend/.env`

Campos disponíveis:
- `db_driver` *(obrigatório)*: tipo de banco (`sqlite`, `mysql`, `pg`, `oracle`, etc.).
- `db_address` *(obrigatório)*: string de conexão. Exemplos:
  - SQLite: `../db/app.db`
  - MySQL/PostgreSQL: `host:porta` (ex.: `localhost:5432`)
- `db_database`: nome da base (MySQL/PostgreSQL). Para SQLite, deixe vazio.
- `db_username`, `db_password`: credenciais quando aplicável.
- `db_pool_min`, `db_pool_max`: tamanho mínimo/máximo do pool de conexões (default 1 e 5).
- `charset`: charset de conexão (ex.: `utf8mb4`).
- `ssl_mode`: `none`, `require`, etc., conforme driver.
- `log_file` *(obrigatório)*: caminho para arquivo de log (ex.: `../logs/middleware.log`).
- `log_level`: `1` (todos os requests) ou `2` (somente cargas/erros).
- `db_connection_timeout`: tempo máximo (ms) aguardado na conexão inicial (default 5000).
- `base_url` *(obrigatório)*: URL pública/base utilizada em documentação e integrações.
- `cors_origins`: lista separada por vírgula com origens permitidas em CORS (ex.: `http://localhost:3000,https://app.example.com`). Use `*` para permitir qualquer origem.
- `PORT`: porta HTTP (opcional; default 3000).

**Exemplo para SQLite:**
```
db_driver=sqlite
db_address=../db/app.db
log_file=../logs/middleware.log
log_level=1
db_pool_min=1
db_pool_max=5
base_url=http://localhost:3000
```

**Exemplo para PostgreSQL:**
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

> **Importante:** Ajuste permissões de diretório para que o processo Node possa gravar em `db/` e `logs/`.
> Requisições JSON acima de **1 MB** são rejeitadas (limite padrão do `express.json`).

## 3. Arquivo `config.json`
Localização padrão: `backend/config.json`

> A cada inicialização o arquivo é validado contra um schema Ajv. Mensagens de erro indicam o caminho do campo inválido (ex.: `/endpoints/0/request/1/format`). Corrija antes de reiniciar o servidor.
> Propriedades legadas como `general_data.base_url` não são mais aceitas — defina `base_url` apenas no `.env`.
> Durante a execução o `config.json` é monitorado: alterações válidas recarregam rotas e tokens automaticamente (sem downtime). Caso o arquivo esteja inválido/parcial, a configuração anterior permanece ativa e um log `config-reload` é emitido.

### Estrutura Geral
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
      "description": "Lista usuários",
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
      "description": "Cria novo usuário (apenas admin)"
    }
  ]
}
```

#### `general_data`
- `system_name`: nome exibido em logs/Swagger.
- `root`: prefixo das rotas (deve iniciar com `/`).
- `tokens`: lista de tokens válidos com período de validade (`valid_from`, `valid_to` em ISO8601) e array opcional `roles`.
- `default_rate_limit`: limite padrão de requisições (`window`: janela, `max`: requisições por token/rota).

##### Roles de tokens
Cada token pode opcionalmente definir um array `roles`:
```json
{
  "token": "admin-token",
  "valid_from": "2024-01-01T00:00:00Z",
  "valid_to": "2099-12-31T23:59:59Z",
  "roles": ["admin", "user"]
}
```
Roles são strings arbitrárias definidas conforme as necessidades da aplicação (ex.: `admin`, `user`, `reader`, `writer`).

#### `endpoints`
Cada objeto descreve um endpoint REST:
- `endpoint`: identificador interno.
- `path`: caminho HTTP (suporta `:param` estilo Express).
- `verb`: método HTTP (`GET`, `POST`, `PUT`, `DELETE`, `CALL`).
- `type`: tipo na base (`table`, `view`, `procedure`) ou integração externa (`api`).
- `query_name`: tabela/view/procedure alvo.
- `description`: texto exibido no Swagger.
- `allowed_roles`: (opcional) array de roles permitidas para acessar o endpoint; se ausente, qualquer token válido pode acessar.
- `rate_limit`: (opcional) substitui o limite padrão.
- `transaction`: (opcional) quando `true`, executa a cadeia de operações do endpoint dentro de uma transação Knex; qualquer erro aborta a transação e desfaz alterações.
- `max_payload_bytes`: (opcional) número inteiro que limita o tamanho do JSON de resposta (em bytes). Se excedido, o middleware responde com 413 Payload Too Large.
- `response_schema`: (opcional) nome do arquivo JSON Schema em `backend/src/schemas/response` que descreve o payload de saída esperado; divergências retornam 500 com corpo padronizado e detalhes da validação.
- `request`: regras de entrada; para cada campo:
  - `name`: nome no JSON/params/header.
  - `mandatory`: `Y`/`N`.
  - `format`: tipo (`int`, `date`, `regex:...`, etc.).
  - `source`: origem (`query`, `body`, `params`, `headers`).
- `query_fields`: mapeamento para a query SQL:
  - `name`: campo de BD.
  - `scope`: `where`, `value`, `set`, etc.
  - `value`: suporta templating `{campo}`.
  - `operator`: `=`, `like`, `>`, etc.
  - `default`: valor padrão se ausente.

##### Endpoints do tipo `api`
Quando `type` é `api`, o middleware atua como proxy para um serviço externo definido em `upstream`:

- `upstream.base_url` *(obrigatório)*: URL base do serviço consumidor.
- `upstream.path`: caminho relativo opcional (suporta `{placeholders}` que usam os campos validados na requisição). Caso omitido, o `path` do endpoint é reutilizado com os parâmetros `:param` convertidos para `{param}`.
- `upstream.method`: verbo a utilizar no upstream (default = `verb`).
- `upstream.headers`: lista de objetos `{ name, value }` para popular cabeçalhos; `value` aceita `{placeholders}`. Útil para chaves de API.
- `upstream.query`: lista `{ name, value }` para montar a query string enviada ao upstream.
- `upstream.body`: estrutura JSON (objetos/arrays/strings) com placeholders; enviada nos verbos que suportam corpo.
- `upstream.timeout`: timeout em milissegundos (default 10000).
- `upstream.response_path`: caminho `dot.notation` para extrair parte específica do JSON de resposta.
- `upstream.forward_headers`: lista de cabeçalhos que devem ser expostos em `response.meta.upstreamHeaders`.
- `upstream.forward_status`: quando `true`, mantém o status HTTP do upstream (caso contrário respostas não-2xx viram erro 502/504).

> Para endpoints com múltiplos passos (por exemplo, inserir em duas tabelas relacionadas), defina `transaction: true` para garantir atomicidade e rollback automático em caso de falhas intermediárias.
> Respostas que ultrapassarem `max_payload_bytes` retornam erro 413 com mensagem `response payload exceeds configured limit`; quando a resposta não atende ao `response_schema`, o middleware retorna 500 com mensagem `response does not match configured schema` e lista de validações em `error.details`.

### Descoberta automática de tabelas (CLI)

O comando `npm run discover` inspeciona a base configurada no `.env`, identifica as tabelas disponíveis e gera endpoints CRUD (GET/POST/PUT/DELETE) para cada uma, atualizando `config.json` quando necessário.

- `npm run discover` — gera endpoints para todas as tabelas detectadas
- `npm run discover users,cars` — limita o processo às tabelas informadas (separadas por vírgula)
- `npm run discover -- --dry-run users` — mostra no terminal o que seria gerado sem alterar o arquivo

Se um endpoint com o mesmo par `path` + `verb` já existir em `config.json`, ele é mantido e a geração é ignorada para evitar duplicidade. Os endpoints criados usam o esquema padrão (`/tabela`, `/tabela/:id`, etc.) e assumem `id` (ou primeiro campo com sufixo `_id`) como chave primária.

As respostas de endpoints `api` preservam o formato `{ status, data, meta }`. O campo `meta` inclui `upstreamStatus`, `rowsAffected` (derivado do tamanho do array quando aplicável) e, se configurado, `upstreamHeaders`.

Falhas no serviço externo resultam em `UpstreamResponseError`, que padroniza o status HTTP final (ex.: 502, 504), expõe a mensagem em `error.message` e mantém metadados relevantes em `meta` (`upstreamStatus`, `upstreamUrl` e cabeçalhos encaminhados). Isso facilita correlacionar incidentes sem perder contexto do fornecedor.

## 4. Iniciando e Validando o Sistema
1. Prepare o banco com os scripts disponibilizados:
  ```bash
  npm run db:reset   # rollback + migrate + seed
  # ou use comandos individuais
  npm run migrate
  npm run seed
  ```
  Os scripts aplicam `backend/db/migrations` e `backend/db/seeds` contra o driver configurado no `.env`.
2. Execute `npm start` no diretório `backend`. O boot falhará caso `config.json` esteja inválido, exibindo o detalhe retornado pelo Ajv.
3. Faça uma requisição de teste:
   ```bash
   curl -H "Authorization: Bearer hyphae-token-development" http://localhost:3000/api/users
   ```
4. Verifique logs em `logs/middleware.log` (formato `timestamp<TAB>rota<TAB>status<TAB>mensagem`).
5. Opcional: consulte `http://localhost:3000/health` e `http://localhost:3000/ready` para validar liveness/readiness sem autenticação.

## 5. Consumindo os Endpoints
- Use qualquer cliente HTTP (curl, Postman, Insomnia) enviando o header `Authorization` com token válido.
- Corpo das requisições deve ser JSON (quando aplicável) e as respostas seguirão o padrão:
```json
{
  "status": "success",
  "data": {...},
  "meta": { "rowsAffected": 1, "requestId": "8f7a4c68-7a06-41fd-8b9a-1c4b7c6ff8a4" }
}
```
Erros retornam:
```json
{
  "status": "error",
  "error": {
    "message": "descrição do problema",
    "details": ["campo X é obrigatório"]
  }
  },
  "meta": { "requestId": "8f7a4c68-7a06-41fd-8b9a-1c4b7c6ff8a4" }
}
```
- O cabeçalho opcional `X-Request-Id` pode ser enviado para correlacionar logs. Quando presente (ou gerado pelo middleware), ele é devolvido no próprio header e exposto em `meta.requestId` nas respostas.

## 6. Documentação Swagger
- Acesse `http://localhost:3000/docs` com o servidor em execução.
- Explore rotas, parâmetros, exemplos e respostas padronizadas.
- Gere/atualize `backend/doc/openapi.yml` com `npm run docs:build` sempre que alterar o `config.json` (ou deixe `npm run docs:watch` rodando para regeneração automática).
- Em ambientes de desenvolvimento o Swagger recarrega o arquivo a cada acesso, portanto não é necessário reiniciar o servidor após regenerar o YAML.

## 7. Dicas de Troubleshooting
- **Erro 401 Unauthorized:** verifique token ou validade (`valid_from`/`valid_to`).
- **Erro 403 Access Denied:** seu token não possui uma role permitida para o endpoint; verifique `allowed_roles` no endpoint e `roles` no token.
- **Erro 429 Rate Limit:** reduza frequência de chamadas ou ajuste `rate_limit`.
- **Falha de conexão:** confirme `db_driver`, credenciais e disponibilidade do banco. Logs ajudarão a identificar.
- **Campos inválidos:** revise `request` no `config.json` e certifique-se de enviar no formato esperado.

## 8. Personalização Avançada
- Acrescente novos endpoints duplicando estruturas existentes em `config.json`.
- Suporte a procedures: use `verb: "CALL"` e defina `query_fields` na ordem esperada pelos parâmetros.
- Use múltiplos arquivos `.env` por ambiente (ex.: `.env.production`) e carregue usando variáveis de ambiente externas.

## 9. Limpeza e Manutenção
- Rotacione logs regularmente. O logger estruturado usa `rotating-file-stream` para gerar arquivos diários de até 10 MB e faz fallback para um arquivo único caso a rotação não esteja disponível.
- Faça backup do banco SQLite (`db/app.db`) antes de upgrades ou utilize `npm run migrate:rollback` para desfazer alterações recentes.
- Atualize dependências com `npm outdated` / `npm update` periodicamente.

## 10. Observabilidade
- `GET /health`: retorna o status geral (`ok`), uptime em segundos e timestamp ISO — útil para liveness probes.
- `GET /ready`: verifica dependências críticas (banco). Em caso de falha responde 503 com detalhes.
- `GET /metrics`: expõe métricas Prometheus (`text/plain`). Inclui métricas padrão do processo Node e o histograma `http_request_duration_seconds` por método/rota/status.
- As rotas são públicas para facilitar integrações com orquestradores; proteja-as externamente caso necessário em produção.

## 11. Leitura de CSV
- Utilize `POST /files/csv/read` enviando `{ path, delimiter?, hasHeader? }` (JSON) para ler arquivos CSV disponíveis no servidor.
- Com header (`hasHeader = true`, padrão), cada linha vira um objeto com chaves nomeadas; sem header, cada coluna vira chave numérica (`0`, `1`, `2`...).
- A resposta traz metadados (`meta.path`, `meta.delimiter`, `meta.hasHeader`, `rowsAffected`) para rastreabilidade e auditoria.
- Ideal para integrar arquivos operacionais sem criar pipelines dedicados no banco.

## 12. CLI administrativa (`hyphae-cli`)
- Disponível após `npm install` como `npx --no-install hyphae-cli` ou `npm run cli -- <comando>` dentro do diretório `backend`.
- `hyphae-cli validate` reutiliza as mesmas validações Ajv do servidor para garantir que `.env` e `config.json` estão corretos antes de subir o ambiente.
- Ajuda de banco: `hyphae-cli db migrate`, `hyphae-cli db rollback`, `hyphae-cli db seed` e `hyphae-cli db reset`.
- `hyphae-cli endpoints report` gera contagens por verbo/tipo e imprime uma tabela; adicione `--json` para saída amigável a pipelines.
- Todos os comandos usam a mesma configuração Knex do runtime, garantindo consistência entre ambientes.

## 13. Variáveis
- Crie uma tabela dedicada para armazenar variáveis. Tipos sugeridos: varchar, int, float, double e text (para JSON).
- `GET /vars/<variable_name>`: retorna o valor persistido da variável. Utilize o tipo apropriado para cada dado e valide a entrada via `config.json`.

## 14. Integração contínua
- O repositório inclui `.github/workflows/ci.yml`, executado em pushes e pull requests para `main`.
- Cada execução realiza `npm ci`, `npm run lint` e `npm test` dentro de `backend`, garantindo que build, lint e testes passem antes do merge.
- O arquivo `.github/dependabot.yml` agenda verificações semanais de dependências npm e actions, abrindo PRs automáticos com atualizações.
- Acompanhe a aba Actions para confirmar que as alterações permanecem verdes durante o desenvolvimento.