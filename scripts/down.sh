#!/usr/bin/env bash
# Derruba tudo que scripts/up.sh iniciou nesta cópia — e só nesta cópia:
# encerra API, worker e front pelos pids registrados em .balcao/pids
# (conferindo que pertencem a esta cópia) e para o Postgres do projeto
# Compose próprio, sem apagar o volume. Portas, banco e anexos ficam
# guardados para a próxima subida reaproveitar. Outras cópias não são
# afetadas. Rodar de novo, já derrubado, também funciona.
#
# Uso: bash scripts/down.sh
set -euo pipefail

# shellcheck source=scripts/lib.sh
source "$(cd "$(dirname "$0")" && pwd -P)/lib.sh"

main() {
  balcao_preparar_estado
  balcao_adquirir_trava || exit 1
  trap balcao_liberar_trava EXIT

  # Processos primeiro: mesmo se o Docker estiver parado, API, worker e
  # front desta cópia são encerrados.
  balcao_parar_servico web
  balcao_parar_servico worker
  balcao_parar_servico api

  balcao_exigir_docker || {
    balcao_erro "processos encerrados, mas não deu para confirmar a parada do Postgres"
    exit 1
  }
  balcao_carregar_portas
  export BALCAO_DB_PORT="${BALCAO_DB_PORT:-5432}"
  balcao_log "parando Postgres da cópia (projeto $BALCAO_PROJECT, volume preservado)..."
  if ! balcao_compose down --remove-orphans; then
    balcao_erro "falha ao parar o Postgres do projeto $BALCAO_PROJECT"
    exit 1
  fi

  balcao_log "cópia derrubada: $BALCAO_ROOT"
  printf 'Dados preservados em %s (banco no volume do projeto %s, anexos em %s)\n' \
    "$BALCAO_STATE" "$BALCAO_PROJECT" "$BALCAO_UPLOADS"
  printf 'Para subir de novo: bash scripts/up.sh\n'
}

main "$@"
