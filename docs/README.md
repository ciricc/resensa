# Resensa docs

Документация опенсорсной версии Resensa.

- [GLOSSARY.md](./GLOSSARY.md) — доменные термины (Сервер, Widget, Transcript, Conversation, Preset, Harness Session и др.).
- [docs/adr/](./docs/adr/) — принятые архитектурные решения.

Связанные репозитории:

- `../server` — сервер: локальный Go-бинарь (API + Settings UI), вызывающий harness CLI.
- `../extension` — браузерное расширение (виджет на YouTube), контракт с сервером.

Контракт API сервера: OpenAPI-спека в `../server/api/openapi.yaml`.
