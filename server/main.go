package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"runtime"
	"strings"
	"syscall"
	"time"

	"resensa-server/internal/api"
	"resensa-server/internal/config"
	"resensa-server/internal/harness"
	"resensa-server/internal/harness/pi"
	"resensa-server/internal/server"
	"resensa-server/internal/web"
)

// version is injected at release build time via -ldflags "-X main.version=x.y.z".
var version = "dev"

func main() {
	noOpen := flag.Bool("no-open", false, "do not open the Settings UI in the browser")
	showVersion := flag.Bool("version", false, "print version and exit")
	flag.Parse()

	if *showVersion {
		fmt.Println("resensa-server " + version)
		return
	}

	store, err := config.Load()
	if err != nil {
		log.Fatalf("config: %v", err)
	}
	cfg := store.Snapshot()

	handler := server.New(store, func(c config.Config) harness.Adapter {
		return pi.New(c.DataDir, c.HarnessPath)
	})
	generated, err := api.NewServer(handler, api.WithPathPrefix("/api/v1"))
	if err != nil {
		log.Fatalf("api server: %v", err)
	}

	host := strings.TrimSpace(os.Getenv("RESENSA_HOST"))
	if host == "" {
		host = "127.0.0.1"
	}
	listenAddr := net.JoinHostPort(host, itoa(cfg.Port))
	ln, err := net.Listen("tcp", listenAddr)
	if err != nil {
		log.Fatalf("listen on %s: %v\nIs another Resensa server already running? Use the port setting or RESENSA_PORT to pick another port.", listenAddr, err)
	}

	httpServer := &http.Server{
		Handler:           server.RootHandler(generated, web.Handler()),
		ReadHeaderTimeout: 10 * time.Second,
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	go func() {
		<-ctx.Done()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = httpServer.Shutdown(shutdownCtx)
	}()

	displayHost := host
	if host == "0.0.0.0" || host == "::" || host == "[::]" {
		displayHost = "localhost"
	}
	url := "http://" + net.JoinHostPort(displayHost, itoa(cfg.Port)) + "/"
	printBanner(cfg, url, store.Path())

	if shouldOpenBrowser(*noOpen) {
		openBrowser(url)
	}

	if err := httpServer.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatalf("serve: %v", err)
	}
}

func printBanner(cfg config.Config, url, configPath string) {
	harnessLine := cfg.HarnessPath + " (not found)"
	vctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	if v, err := pi.New(cfg.DataDir, cfg.HarnessPath).Version(vctx); err == nil {
		harnessLine = cfg.HarnessPath + " " + v
	}
	cancel()

	fmt.Printf("\n"+
		"  Resensa server %s is running\n\n"+
		"    Settings  %s\n"+
		"    Harness   %s\n"+
		"    Data      %s\n"+
		"    Config    %s\n\n"+
		"  Keep this window open while you use the extension.\n"+
		"  Press Ctrl+C to stop.\n\n",
		version, url, harnessLine, cfg.DataDir, configPath)
}

func shouldOpenBrowser(noOpen bool) bool {
	if noOpen {
		return false
	}
	if os.Getenv("RESENSA_NO_OPEN") != "" || os.Getenv("CI") != "" {
		return false
	}
	return true
}

func openBrowser(url string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		cmd = exec.Command("open", url)
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	default:
		cmd = exec.Command("xdg-open", url)
	}
	if err := cmd.Start(); err != nil {
		return
	}
	go func() { _ = cmd.Wait() }()
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var buf [20]byte
	i := len(buf)
	for n > 0 {
		i--
		buf[i] = byte('0' + n%10)
		n /= 10
	}
	return string(buf[i:])
}
