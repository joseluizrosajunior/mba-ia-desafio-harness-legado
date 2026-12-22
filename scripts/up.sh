#!/usr/bin/env bash
# Sobe o Balcão inteiro desta cópia: Postgres (Docker), migrations, seed,
# API, worker de triagem e front. Um comando, a partir de um clone limpo.
#
# Rodar de novo sem derrubar funciona: portas e banco da cópia são
# reaproveitados, a seed é idempotente e os processos são reiniciados
# sem duplicar. Outra worktree sobe ao mesmo tempo com portas, banco,
# anexos e worker próprios (estado em .balcao/, projeto Compose próprio).
#
# Uso: bash scripts/up.sh
set -euo pipefail

# shellcheck source=scripts/lib.sh
source "$(cd "$(dirname "$0")" && pwd -P)/lib.sh"

falhar() {
  balcao_erro "$1"
  # Não deixa processo pela metade desta cópia; o banco fica de pé
  # para inspeção e para a próxima tentativa reaproveitar.
  balcao_parar_servico web
  balcao_parar_servico worker
  balcao_parar_servico api
  exit 1
}

# Instala dependências só quando o lock mudou ou o node_modules sumiu.
# Uso: instalar_deps <api|web> <binário-esperado>
instalar_deps() {
  local nome="$1" binario="$2"
  local dir="$BALCAO_ROOT/$nome"
  local arquivo_hash="$BALCAO_STATE/$nome-deps.hash"
  local hash_atual hash_salvo=""
  hash_atual="$(balcao_hash_arquivos "$dir/package.json" "$dir/package-lock.json")"
  if [ -f "$arquivo_hash" ]; then
    hash_salvo="$(cat "$arquivo_hash")"
  fi
  if [ "$hash_atual" = "$hash_salvo" ] && [ -x "$dir/node_modules/.bin/$binario" ]; then
    balcao_log "dependências de $nome já instaladas"
    return 0
  fi
  balcao_log "instalando dependências de $nome (npm ci)..."
  (cd "$dir" && npm ci --no-audit --no-fund) || return 1
  printf '%s\n' "$hash_atual" >"$arquivo_hash"
}

deps_precisam_instalar() {
  local nome="$1" binario="$2"
  local dir="$BALCAO_ROOT/$nome"
  local arquivo_hash="$BALCAO_STATE/$nome-deps.hash"
  local hash_atual hash_salvo=""
  hash_atual="$(balcao_hash_arquivos "$dir/package.json" "$dir/package-lock.json")"
  if [ -f "$arquivo_hash" ]; then
    hash_salvo="$(cat "$arquivo_hash")"
  fi
  [ "$hash_atual" != "$hash_salvo" ] || [ ! -x "$dir/node_modules/.bin/$binario" ]
}

# O container do banco desta cópia está rodando?
db_rodando() {
  local id
  id="$(balcao_compose ps -q db 2>/dev/null || true)"
  [ -n "$id" ] || return 1
  [ "$(docker inspect -f '{{.State.Running}}' "$id" 2>/dev/null || true)" = "true" ]
}

subir_banco() {
  local tentativas=0
  while true; do
    tentativas=$((tentativas + 1))
    export BALCAO_DB_PORT
    if balcao_compose up -d db; then
      return 0
    fi
    # Outra cópia pode ter pego a porta entre a alocação e a subida.
    # Nesse caso aloca outra porta e tenta de novo (o volume é o mesmo).
    if [ "$tentativas" -ge 3 ] || balcao_porta_livre "$BALCAO_DB_PORT"; then
      return 1
    fi
    balcao_log "porta $BALCAO_DB_PORT do banco ocupada; alocando outra..."
    BALCAO_DB_PORT="$(balcao_alocar_porta)"
    balcao_salvar_portas
  done
}

esperar_banco() {
  local tentativas=0
  while [ "$tentativas" -lt 60 ]; do
    if balcao_compose exec -T db pg_isready -U balcao -d balcao >/dev/null 2>&1; then
      return 0
    fi
    tentativas=$((tentativas + 1))
    sleep 1
  done
  return 1
}

# Segredo JWT próprio da cópia, gerado uma vez e guardado fora do Git.
segredo_jwt() {
  local arquivo="$BALCAO_STATE/jwt-secret"
  if [ ! -s "$arquivo" ]; then
    node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("hex"))' >"$arquivo"
    chmod 600 "$arquivo"
  fi
  cat "$arquivo"
}

