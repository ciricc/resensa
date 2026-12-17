.PHONY: extension extension-firefox server web docker test-server test-ui

extension:
	cd extension && pnpm build

extension-firefox:
	cd extension && pnpm build:firefox

server:
	cd server && make build

web:
	cd server && make web

docker:
	cd server && make docker

test-server:
	cd server && go test ./...

test-ui:
	cd server && make build && cd web && pnpm test:ui
