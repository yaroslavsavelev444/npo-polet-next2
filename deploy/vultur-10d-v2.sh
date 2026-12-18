#!/usr/bin/env bash
# Запуск на VPS после выкладки кода и миграций.
# Без параметров — только проверка, --apply — создание карточки.
# --refresh — отдельно пересоздать только app с тем же образом для сброса кэша.
set -Eeuo pipefail

project="${PROJECT_DIR:-/home/y4s/polet-next}"
release="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
worker=polet-next-restock-worker-prod
app=polet-next-app-prod
mode="${1:---dry-run}"
if (( $# > 1 )) || [[ "$mode" != --dry-run && "$mode" != --apply && "$mode" != --refresh ]]; then
    echo "Допустим один параметр --dry-run, --apply или --refresh." >&2
    exit 2
fi

if [[ "$mode" == --refresh ]]; then
    # Скрипт Payload выполняется вне Next.js. Кэш каталога может остаться
    # прежним. При сохранении из админки теги обновляются автоматически.
    [[ "$release" -ef "$project/current" ]] || { echo "Запустите из current/deploy." >&2; exit 1; }
    IMAGE_APP=$(docker inspect -f '{{.Config.Image}}' "$app")
    IMAGE_TOOLS=$(docker inspect -f '{{.Config.Image}}' "$worker")
    export IMAGE_APP IMAGE_TOOLS
    docker compose --project-directory "$project" --env-file "$project/.env.production" \
        -p "${COMPOSE_PROJECT:-polet-next}" -f "$release/docker-compose.prod.yml" \
        up -d --wait --no-deps --pull never --force-recreate app
    exit 0
fi

# В образе tools уже есть исходники, зависимости и подключение к БД.
docker exec "$worker" node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
    --experimental-strip-types --import ./tests/support/next-subpath-resolver.mjs \
    scripts/seed-vultur-10d-v2.mts "$mode"
if [[ "$mode" == --apply ]]; then
    echo "Если каталог ещё не обновился, сохраните карточку в админке или выполните bash $project/current/deploy/vultur-10d-v2.sh --refresh (краткий перезапуск витрины)."
fi