iniciar_api() {
  local tentativas=0 pid
  while true; do
    tentativas=$((tentativas + 1))
    : >"$BALCAO_LOGS/api.log"
    (
      cd "$BALCAO_ROOT/api" && exec env -u OPENAI_API_KEY \
        PORT="$BALCAO_API_PORT" \
        DATABASE_URL="$DATABASE_URL_COPIA" \
        JWT_SECRET="$JWT_SECRET_COPIA" \
        AI_MODE=fake \
        UPLOAD_DIR="$BALCAO_UPLOADS" \
        WEB_ORIGIN="http://127.0.0.1:$BALCAO_WEB_PORT" \
        node --import tsx "$BALCAO_ROOT/api/src/main.ts"
    ) >>"$BALCAO_LOGS/api.log" 2>&1 </dev/null &
    pid=$!
    printf '%s\n' "$pid" >"$BALCAO_PIDS/api.pid"
    if balcao_esperar_http "http://127.0.0.1:$BALCAO_API_PORT/api/health" "$pid" 60; then
      balcao_log "API no ar (pid $pid)"
      return 0
    fi
    balcao_parar_servico api
    if [ "$tentativas" -lt 3 ] && grep -q "EADDRINUSE" "$BALCAO_LOGS/api.log"; then
      balcao_log "porta $BALCAO_API_PORT da API ocupada; alocando outra..."
      BALCAO_API_PORT="$(balcao_alocar_porta)"
      balcao_salvar_portas
      continue
    fi
    balcao_mostrar_log api
    return 1
  done
}

iniciar_worker() {
  local pid
  : >"$BALCAO_LOGS/worker.log"
  (
    cd "$BALCAO_ROOT/api" && exec env -u OPENAI_API_KEY \
      DATABASE_URL="$DATABASE_URL_COPIA" \
      JWT_SECRET="$JWT_SECRET_COPIA" \
      AI_MODE=fake \
      UPLOAD_DIR="$BALCAO_UPLOADS" \
      TRIAGE_INTERVAL_MS="${TRIAGE_INTERVAL_MS:-2000}" \
      node --import tsx "$BALCAO_ROOT/api/src/jobs/triage-worker.ts"
  ) >>"$BALCAO_LOGS/worker.log" 2>&1 </dev/null &
  pid=$!
  printf '%s\n' "$pid" >"$BALCAO_PIDS/worker.pid"
  sleep 1
  if ! balcao_pid_eh_nosso "$pid"; then
    balcao_mostrar_log worker
    return 1
  fi
  balcao_log "worker de triagem no ar (pid $pid)"
}

iniciar_web() {
  local tentativas=0 pid
  while true; do
    tentativas=$((tentativas + 1))
    : >"$BALCAO_LOGS/web.log"
    (
      cd "$BALCAO_ROOT/web" && exec env \
        VITE_API_URL="http://127.0.0.1:$BALCAO_API_PORT" \
        node "$BALCAO_ROOT/web/node_modules/vite/bin/vite.js" \
        --host 127.0.0.1 --port "$BALCAO_WEB_PORT" --strictPort
    ) >>"$BALCAO_LOGS/web.log" 2>&1 </dev/null &
    pid=$!
    printf '%s\n' "$pid" >"$BALCAO_PIDS/web.pid"
    if balcao_esperar_http "http://127.0.0.1:$BALCAO_WEB_PORT/" "$pid" 60; then
      balcao_log "front no ar (pid $pid)"
      return 0
    fi
    balcao_parar_servico web
    if [ "$tentativas" -lt 3 ] && grep -q "EADDRINUSE" "$BALCAO_LOGS/web.log"; then
      balcao_log "porta $BALCAO_WEB_PORT do front ocupada; alocando outra..."
      BALCAO_WEB_PORT="$(balcao_alocar_porta)"
      balcao_salvar_portas
      # A API precisa conhecer a nova origem do front (CORS).
      balcao_parar_servico api
      iniciar_api || return 1
      continue
    fi
    balcao_mostrar_log web
    return 1
  done
}

