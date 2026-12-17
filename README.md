<p align="center">
  <img src="./extension/src/assets/icon.svg" width="88" alt="Resensa" />
</p>

<h1 align="center">Resensa</h1>

<p align="center">
  Открытое расширение для YouTube: самэри и чат по любому видео — локально, без аккаунтов и подписок.
</p>

<p align="center">
  <img src="./docs/screenshot.png" alt="Resensa widget on YouTube" width="100%" />
</p>

Resensa — это расширение для Chrome и Firefox, которое добавляет виджет под плеером YouTube. Оно берёт субтитры видео, отправляет их на ваш локальный **сервер**, а тот вызывает установленный у вас **Pi** (harness CLI) и возвращает потоком самэри и ответы на вопросы. Всё общение с моделью идёт через ваш собственный harness и ваши ключи/подписку — у Resensa нет облака, аккаунтов, оплаты и телеметрии.

## Возможности

- **Самэри видео** — по субтитрам YouTube (ручным или авто), без распознавания речи и без загрузки аудио.
- **Чат по видео** — follow-up вопросы в контексте транскрипта; стриминг ответа в виджет.
- **История по видео** — список чатов в шапке виджета, поиск, открытие и удаление.
- **Пресеты** — свои системные промпты для самэри и чата; дефолтный пресет применяется по кнопке Самэри.
- **Форматирование ответа** — markdown, таблицы (разворот в модалку), mermaid-схемы (полноэкранный просмотр + выбор тем для уточнения), формулы KaTeX.
- **Таймкоды** — метки `{{ts:MM:SS}}` в ответе модели превращаются в кликабельные бейджи с перемоткой плеера.
- **Экспорт чата** — копирование в plain markdown или в markdown со ссылками-таймкодами на YouTube.
- **Локализация** — интерфейс расширения и сервера на русском и английском; язык переключается в попапе расширения или в настройках сервера (системный / English / Русский).
- **Приватность** — сервер по умолчанию слушает только `127.0.0.1`, данные лежат в `~/.resensa`.

## Как это работает

```
YouTube → Extension (субтитры) → Server (Go, localhost:4315) → Pi harness → LLM
                 ↑                          ↑
           виджет у видео           Settings UI + config.json
```

