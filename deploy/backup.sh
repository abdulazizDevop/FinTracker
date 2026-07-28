#!/usr/bin/env bash
# Kunlik pg_dump. Cron orqali ishga tushiriladi:
#
#   0 3 * * * /opt/imran/deploy/backup.sh >> /var/log/imran-backup.log 2>&1
#
# Nusxalar ./backups papkasida saqlanadi va 30 kundan eskilari o'chiriladi.

set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"

KEEP_DAYS="${KEEP_DAYS:-30}"
STAMP="$(date +%Y-%m-%d_%H%M)"
FILE="backups/imran_${STAMP}.sql.gz"

mkdir -p backups

# shellcheck disable=SC1091
set -a; [ -f .env ] && . ./.env; set +a

echo "[$(date '+%F %T')] начинаем дамп → ${FILE}"

docker compose exec -T db \
  pg_dump -U "${POSTGRES_USER:-imran}" -d "${POSTGRES_DB:-imran}" \
  | gzip -9 > "${FILE}"

SIZE=$(du -h "${FILE}" | cut -f1)
echo "[$(date '+%F %T')] готово, размер ${SIZE}"

# Eskilarini tozalaymiz.
DELETED=$(find backups -name 'imran_*.sql.gz' -mtime +"${KEEP_DAYS}" -print -delete | wc -l | tr -d ' ')
if [ "${DELETED}" != "0" ]; then
  echo "[$(date '+%F %T')] удалено старых копий: ${DELETED}"
fi
