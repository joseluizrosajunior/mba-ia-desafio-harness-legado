# Funções compartilhadas por scripts/up.sh e scripts/down.sh.
# Estado de cada cópia (worktree) fica em .balcao/, fora do Git:
# portas alocadas, pids, logs, segredo local e a pasta de anexos.
# Só usa bash, Docker, Git e Node.js. Compatível com o bash 3.2 do macOS.

# Raiz desta cópia, com symlinks resolvidos: o mesmo caminho físico gera
# sempre o mesmo projeto, e worktrees diferentes geram projetos diferentes.
BALCAO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
BALCAO_STATE="$BALCAO_ROOT/.balcao"
BALCAO_UPLOADS="$BALCAO_STATE/uploads"
BALCAO_LOGS="$BALCAO_STATE/logs"
BALCAO_PIDS="$BALCAO_STATE/pids"
BALCAO_PORTS_FILE="$BALCAO_STATE/ports.env"
BALCAO_LOCK="$BALCAO_STATE/lock"

balcao_log() {
  printf '[balcao] %s\n' "$*"
}

balcao_erro() {
  printf '[balcao] ERRO: %s\n' "$*" >&2
}

# Hash curto e estável do caminho absoluto da cópia (via Node, que é
# pré-requisito; sha256sum/shasum variam entre Linux e macOS).
balcao_hash_texto() {
  node -e 'const c=require("crypto");process.stdout.write(c.createHash("sha256").update(process.argv[1]).digest("hex").slice(0,12))' "$1"
}

balcao_hash_arquivos() {
  node -e '
const c = require("crypto"), fs = require("fs");
const h = c.createHash("sha256");
for (const f of process.argv.slice(1)) h.update(fs.readFileSync(f));
process.stdout.write(h.digest("hex"));
' "$@"
}

# Projeto do Compose único por cópia: container, volume e banco próprios.
BALCAO_PROJECT="balcao-$(balcao_hash_texto "$BALCAO_ROOT")"

balcao_preparar_estado() {
  mkdir -p "$BALCAO_UPLOADS" "$BALCAO_LOGS" "$BALCAO_PIDS"
}

# --- ferramentas -----------------------------------------------------------

balcao_exigir_ferramentas() {
  local ferramenta
  for ferramenta in docker git node npm; do
    if ! command -v "$ferramenta" >/dev/null 2>&1; then
      balcao_erro "ferramenta obrigatória não encontrada no PATH: $ferramenta"
      return 1
    fi
  done

  local node_major
  node_major="$(node -p 'process.versions.node.split(".")[0]')"
  if [ "$node_major" -lt 22 ]; then
    balcao_erro "Node.js 22 ou mais novo é necessário (encontrado: $(node --version))"
    return 1
  fi

  balcao_exigir_docker
}

balcao_exigir_docker() {
  if ! command -v docker >/dev/null 2>&1; then
    balcao_erro "ferramenta obrigatória não encontrada no PATH: docker"
    return 1
  fi
  if docker compose version >/dev/null 2>&1; then
    BALCAO_COMPOSE="docker compose"
  elif command -v docker-compose >/dev/null 2>&1; then
    BALCAO_COMPOSE="docker-compose"
  else
    balcao_erro "Docker Compose não encontrado (nem 'docker compose', nem 'docker-compose')"
    return 1
  fi

  if ! docker info >/dev/null 2>&1; then
    balcao_erro "o Docker não está respondendo; inicie o Docker e rode de novo"
    return 1
  fi
}

# Compose sempre escopado ao projeto desta cópia. BALCAO_DB_PORT precisa
# estar exportada por quem chama (up/down) para o docker-compose.yml.
balcao_compose() {
  if [ "$BALCAO_COMPOSE" = "docker compose" ]; then
    docker compose -p "$BALCAO_PROJECT" \
      -f "$BALCAO_ROOT/docker-compose.yml" \
      --project-directory "$BALCAO_ROOT" "$@"
  else
    docker-compose -p "$BALCAO_PROJECT" \
      -f "$BALCAO_ROOT/docker-compose.yml" \
      --project-directory "$BALCAO_ROOT" "$@"
  fi
}

