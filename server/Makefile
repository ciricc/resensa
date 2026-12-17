OGEN ?= ogen
PNPM ?= pnpm
VERSION ?= dev
LDFLAGS ?= -s -w -X main.version=$(VERSION)

.PHONY: generate web web-install build test test-ui run vet docker

generate:
	$(OGEN) --target internal/api --package api api/openapi.yaml

web-install:
	cd web && $(PNPM) install

web:
	cd web && $(PNPM) build

# Built UI assets in internal/web/static are committed, so `go build` works
# without Node. Run `make web` after changing anything under web/.
build:
	go build -trimpath -ldflags "$(LDFLAGS)" -o bin/resensa-server .

test:
	go test ./...

vet:
	go vet ./...

test-ui: build
	cd web && $(PNPM) test:ui

run: build
	./bin/resensa-server

docker:
	docker build --build-arg VERSION=$(VERSION) -t resensa-server:latest .
