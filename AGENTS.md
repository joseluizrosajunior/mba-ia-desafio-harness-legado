# Balcão — guia do agente

Central de chamados: clientes abrem chamados, o worker de triagem classifica
com IA (fake por padrão, sem chave), atendentes respondem e o admin vê as
estatísticas. API Express+Prisma em `api/`, front React+Vite em `web/`.

## Comandos

```bash
bash scripts/up.sh     # sobe API, worker, front e banco desta cópia
bash scripts/down.sh   # derruba só esta cópia
bash scripts/gates.sh  # roda todas as verificações (G1–G12)
git config core.hooksPath .githooks  # ativa o hook de pré-commit (G1+G2)
```

- A subida informa endereços, banco e pasta de anexos da cópia; rodar de
  novo sem derrubar funciona. Duas worktrees sobem ao mesmo tempo isoladas.
- Pré-requisitos: Docker, Git e Node.js 22+. Nada de passo manual extra para subir.
- Hook de pré-commit: num clone limpo, ative com o `git config` acima
  (a subida já o roda); confira com `git config --get core.hooksPath`,
  que deve responder `.githooks`. Sem isso, o commit passa sem gate.
- Testes caixa-preta: `cd blackbox && npm ci && API_URL=<api da cópia> npm test`.

## Contas da seed

| Papel | E-mail | Senha |
|---|---|---|
| admin | `admin@balcao.dev` | `Admin@123` |
| atendente | `agente@balcao.dev` | `Agente@123` |
| cliente | `cliente@balcao.dev` | `Cliente@123` |

## Regras de camada (os gates barram)

- `api/src/http/` não importa Prisma nem `repositories/`; rota chama service.
- `api/src/services/` não importa `express`, `multer` nem `http/`.
- `process.env` só em `api/src/config/`; `import.meta.env` só em `web/src/config/`.
- `openai` só em `api/src/integrations/`; `web/` não importa arquivos de `api/`.
- Sem `any`, sem import circular, sem arquivo/export/dependência sem uso.
- Comportamento da API é contrato: não mude rota, corpo, status ou erro.

## Onde está o detalhe

- `README.md` — como rodar, gates, decisões e contas.
- `docs/incidentes.md` — erros de agente e a mudança no harness de cada um.
- `docs/gates-exemplos/` — exemplos de violação das regras próprias G11/G12.
- `ENUNCIADO.md` — o desafio original e os critérios de aceite.