# --- trava de subida/descida da mesma cópia --------------------------------
# Impede duas subidas simultâneas da mesma cópia duplicarem processos.
# Cópias diferentes têm travas diferentes e sobem em paralelo sem problema.

balcao_adquirir_trava() {
  balcao_preparar_estado
  local tentativas=0 dono=""
  while ! mkdir "$BALCAO_LOCK" 2>/dev/null; do
    dono=""
    if [ -f "$BALCAO_LOCK/pid" ]; then
      dono="$(cat "$BALCAO_LOCK/pid" 2>/dev/null || true)"
    fi
    if [ -n "$dono" ] && ! kill -0 "$dono" 2>/dev/null; then
      # Trava órfã de um processo que morreu: remove e tenta de novo.
      rm -rf "$BALCAO_LOCK"
      continue
    fi
    tentativas=$((tentativas + 1))
    if [ "$tentativas" -gt 600 ]; then
      balcao_erro "outra subida/descida desta cópia (pid ${dono:-desconhecido}) não terminou; abortando"
      return 1
    fi
    sleep 0.5
  done
  printf '%s\n' "$$" >"$BALCAO_LOCK/pid"
}

balcao_liberar_trava() {
  if [ -f "$BALCAO_LOCK/pid" ] && [ "$(cat "$BALCAO_LOCK/pid" 2>/dev/null || true)" = "$$" ]; then
    rm -rf "$BALCAO_LOCK"
  fi
}

# --- portas ----------------------------------------------------------------

balcao_porta_valida() {
  case "$1" in
    '' | *[!0-9]*) return 1 ;;
  esac
  [ "$1" -ge 1024 ] && [ "$1" -le 65535 ]
}

balcao_porta_livre() {
  node -e '
const net = require("net");
const porta = Number(process.argv[1]);
const srv = net.createServer();
srv.once("error", () => process.exit(1));
srv.listen(porta, "127.0.0.1", () => srv.close(() => process.exit(0)));
' "$1"
}

# Pede uma porta livre ao sistema operacional.
balcao_porta_nova() {
  node -e '
const net = require("net");
const srv = net.createServer();
srv.listen(0, "127.0.0.1", () => {
  process.stdout.write(String(srv.address().port));
  srv.close();
});
'
}

# Lê as portas persistidas (sem source: o arquivo é dado, não código).
# Define BALCAO_API_PORT, BALCAO_WEB_PORT e BALCAO_DB_PORT (podem vir vazias).
balcao_carregar_portas() {
  BALCAO_API_PORT=""
  BALCAO_WEB_PORT=""
  BALCAO_DB_PORT=""
  if [ -f "$BALCAO_PORTS_FILE" ]; then
    BALCAO_API_PORT="$(sed -n 's/^API_PORT=//p' "$BALCAO_PORTS_FILE" | head -n 1)"
    BALCAO_WEB_PORT="$(sed -n 's/^WEB_PORT=//p' "$BALCAO_PORTS_FILE" | head -n 1)"
    BALCAO_DB_PORT="$(sed -n 's/^DB_PORT=//p' "$BALCAO_PORTS_FILE" | head -n 1)"
  fi
  balcao_porta_valida "$BALCAO_API_PORT" || BALCAO_API_PORT=""
  balcao_porta_valida "$BALCAO_WEB_PORT" || BALCAO_WEB_PORT=""
  balcao_porta_valida "$BALCAO_DB_PORT" || BALCAO_DB_PORT=""
}

balcao_salvar_portas() {
  balcao_preparar_estado
  {
    printf 'API_PORT=%s\n' "$BALCAO_API_PORT"
    printf 'WEB_PORT=%s\n' "$BALCAO_WEB_PORT"
    printf 'DB_PORT=%s\n' "$BALCAO_DB_PORT"
  } >"$BALCAO_PORTS_FILE"
}

