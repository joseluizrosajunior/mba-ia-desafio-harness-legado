# Balcão

Central de chamados. Clientes abrem chamados, uma IA faz a triagem
(categoria e prioridade) em segundo plano, atendentes assumem, respondem e
resolvem, e o admin acompanha as estatísticas.

- `api/`: API em Express + Prisma e o worker de triagem.
- `web/`: front em React + Vite.
- `blackbox/`: testes caixa-preta da API.
- `scripts/`: o harness — subir, derrubar e gates.

## Como rodar

Pré-requisitos: Docker, Git e Node.js 22 ou superior.

```bash
bash scripts/up.sh     # sobe tudo desta cópia
bash scripts/down.sh   # derruba só esta cópia
bash scripts/gates.sh  # roda todas as verificações
```

Um comando, a partir de um clone limpo, deixa API, worker e front no ar,
com o banco migrado e a seed carregada. A subida informa os endereços da
API e do front, o banco e a pasta de anexos daquela cópia, por exemplo:

```
API:    http://127.0.0.1:44001
Front:  http://127.0.0.1:44002
Banco:  postgresql://balcao:***@127.0.0.1:55432/balcao (projeto balcao-…)
Anexos: /caminho/da/copia/.balcao/uploads
```

Rodar a subida de novo, sem derrubar antes, funciona e não duplica a seed.
Duas cópias do repositório (duas worktrees) rodam ao mesmo tempo: cada uma
tem suas portas, seu Postgres (projeto Compose próprio, derivado do caminho
da cópia), sua pasta de anexos em `.balcao/uploads` e seu worker; cada front
conversa com a API da sua cópia. Derrubar uma cópia não afeta a outra.
A IA roda em modo fake por padrão e não precisa de chave nenhuma.
A subida também ativa o hook de pré-commit (`.githooks/`); a ativação
manual num clone limpo, sem subir a aplicação, está em [Gates](#gates).

Testes caixa-preta, com a cópia no ar:

```bash
cd blackbox && npm ci && API_URL=<endereço da API informado na subida> npm test
```

## Contas da seed

| Papel | E-mail | Senha |
|---|---|---|
| admin | `admin@balcao.dev` | `Admin@123` |
| atendente | `agente@balcao.dev` | `Agente@123` |
| cliente | `cliente@balcao.dev` | `Cliente@123` |

## Gates

`bash scripts/gates.sh` roda todas as verificações sem parar na primeira
falha, termina com uma linha por violação (`G4 api/src/http/routes/stats.ts`)
e sai com código diferente de zero se qualquer regra falhar.

| ID | Regra | Ferramenta |
|---|---|---|
| G1 | Zero erro de tipo em `api/` e `web/` | TypeScript (`tsc --noEmit`) |
| G2 | Lint sem erro/warning: variável/import sem uso e `any` explícito | ESLint + typescript-eslint |
| G3 | Testes unitários da API passam | Vitest |
| G4 | `http/` não importa `@prisma/client` nem `repositories/` | `scripts/gates.mjs` (grafo de imports) |
| G5 | `process.env` só em `api/src/config/`; `import.meta.env` só em `web/src/config/` | `scripts/gates.mjs` |
| G6 | `services/` não importa `express`, `multer` nem `http/` (inclusive tipo) | `scripts/gates.mjs` |
| G7 | `openai` só em `api/src/integrations/` | `scripts/gates.mjs` |
| G8 | `web/` não importa arquivos de `api/` (inclusive tipo) | `scripts/gates.mjs` |
| G9 | Nenhum import circular em `api/src/` nem `web/src/` | `scripts/gates.mjs` |
| G10 | Sem arquivo, export (inclusive de tipo) ou dependência sem uso | Knip |
| G11 | `domain/` não importa nenhuma outra camada | `scripts/gates.mjs` |
| G12 | `repositories/` não importa `services/` nem `http/` | `scripts/gates.mjs` |

G11 e G12 são regras próprias: o domínio é o centro e não pode depender de
infraestrutura (G11), e o acesso a dados não pode conhecer regra de negócio
nem transporte (G12) — foram exatamente os atalhos que o legado tinha.
Os exemplos de violação das duas ficam em `docs/gates-exemplos/`; para
aplicar, copie o arquivo `.modelo` para o destino indicado no
`docs/gates-exemplos/README.md`, rode os gates (devem falhar citando a
regra) e apague a cópia.

O hook de pré-commit (`.githooks/pre-commit`) roda os gates de tipo e lint
(G1 e G2) antes de cada commit e bloqueia o commit se falharem. Num clone
limpo ele **não** está ativo sozinho: o Git ignora a pasta `.githooks/`
versionada até ser apontado para ela. Ative uma vez, na raiz do
repositório, sem depender da subida da aplicação:

```bash
git config core.hooksPath .githooks
git config --get core.hooksPath   # deve responder: .githooks
```

`bash scripts/up.sh` roda esse mesmo `git config` automaticamente a cada
subida, então quem já subiu a aplicação não precisa repetir o passo.
Sem essa configuração, nenhum gate roda no commit.

## Decisões

**Isolamento das cópias.** Cada cópia guarda estado em `.balcao/` (portas
livres alocadas e persistidas, pids, logs, anexos e segredo JWT próprio) e
sobe um Postgres num projeto Compose derivado do caminho da cópia, com
volume próprio. API, worker e front rodam como processos da cópia, com
`PORT`, `DATABASE_URL`, `UPLOAD_DIR`, `WEB_ORIGIN` e `VITE_API_URL`
apontando só para ela. A seed virou idempotente (upsert das contas,
chamados de exemplo só se não existirem).

**Violações que já existiam.** Rotas que falavam direto com o Prisma
(`health`, `stats`, `/auth/me`, sugestão de resposta) passaram a chamar
services, com a montagem das dependências no `main.ts`; o erro HTTP virou
`AppError` no domínio, para `services/` não conhecer Express; o upload
passou a receber usuário e arquivo já extraídos pela rota; toda leitura de
ambiente foi para `api/src/config/env.ts` e `web/src/config/env.ts`; o
front parou de importar tipos da API (tipos próprios em `web/src/api/`);
o ciclo `ticket-service` ↔ `notification-service` acabou movendo
`formatTicketRef` para o domínio; código e dependências mortos
(`legacy-sla`, `lodash`, `axios`, exports sem uso) foram removidos; os
`any` viraram tipos de verdade. Nenhuma resposta da API mudou: a suíte
caixa-preta passa nas duas cópias.

**Documentação para agentes.** O `CLAUDE.md` antigo mandava rodar comandos
que não existiam e fixava portas; ele virou um apontamento para o
`AGENTS.md`, um índice de no máximo 60 linhas com comandos reais, contas,
regras de camada e onde está o detalhe.

## Registro de incidentes

Os erros de agente encontrados no caminho e a mudança no harness que
impede cada repetição estão em [docs/incidentes.md](docs/incidentes.md).
