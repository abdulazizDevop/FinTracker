#!/usr/bin/env bash
# Frontend'ni yangilash.
#
#   cd /opt/imran && ./deploy/update.sh
#
# ⚠️ Nega alohida skript: `rm -rf deploy/www` **qilib bo'lmaydi**.
# Bu papka Caddy konteyneriga bind-mount qilingan. Uni o'chirsangiz
# konteyner ichidagi mount o'chirilgan inode'ga ishora qilib qoladi va
# fayllarni qaytadan nusxalasangiz ham Caddy ularni ko'rmaydi — hamma
# narsa 404 qaytaradi. Shuning uchun papkaning o'zi saqlanadi, faqat
# ichidagi almashtiriladi.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

# .env dan domenni olamiz — build paytida API manzili shu bo'lishi kerak,
# aks holda CORS bloklaydi.
if [ ! -f deploy/.env ]; then
  echo "Ошибка: deploy/.env не найден" >&2
  exit 1
fi
# shellcheck disable=SC1091
set -a; . ./deploy/.env; set +a

if [ -z "${DOMAIN:-}" ]; then
  echo "Ошибка: DOMAIN не задан в deploy/.env" >&2
  exit 1
fi

echo "[1/4] Обновляем код"
git pull --ff-only

echo "[2/4] Собираем фронтенд для https://${DOMAIN}"
npm ci
VITE_API_URL="https://${DOMAIN}" npm run build

if [ ! -f dist/index.html ]; then
  echo "Ошибка: сборка не создала dist/index.html — ничего не меняем" >&2
  exit 1
fi

echo "[3/4] Публикуем"
# Papkani o'chirmaymiz — faqat ichini tozalaymiz (bind-mount buzilmasin).
mkdir -p deploy/www
find deploy/www -mindepth 1 -delete
cp -r dist/. deploy/www/

echo "[4/4] Пересобираем бэкенд, если менялся"
cd deploy
docker compose up -d --build backend

sleep 4
CODE=$(curl -s -o /dev/null -w '%{http_code}' "https://${DOMAIN}/")
MANIFEST=$(curl -s -o /dev/null -w '%{http_code}' "https://${DOMAIN}/manifest.webmanifest")
HEALTH=$(curl -s -o /dev/null -w '%{http_code}' "https://${DOMAIN}/api/health")

echo
echo "  /                    → ${CODE}"
echo "  /manifest.webmanifest → ${MANIFEST}"
echo "  /api/health          → ${HEALTH}"

if [ "${CODE}" != "200" ] || [ "${MANIFEST}" != "200" ]; then
  echo
  echo "Статика не отдаётся. Скорее всего сломан bind-mount — перезапустите Caddy:" >&2
  echo "  cd ${ROOT}/deploy && docker compose restart caddy" >&2
  exit 1
fi

echo
echo "Готово. Приложение обновлено."