# Porta nova, diferente das outras duas portas desta cópia.
balcao_alocar_porta() {
  local porta
  while true; do
    porta="$(balcao_porta_nova)"
    if [ "$porta" != "$BALCAO_API_PORT" ] && [ "$porta" != "$BALCAO_WEB_PORT" ] && [ "$porta" != "$BALCAO_DB_PORT" ]; then
      printf '%s' "$porta"
      return 0
    fi
  done
}

# --- processos desta cópia -------------------------------------------------
# Um pid só é considerado nosso se estiver vivo e a linha de comando citar
# um caminho dentro desta cópia. Isso protege contra pid reaproveitado pelo
# sistema e garante que derrubar uma cópia nunca mata processo da outra.

balcao_pid_vivo() {
  local pid="$1" estado
  case "$pid" in
    '' | *[!0-9]*) return 1 ;;
  esac
  kill -0 "$pid" 2>/dev/null || return 1
  estado="$(ps -p "$pid" -o stat= 2>/dev/null || true)"
  case "$estado" in
    '' | Z*) return 1 ;;
  esac
  return 0
}

balcao_pid_eh_nosso() {
  local pid="$1" comando
  balcao_pid_vivo "$pid" || return 1
  comando="$(ps -p "$pid" -o command= 2>/dev/null || true)"
  case "$comando" in
    *"$BALCAO_ROOT/"*) return 0 ;;
    *) return 1 ;;
  esac
}

balcao_pid_do_servico() {
  local arquivo="$BALCAO_PIDS/$1.pid"
  if [ -f "$arquivo" ]; then
    cat "$arquivo" 2>/dev/null || true
  fi
}

balcao_servico_rodando() {
  local pid
  pid="$(balcao_pid_do_servico "$1")"
  [ -n "$pid" ] && balcao_pid_eh_nosso "$pid"
}

# Para um serviço desta cópia (SIGTERM, depois SIGKILL se insistir).
balcao_parar_servico() {
  local nome="$1" pid tentativas=0
  pid="$(balcao_pid_do_servico "$nome")"
  rm -f "$BALCAO_PIDS/$nome.pid"
  [ -n "$pid" ] || return 0
  if ! balcao_pid_eh_nosso "$pid"; then
    if balcao_pid_vivo "$pid"; then
      balcao_log "pid $pid ($nome) não pertence a esta cópia; não vou encerrá-lo"
    fi
    return 0
  fi
  kill -TERM "$pid" 2>/dev/null || true
  while balcao_pid_vivo "$pid" && [ "$tentativas" -lt 50 ]; do
    sleep 0.1
    tentativas=$((tentativas + 1))
  done
  if balcao_pid_vivo "$pid"; then
    kill -KILL "$pid" 2>/dev/null || true
    tentativas=0
    while balcao_pid_vivo "$pid" && [ "$tentativas" -lt 50 ]; do
      sleep 0.1
      tentativas=$((tentativas + 1))
    done
  fi
  balcao_log "$nome encerrado (pid $pid)"
}

# Espera uma URL responder com sucesso; desiste cedo se o processo morrer.
# Uso: balcao_esperar_http <url> <pid> <timeout-segundos>
balcao_esperar_http() {
  node -e '
const [url, pid, timeoutSeg] = process.argv.slice(1);
const limite = Date.now() + Number(timeoutSeg) * 1000;
(async () => {
  while (Date.now() < limite) {
    try {
      process.kill(Number(pid), 0);
    } catch {
      process.exit(2);
    }
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (res.ok) process.exit(0);
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  process.exit(1);
})();
' "$1" "$2" "$3"
}

balcao_mostrar_log() {
  local nome="$1"
  if [ -f "$BALCAO_LOGS/$nome.log" ]; then
    printf -- '----- últimas linhas de %s -----\n' "$BALCAO_LOGS/$nome.log" >&2
    tail -n 40 "$BALCAO_LOGS/$nome.log" >&2 || true
    printf -- '-----------------------------------\n' >&2
  fi
}