- **Extension** извлекает транскрипт из субтитров YouTube и отправляет его на сервер при создании чата.
- **Сервер** — локальный Go-бинарь: тонкий API + встроенная страница настроек. Хранит только `config.json`; беседы остаются в сессиях Pi (JSONL) и принадлежат Pi.
- **Harness** — установленный у вас `pi` (см. [pi.dev](https://pi.dev)); модель, провайдер, ключи и авторизация — целиком на его стороне. Сервер лишь передаёт пресет, модель и thinking level.
- При первом запуске сервер сам открывает Settings UI в браузере: `http://localhost:4315/`.

## Структура репозитория

```
extension/   браузерное расширение (React + TypeScript + Vite, Chrome/Firefox)
server/      Go-сервер: API, Settings UI, адаптер Pi, Docker
docs/        глоссарий и ADR
```

## Что нужно

1. **Браузер**: Chrome / Chromium / Edge / Brave (MV3) или Firefox 121+.
2. **[Pi](https://pi.dev)** — установленный и авторизованный harness CLI (в `PATH` или путь указывается в настройках сервера):
   ```sh
   curl -fsSL https://pi.dev/install.sh | sh
   pi   # внутри выполните /login и подключите провайдера/ключ
   ```
3. **Сервер** — из этого репозитория (бинарник или Docker-образ) — см. раздел «Запуск сервера» ниже.

## Установка расширения

### Готовый релиз

Готовые сборки публикуются в разделе **Releases**:

- **Chrome / Chromium**: скачайте `resensa-extension-chrome-<version>.zip`, распакуйте в постоянную папку, откройте `chrome://extensions`, включите **Режим разработчика** → **Загрузить распакованное расширение** → выберите папку со сборкой.
- **Firefox**: скачайте `resensa-extension-firefox-<version>.xpi` и установите через `about:debugging#/runtime/this-firefox` → **Загрузить временное дополнение**.

### Из исходников

Нужны Node.js 20+ и [pnpm](https://pnpm.io):

```sh
cd extension
pnpm install
pnpm build            # Chrome: dist/
pnpm build:firefox    # Firefox: dist-firefox/
pnpm pack:firefox     # .xpi в web-ext-artifacts/
```

Затем:

- Chrome: `chrome://extensions` → Режим разработчика → **Загрузить распакованное расширение** → `extension/dist/`.
- Firefox: `about:debugging#/runtime/this-firefox` → **Загрузить временное дополнение** → `extension/dist-firefox/manifest.json`.

Проверка сборки: `pnpm test:e2e` — headless Chromium открывает реальное YouTube-видео с фейковым сервером и проверяет, что виджет смонтировался, субтитры извлеклись и самэри отрендерилось (нужен локальный Chromium; путь можно задать через `CHROMIUM_PATH`).

## Запуск сервера

### Бинарник (нативный)

Нужны установленный Pi и (для сборки из исходников) Go 1.26+:

```sh
cd server
make build            # bin/resensa-server (веб-UI уже встроен)
./bin/resensa-server
```

Готовый бинарник для вашей ОС (`resensa-server-<version>-<os>-<arch>`) можно скачать в **Releases**. Проверить версию: `./bin/resensa-server --version`. При старте сервер печатает адрес и открывает Settings UI: `http://localhost:4315/`. Отключить автооткрытие: `--no-open` или `RESENSA_NO_OPEN=1`. Локальная сборка без `VERSION` имеет версию `dev`; версия для релиза передаётся как `make build VERSION=x.y.z`.

### Docker (self-hosted)

В образе уже есть сервер и Pi (Node 22 + Pi 1.5.2); конфиг Pi и данные монтируются с хоста.

**Готовый образ из GHCR** (multi-arch `linux/amd64` + `linux/arm64`, `<owner>` — владелец репозитория):

```sh
docker pull ghcr.io/ciricc/resensa-server:<version>
docker run -d --name resensa-server --restart unless-stopped \
  -p 4315:4315 \
  -v ~/.pi:/home/node/.pi \
  -v ~/.resensa:/home/node/.resensa \
  ghcr.io/ciricc/resensa-server:<version>
```

После первого релиза пакет в GHCR нужно сделать публичным в настройках пакета GitHub (иначе анонимный `docker pull` не сработает).

**Сборка из исходников:**

```sh
cd server
docker compose up -d
```

В обоих случаях:

- `~/.pi` → `/home/node/.pi` — ваш существующий конфиг и авторизация Pi (`agent/auth.json`, `models.json`, `settings.json`);
- `~/.resensa` → `/home/node/.resensa` — `config.json`, сессии и воркспейсы сервера;
- порт `4315`, наружу публикуется как `localhost:4315`;
- проверить версию в контейнере: `docker run --rm ghcr.io/ciricc/resensa-server:<version> --version`.

Аутентификации в сервере пока нет: не открывайте порт в интернет; для удалённого доступа используйте VPN (Tailscale/WireGuard) или reverse proxy с forward-auth (Authelia/Authentik/oauth2-proxy).

## Использование

1. Запустите сервер (он откроет настройки) и убедитесь в блоке **Harness**, что Pi найден; при желании выберите модель и thinking level.
2. Откройте любое видео на YouTube с субтитрами — виджет Resensa появится под плеером справа.
3. Нажмите **Самэри** (или стрелку рядом, чтобы выбрать пресет). Ответ начнёт стримиться в виджет.
4. Задавайте вопросы в поле ввода — они продолжают тот же чат.
5. История чатов по текущему видео — в меню **История** в шапке виджета; там же удаление и переключение чатов.
6. Для нового чата по этому же видео нажмите **+**; для другого пресета выберите его в меню кнопки Самэри.
7. Копирование чата — кнопка копирования и меню рядом (plain text / markdown с таймкодами-ссылками).

Настройки (пресеты, модель, thinking, путь к harness, очистка данных) — в **Settings UI** сервера: `http://localhost:4315/` (или кнопка **Настройки** в попапе расширения). Адрес сервера при необходимости меняется в попапе расширения (по умолчанию `http://localhost:4315`).

### Пресеты и таймкоды

Пресет — это системный промпт для самэри и чата (до 10 пресетов, один дефолтный). В промпте можно использовать метку `{{ts:MM:SS}}`: модель ставит её рядом с утверждением, а виджет превращает в кликабельный таймкод с перемоткой видео. Пример инструкции для модели: «Используй `{{ts:MM:SS}}`, чтобы указать на таймкод».

## Разработка

```
extension/src/content   виджет YouTube: панель, чат, markdown/mermaid/таблицы, извлечение субтитров
extension/src/popup     попап расширения: адрес сервера, статус, язык
extension/src/background service worker: прокси запросов и SSE к серверу
extension/src/shared    API-клиент, i18n, конфиг
extension/public/_locales  локализация манифеста (WebExtensions _locales)
extension/scripts/e2e.mjs  браузерный e2e (реальный YouTube + фейковый сервер)
server/                 Go API, Settings UI (React + Vite + Tailwind), адаптер Pi, Dockerfile
docs/                   глоссарий и ADR
```

Стек расширения: React 18, TypeScript, Vite 5, Tailwind CSS 3, lucide-react, react-markdown + KaTeX + mermaid, `_locales` + собственный рантайм-i18n для UI (ru/en).

```sh
# расширение
cd extension
pnpm install
pnpm dev            # разработка с Vite
pnpm screenshot     # перегенерировать docs/screenshot.png (mock YouTube + English UI)
pnpm build          # сборка Chrome
pnpm build:firefox  # сборка Firefox
pnpm test:e2e       # e2e в headless Chromium

# сервер
cd server
make build          # Go-бинарь со встроенной Settings UI
go test ./...
make web            # пересобрать Settings UI (web/) в internal/web/static
cd web && pnpm test:ui   # UI-смоук в headless Chromium
```

CI (`.github/workflows/ci.yml`) собирает расширение и тестирует/собирает сервер.

### Релизы и версионирование

Версия всего продукта задаётся одним SemVer-тегом `vX.Y.Z` (расширение и сервер версионируются вместе). Пре-релизные суффиксы пока не поддерживаются: Chrome требует числовую версию в манифесте.

Цикл релиза:

```sh
# изменения в main, тесты зелёные
git tag v0.2.0
git push origin v0.2.0
```

Тег запускает `.github/workflows/release.yml`, который:

1. Проверяет формат тега `vX.Y.Z`.
2. Собирает расширение с этой версией (`RESENSA_VERSION` → `manifest.json`): `resensa-extension-chrome-<version>.zip` и `resensa-extension-firefox-<version>.xpi`.
3. Тестирует сервер и собирает бинарники `resensa-server-<version>-<os>-<arch>` (linux/darwin amd64+arm64, windows amd64) с версией в `--version`.
4. Собирает multi-arch Docker-образ и пушит в GHCR: `ghcr.io/ciricc/resensa-server:<version>`, `:<major>.<minor>`, `:latest` и `:sha-<short>`.
5. Публикует GitHub Release с артефактами, `SHA256SUMS.txt` и автоматическими release notes.

Локально версия подставляется так: расширение — `RESENSA_VERSION=0.2.0 pnpm build` (по умолчанию `package.json`), сервер — `make build VERSION=0.2.0` (по умолчанию `dev`). API остаётся `/api/v1`; при несовместимых изменениях контракта поднимаем minor/major-версию и обновляем расширение и сервер вместе.

См. также: [extension/README.md](./extension/README.md), [server/README.md](./server/README.md), [docs/GLOSSARY.md](./docs/GLOSSARY.md), [docs/adr](./docs/adr).
