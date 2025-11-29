# Instalação do Hyphae Middleware

Este guia descreve o processo para preparar e executar o middleware após clonar o repositório com `git clone`.

## 1. Pré-requisitos
- Node.js 18 ou superior e npm 9 ou superior
- Ferramentas de build nativas para compilar dependências opcionais (make, gcc, g++)
- Git instalado

## 2. Clonar o repositório
```bash
git clone <URL_DO_REPOSITORIO>
cd hyphae-middleware
```

## 3. Configurar variáveis de ambiente e dependências
1. Instale dependências do backend:
   ```bash
   cd backend
   npm install
   ```
2. Copie e ajuste o arquivo `.env` conforme necessidade (já existe um arquivo de exemplo criado pelo projeto). Garanta que `db_driver`, `db_address`, `log_file`, `base_url`, `cors_origins` e demais campos estejam corretos para o ambiente-alvo. O loader normaliza esses valores uma única vez na inicialização e os compartilha via `runtimeConfig`, permitindo que utilitários (como o leitor CSV) consumam as configurações resolvidas sem reler o arquivo.
3. Ajuste `config.json` se desejar modificar tokens, rate limits ou endpoints. O arquivo é validado em tempo de inicialização via [Ajv](https://ajv.js.org/); inconsistências estruturais causam erro de boot com detalhes sobre o campo inválido. Endpoints que executam múltiplas operações podem sinalizar `transaction: true` para que a requisição rode dentro de uma transação Knex; use `max_payload_bytes` para limitar o tamanho máximo do JSON de resposta e `response_schema` para validar o payload retornado com JSON Schema (arquivos em `backend/src/schemas/response`).

## 4. Preparar base de dados (migrations + seeds)
1. Certifique-se de que o diretório `db/` é gravável. Para SQLite (padrão), o arquivo `db/app.db` será recriado automaticamente.
2. Execute as migrations e seeds via scripts npm:
   ```bash
   npm run migrate       # aplica migrations em backend/db/migrations
   npm run seed          # executa seeds em backend/db/seeds
   ```
   Para um ciclo completo de reset (rollback, migrate e seed em sequência), utilize:
   ```bash
   npm run db:reset
   ```
   Os scripts usam o Knex CLI apontando para `backend/knexfile.js`, garantindo paridade entre desenvolvimento e produção.

## 5. Descoberta automática de tabelas (opcional)
```bash
npm run discover            # gera CRUD para todas as tabelas visíveis
npm run discover users,cars # gera somente para as tabelas informadas
npm run discover -- users   # equivalente, argumentos após --
npm run discover -- --dry-run users # apenas exibe o que seria gerado
```
O script conecta-se ao banco configurado no `.env`, inspeciona colunas e (se necessário) atualiza `config.json` com endpoints CRUD para cada tabela. Caso um endpoint com mesmo `path`/`verb` já exista, ele é preservado. A execução em modo padrão atualiza o arquivo automaticamente; utilize `--dry-run` para conferir as alterações antes de aplicá-las.

## 6. Rodar testes automatizados
```bash
npm test
```
O Jest executará testes de integração com Supertest utilizando a base SQLite recém-preparada.

## 7. Gerar documentação OpenAPI
```bash
npm run docs:build
```
O comando converte `config.json` em `backend/doc/openapi.yml`. Para observar mudanças automaticamente durante o desenvolvimento, utilize `npm run docs:watch` (regera o arquivo ao salvar o `config.json`).

## 8. Iniciar o servidor
```bash
npm start
```
O serviço subirá na porta definida na variável `PORT` (padrão 3000). A documentação Swagger estará disponível em `http://localhost:3000/docs`.

> O middleware aceita payloads JSON de até **1 MB** por requisição; aumente o limite via ajuste de código caso necessário.

### Endpoints de observabilidade
- `GET /health` — verificação de liveness (não requer autenticação).
- `GET /ready` — checa dependências críticas (retorna 503 quando indisponível).
- `GET /metrics` — exporta métricas Prometheus (formato `text/plain`).

### Contratos de resposta e erros upstream
- Endpoints podem definir `response_schema` apontando para um JSON Schema dentro de `backend/src/schemas/response`; o middleware valida o payload antes de responder e retorna 500 com corpo padronizado (`status: "error"`) caso a estrutura não corresponda ao contrato.
- Erros vindos de serviços externos são encapsulados em `UpstreamResponseError`, preservando `statusCode`, `details` e metadados como `meta.upstreamStatus` e `meta.upstreamUrl`, facilitando diagnósticos e correlação com sistemas dependentes.

### CLI administrativa (`hyphae-cli`)
- Após `npm install`, a CLI fica disponível via `npx --no-install hyphae-cli` ou `npm run cli -- <comando>` dentro da pasta `backend`.
- `hyphae-cli validate` carrega `.env` e `config.json`, reportando violações de schema detalhadas quando algo está incorreto.
- Comandos de banco: `hyphae-cli db migrate`, `hyphae-cli db rollback`, `hyphae-cli db seed` e `hyphae-cli db reset` (equivalente ao script de inicialização).
- Relatórios: `hyphae-cli endpoints report` mostra contagem por verbo/tipo e uma tabela; use `--json` para saída compatível com automações.
- Todos os comandos reutilizam os mesmos validadores Ajv e configurações Knex do runtime, garantindo consistência com produção.

### Leitura de CSV (`POST /files/csv/read`)
- Envie no corpo `{ path, delimiter?, hasHeader? }` (com token Bearer) para ler arquivos CSV a partir do servidor.
- Quando `hasHeader = true` (padrão), a primeira linha vira o cabeçalho e cada linha é retornada como objeto com chaves nomeadas.
- Sem cabeçalho, cada linha vira um objeto com chaves numéricas (`0`, `1`, `2` ...), permitindo consumo consistente mesmo em arquivos simples.
- A resposta inclui metadados (`meta.path`, `meta.delimiter`, `meta.hasHeader`, `rowsAffected`) para auditoria e depuração.
- O parser usa `csv-parse` com suporte a delimitadores customizados, ignorando linhas vazias e aparando espaços.

### Integração contínua (CI)
- Workflow do GitHub Actions (`.github/workflows/ci.yml`) roda em pushes e pull requests para `main`, testando Node.js 18.x e 20.x.
- Cada job executa `npm ci`, `npm run lint` e `npm test` no diretório `backend`, garantindo alinhamento com o processo de build.
- Dependabot (`.github/dependabot.yml`) monitora semanalmente dependências npm e actions, abrindo PRs automáticos.
- O cache de dependências do npm acelera execuções subsequentes e falhas na pipeline bloqueiam merges até correção.

## 9. Logging estruturado e correlação de requisições
- O middleware agora utiliza [Pino](https://getpino.io) para emitir logs em JSON com campos `route`, `statusCode` e, quando disponível, `requestId`.
- Um middleware adiciona/propaga `X-Request-Id` (aceita valor recebido ou gera UUIDv4) e devolve o identificador nas respostas e no campo `meta.requestId` dos endpoints, facilitando a correlação ponta a ponta.
- A rotação de arquivos é realizada diariamente (até 10 MB por arquivo) via `rotating-file-stream`; caso o transporte não esteja disponível, o logger faz fallback para um único arquivo pronto para integração com ferramentas do sistema (ex.: logrotate).
- Clientes podem enviar o cabeçalho `X-Request-Id` para reutilizar seus identificadores de rastreio em todo o fluxo.

## 10. Reload dinâmico do config.json
- O arquivo `config.json` é monitorado em tempo real. Alterações válidas passam novamente pela validação Ajv, regeneram o roteador e atualizam os tokens Bearer sem reiniciar o processo.
- Mudanças no `general_data.root` remapeiam automaticamente o prefixo utilizado pelos endpoints; novas requisições passam a usar o caminho atualizado após o reload.
- Se a atualização falhar (arquivo inválido ou parcialmente escrito), a configuração anterior continua ativa e um log estruturado `config-reload` é emitido para facilitar o diagnóstico.

## 11. Próximos passos
- Ajustar `.env` para outros bancos (`mysql`, `pgsql`, `oracle`, etc.) e instalar os drivers correspondentes conforme necessidade. As migrations do Knex são agnósticas ao driver e serão aplicadas no banco selecionado.
- Gerar/atualizar `doc/openapi.yml` com `npm run docs:build` sempre que novos endpoints forem adicionados ou alterados.
- Configurar logs (arquivo e rotação) conforme padrão desejado em produção.
- Criar configurações `type: "api"` no `config.json` para consumir serviços externos via proxy, aproveitando os campos de `upstream` (base_url, headers, timeouts, response_path etc.).
