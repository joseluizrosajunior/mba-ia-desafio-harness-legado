# Registro de incidentes

Erros reais de agentes durante a instalação do harness e a mudança que
impede cada repetição.

## 1. Agente seguiu o CLAUDE.md e procurou comandos que não existem

O `CLAUDE.md` antigo mandava rodar `npm run migrate`, subir tudo nas portas
fixas 4000/5173/5432 e colocar rota nova em `api/src/controllers/` — nada
disso existia ou podia continuar existindo com duas cópias no ar. O agente
perdeu tempo tentando o comando e quase "corrigiu" o projeto para caber na
documentação errada.

Mudança no harness: o `CLAUDE.md` virou um apontamento para o `AGENTS.md`,
índice curto só com comandos e caminhos verificados (`scripts/up.sh`,
`scripts/down.sh`, `scripts/gates.sh`), e a subida passou a alocar portas
livres por cópia em vez de portas fixas. Commit: `6d72ce3`.

## 2. Seed rodada duas vezes quebrou a segunda subida

Na primeira validação da subida repetida, a seed tentou criar as contas de
novo e morreu com "Unique constraint failed" — exatamente o comportamento
que o README antigo tratava como normal ("nunca rode a seed duas vezes").
Um agente seguindo o fluxo derrubaria o banco para "consertar".

Mudança no harness: seed idempotente (upsert das contas por e-mail,
chamados de exemplo só se não existirem) e subida que pode rodar de novo
sem derrubar antes. Commit: `6d72ce3`.

## 3. Atalho de camada: rota falando direto com o banco

Ao mexer nas estatísticas, o caminho mais curto era importar o Prisma na
rota — era o que o código já fazia em `health` e `stats`, então o agente
repetiu o padrão existente. O mesmo valia para `process.env` lido em
qualquer arquivo e `any` para calar o TypeScript, como o `CLAUDE.md`
antigo até recomendava.

Mudança no harness: refatoração das camadas (rota chama service, erro de
domínio, ambiente só em `config/`) e gates mecânicos G4–G8 barrando o
atalho, com lint acusando `any` e variável sem uso. Commits: `682f7e2`
(refatoração) e `ccd2b08` (gates).

## 4. Front importando tipo da API "só de tipo, não tem problema"

O front importava `TicketCategory` e companhia de `api/src/domain/` com
`import type`, e o agente defendeu que import de tipo não cria acoplamento.
Na prática, as duas cópias passavam a compartilhar código e o front quebrava
se a API mudasse um tipo.

Mudança no harness: tipos próprios do front em `web/src/api/tickets.ts` e
gate G8 contando também imports só de tipo (o mesmo vale para G6, services
importando tipo do Express). Commits: `682f7e2` e `ccd2b08`.
