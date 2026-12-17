# Resensa Extension

Браузерное расширение Resensa (Chrome MV3, Firefox): виджет на странице YouTube. Основное описание проекта, установка и использование — в [корневом README](../README.md).

Кратко: расширение извлекает субтитры видео, отправляет их локальному серверу (`../server`) и стримит самэри/чат в виджет. Настройки (пресеты, модель, thinking, harness) живут на сервере; расширение хранит только адрес сервера (`chrome.storage.local`, ключ `resensa_server_url`, по умолчанию `http://localhost:4315`) и выбранный язык интерфейса.

## Как работает

- `fetchTranscript` (content script, origin YouTube): берёт `INNERTUBE_CONTEXT` со страницы видео и вызывает InnerTube `get_panel` (`PAmodern_transcript_view`), получая сегменты транскрипта с таймстемпами; fallback — `captionTracks` + `timedtext` (запросы из service worker YouTube отклоняет 403, поэтому запросы идут из content script).
- Создание чата: `POST /api/v1/videos/{videoId}/conversations` (`{title, presetId?, question?, transcript}`) → SSE `conversation` / `token` / `done` / `error`.
- Follow-up: `POST /api/v1/videos/{videoId}/conversations/{id}/messages` (`{text}`) → тот же SSE-поток.
- История: `GET /api/v1/videos/{videoId}/conversations`, открытие — `GET .../conversations/{id}`, удаление — `DELETE`.
- Транскрипт извлекается из субтитров YouTube (без STT) и дальше живёт в сессии Pi на сервере.

## Сборка и проверка

```sh
pnpm install
pnpm build            # Chrome: dist/
pnpm build:firefox    # Firefox: dist-firefox/
pnpm pack:firefox     # .xpi в web-ext-artifacts/
pnpm test:e2e         # headless Chromium: реальный YouTube + фейковый сервер
```

`pnpm test:e2e` требует `pnpm build` и локальный Chromium (`CHROMIUM_PATH` переопределяет путь).

Установка: Chrome — `chrome://extensions` → Режим разработчика → **Загрузить распакованное расширение** → `dist/`; Firefox — `about:debugging#/runtime/this-firefox` → **Загрузить временное дополнение** → `dist-firefox/manifest.json`.

## Структура

```
src/content      виджет YouTube: панель, чат, markdown/mermaid/таблицы, извлечение субтитров
src/popup        попап: адрес сервера, статус, язык
src/background   service worker: прокси запросов и SSE к серверу
src/shared       API-клиент, i18n, конфиг
public/_locales  локализация манифеста (WebExtensions _locales)
scripts/e2e.mjs  e2e (реальный YouTube + фейковый сервер)
```

Стек: React 18, TypeScript, Vite 5, Tailwind CSS 3, lucide-react, react-markdown + KaTeX + mermaid; локализация — стандартные `_locales` для манифеста и собственный рантайм-i18n (ru/en) с переключением языка в попапе.
