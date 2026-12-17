# Resensa — сервер

Локальный Go-сервер: API + встроенная страница настроек (**Settings UI**). Хранит только `config.json`; беседы живут в сессиях **Harness** (`pi`). Наружу слушает только `127.0.0.1`.

## Требования

- Установленный и авторизованный harness CLI `pi` в `PATH` (или путь к нему указывается в настройках).
- Go 1.26+ — только для сборки.

## Сборка и запуск

```sh
make generate   # перегенерировать internal/api из api/openapi.yaml (нужен ogen)
make web        # пересобрать Settings UI из web/ (нужен Node + pnpm)
make build      # bin/resensa-server (версия dev)
make build VERSION=0.2.0   # версия для релиза
./bin/resensa-server --version
```

Settings UI — React + TypeScript + Vite + Tailwind CSS + lucide-react, те же дизайн-токены, что у расширения (`web/`). Собранный бандл лежит в `internal/web/static/` и коммитится в репозиторий, поэтому `go build` и `go test` работают без Node; `make web` нужен только после правок в `web/`.

Разработка UI: `cd web && pnpm dev` (Vite на :5173 проксирует `/api` на запущенный сервер :4315) и `pnpm test:ui` (headless Chromium + фейковый harness, проверяет вкладки, пресеты, поисковый выбор модели и диалог).

При запуске сервер печатает короткий баннер и сам открывает **Settings UI** в браузере: http://localhost:4315/ (API: `http://localhost:4315/api/v1/`). Отключить автооткрытие: флаг `--no-open` или `RESENSA_NO_OPEN=1`. Версия: `--version`.

Настройки и данные:

- `~/.resensa/config.json` — порт, модель, thinking level (`off`…`max`), путь к харнесу, пресеты (не больше 10), дефолтный пресет. Порт и `uiLanguage` в UI не показываются: порт задаётся здесь или через `RESENSA_PORT`, язык — в сайдбаре настроек.
- `~/.resensa/sessions/<videoId>/` — сессии харнеса (JSONL), по одной папке на видео.
- `~/.resensa/workspaces/<videoId>/` — пустая рабочая папка харнеса для видео.

Переопределения для отладки: `RESENSA_DATA_DIR`, `RESENSA_CONFIG`, `RESENSA_PORT`, `RESENSA_NO_OPEN`.

## Как устроен вызов харнеса

На каждый ход сервер запускает:

```sh
pi --print --mode json --no-tools --no-extensions --no-skills --no-context-files --no-mcp \
   --session-dir ~/.resensa/sessions/<videoId> --session-id <id> \
   --system-prompt <tmp-файл> [--name <название видео>] [--model <модель>] [--thinking <level>]
```

- Промпт (транскрипт или вопрос) передаётся через stdin.
- `pi` стримит JSONL-события; адаптер берёт `text_delta` из `message_update` и транслирует их в SSE расширению.
- Follow-up — тот же `--session-id`; контекст и prompt-cache остаются на стороне харнеса.
- Системный промпт пресета сохраняется в сессии; при follow-up читается из неё.
- Пресет — системный промпт для Summary и чата; ответы модели используют метку `{{ts:MM:SS}}` вместо цитат на чанки.

## Контракт

Источник истины — [api/openapi.yaml](./api/openapi.yaml); серверный код в `internal/api` сгенерирован `ogen` (генератор конфигурируется `ogen.yml`). Транскрипт, сообщения и беседы сервер не хранит — только настройки.

## Docker / self-hosted

В образе уже есть `resensa-server` и `pi` (Node 22, Pi 1.5.2). Конфиг Pi и данные монтируются с хоста:

```sh
make docker                      # docker build -t resensa-server:latest .
docker compose up -d             # порт 4315, смонтированы ~/.pi и ~/.resensa
```

Релизные образы публикуются в GHCR: `ghcr.io/<owner>/resensa-server:<version>` (multi-arch `linux/amd64` + `linux/arm64`, а также `:latest` и `:sha-<short>`).

- `~/.pi` → `/home/node/.pi` — существующий конфиг и креды Pi (`agent/auth.json`, `models.json`, `settings.json`). Сервер свои ключи провайдеров не знает и не хранит — всё это остаётся на стороне Pi.
- `~/.resensa` → `/home/node/.resensa` — `config.json`, сессии и воркспейсы сервера.
- Контейнер слушает `0.0.0.0:4315` (`RESENSA_HOST=0.0.0.0`, `RESENSA_NO_OPEN=1`), пользователь `node` (UID 1000).
- Аутентификации в сервере пока нет: не публикуй порт в интернет, для удалённого доступа ставь за VPN (Tailscale/WireGuard) или reverse proxy с forward-auth (Authelia/Authentik/oauth2-proxy) до реализации токенов.

Проверка на CasaOS: образ стандартный OCI (multi-arch, без privileged/network=host), поэтому ставится как Custom App из compose-файла; `x-casaos`-метаданные для каталога можно добавить позже.