main() {
  balcao_exigir_ferramentas || exit 1
  balcao_preparar_estado
  balcao_adquirir_trava || exit 1
  trap balcao_liberar_trava EXIT

  # Hook do Git ativo a partir da subida, sem passo extra. Num clone
  # limpo, o mesmo passo manual é: git config core.hooksPath .githooks
  if git -C "$BALCAO_ROOT" rev-parse --git-dir >/dev/null 2>&1; then
    git -C "$BALCAO_ROOT" config core.hooksPath .githooks
    balcao_log "hook de pré-commit ativado (core.hooksPath=.githooks; roda G1+G2)"
  else
    balcao_log "aviso: $BALCAO_ROOT não é um repositório Git; hook não configurado"
  fi

  # Portas: reaproveita as persistidas; realoca se estiverem ocupadas
  # por processo que não é desta cópia.
  balcao_carregar_portas
  if [ -z "$BALCAO_DB_PORT" ]; then
    BALCAO_DB_PORT="$(balcao_alocar_porta)"
  fi
  export BALCAO_DB_PORT
  if ! db_rodando && ! balcao_porta_livre "$BALCAO_DB_PORT"; then
    balcao_log "porta $BALCAO_DB_PORT do banco ocupada por outra cópia/processo; alocando outra..."
    BALCAO_DB_PORT="$(balcao_alocar_porta)"
    export BALCAO_DB_PORT
  fi
  if [ -z "$BALCAO_API_PORT" ]; then
    BALCAO_API_PORT="$(balcao_alocar_porta)"
  elif ! balcao_servico_rodando api && ! balcao_porta_livre "$BALCAO_API_PORT"; then
    balcao_log "porta $BALCAO_API_PORT da API ocupada por outra cópia/processo; alocando outra..."
    BALCAO_API_PORT="$(balcao_alocar_porta)"
  fi
  if [ -z "$BALCAO_WEB_PORT" ]; then
    BALCAO_WEB_PORT="$(balcao_alocar_porta)"
  elif ! balcao_servico_rodando web && ! balcao_porta_livre "$BALCAO_WEB_PORT"; then
    balcao_log "porta $BALCAO_WEB_PORT do front ocupada por outra cópia/processo; alocando outra..."
    BALCAO_WEB_PORT="$(balcao_alocar_porta)"
  fi
  balcao_salvar_portas
  export BALCAO_DB_PORT

  # Se vai reinstalar dependências, para os processos antes: o npm ci
  # apaga o node_modules que eles estão usando.
  if deps_precisam_instalar api tsx || deps_precisam_instalar web vite; then
    balcao_parar_servico web
    balcao_parar_servico worker
    balcao_parar_servico api
  fi
  instalar_deps api tsx || falhar "falha ao instalar dependências da API"
  instalar_deps web vite || falhar "falha ao instalar dependências do front"

  balcao_log "subindo Postgres da cópia (projeto $BALCAO_PROJECT, porta $BALCAO_DB_PORT)..."
  subir_banco || falhar "falha ao subir o Postgres (docker compose)"
  esperar_banco || {
    balcao_compose logs --tail 40 db >&2 || true
    falhar "Postgres não ficou pronto a tempo"
  }

  DATABASE_URL_COPIA="postgresql://balcao:balcao@127.0.0.1:$BALCAO_DB_PORT/balcao"
  JWT_SECRET_COPIA="$(segredo_jwt)"

  balcao_log "gerando cliente Prisma, aplicando migrations e seed..."
  (
    cd "$BALCAO_ROOT/api" && DATABASE_URL="$DATABASE_URL_COPIA" ./node_modules/.bin/prisma generate
  ) || falhar "falha no prisma generate"
  (
    cd "$BALCAO_ROOT/api" && DATABASE_URL="$DATABASE_URL_COPIA" ./node_modules/.bin/prisma migrate deploy
  ) || falhar "falha no prisma migrate deploy"
  (
    cd "$BALCAO_ROOT/api" && DATABASE_URL="$DATABASE_URL_COPIA" node --import tsx prisma/seed.ts
  ) || falhar "falha na seed"

  # Reinicia os processos desta cópia (sem duplicar) com o ambiente atual.
  balcao_parar_servico web
  balcao_parar_servico worker
  balcao_parar_servico api

  iniciar_api || falhar "API não respondeu em /api/health"
  iniciar_worker || falhar "worker de triagem não ficou de pé"
  iniciar_web || falhar "front não respondeu"

  # Confirma que o worker continua vivo depois que o resto subiu.
  if ! balcao_servico_rodando worker; then
    balcao_mostrar_log worker
    falhar "worker de triagem caiu durante a subida"
  fi

  printf '\n'
  balcao_log "Balcão no ar — cópia: $BALCAO_ROOT"
  printf 'API:    http://127.0.0.1:%s\n' "$BALCAO_API_PORT"
  printf 'Front:  http://127.0.0.1:%s\n' "$BALCAO_WEB_PORT"
  printf 'Banco:  %s (projeto Compose %s)\n' "$DATABASE_URL_COPIA" "$BALCAO_PROJECT"
  printf 'Anexos: %s\n' "$BALCAO_UPLOADS"
  printf 'Logs:   %s\n' "$BALCAO_LOGS"
  printf 'Para derrubar esta cópia: bash scripts/down.sh\n'
}

main "$@"
