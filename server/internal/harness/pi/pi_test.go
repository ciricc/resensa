package pi

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"resensa-server/internal/harness"
)

const sampleSession = `{"type":"session","version":3,"id":"sess-1","timestamp":"2026-01-02T03:04:05.000Z","cwd":"/tmp/w"}
{"type":"message","id":"a1","parentId":null,"timestamp":"2026-01-02T03:04:05.000Z","message":{"role":"system","content":"","sections":{"preamble":"You summarize. {{language}}"}}}
{"type":"message","id":"a2","parentId":"a1","timestamp":"2026-01-02T03:04:06.000Z","message":{"role":"user","content":"<resensa_transcript>\n[00:00] hi\n</resensa_transcript>"}}
{"type":"message","id":"a3","parentId":"a2","timestamp":"2026-01-02T03:04:07.000Z","message":{"role":"assistant","content":[{"type":"text","text":"Summary text"}]}}
{"type":"session_info","id":"a4","parentId":"a3","timestamp":"2026-01-02T03:04:07.000Z","name":"My Video"}
{"type":"message","id":"a5","parentId":"a4","timestamp":"2026-01-02T03:04:08.000Z","message":{"role":"user","content":"User question: Why?"}}
{"type":"message","id":"a6","parentId":"a5","timestamp":"2026-01-02T03:04:09.000Z","message":{"role":"assistant","content":[{"type":"text","text":"Because."}]}}
`

func TestSessionParsingAndCRUD(t *testing.T) {
	dataDir := t.TempDir()
	a := New(dataDir, "pi")
	dir := filepath.Join(dataDir, "sessions", "vid123")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	p := filepath.Join(dir, "2026-01-02T03-04-05-000Z_sess-1.jsonl")
	if err := os.WriteFile(p, []byte(sampleSession), 0o644); err != nil {
		t.Fatal(err)
	}

	list, err := a.ListSessions("vid123")
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 1 || list[0].ID != "sess-1" || list[0].Title != "My Video" || list[0].Preview != "Summary text" {
		t.Fatalf("unexpected list: %+v", list)
	}

	sess, err := a.ReadSession("vid123", "sess-1")
	if err != nil {
		t.Fatal(err)
	}
	if sess.SystemPrompt != "You summarize. {{language}}" {
		t.Fatalf("system prompt = %q", sess.SystemPrompt)
	}
	if len(sess.Messages) != 4 {
		t.Fatalf("messages = %+v", sess.Messages)
	}

	if err := a.DeleteSession("vid123", "sess-1"); err != nil {
		t.Fatal(err)
	}
	if _, err := a.ReadSession("vid123", "sess-1"); !errors.Is(err, harness.ErrNotFound) {
		t.Fatalf("expected ErrNotFound, got %v", err)
	}
	if _, err := a.ReadSession("../etc", "x"); !errors.Is(err, harness.ErrNotFound) {
		t.Fatalf("invalid id should be ErrNotFound, got %v", err)
	}
}

func TestWipeSessions(t *testing.T) {
	dataDir := t.TempDir()
	a := New(dataDir, "pi")
	dir := filepath.Join(dataDir, "sessions", "vid")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	_ = os.WriteFile(filepath.Join(dir, "x_sess.jsonl"), []byte(sampleSession), 0o644)
	n, err := a.WipeSessions()
	if err != nil {
		t.Fatal(err)
	}
	if n != 1 {
		t.Fatalf("deleted = %d", n)
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Fatalf("sessions dir still exists")
	}
}

func TestStreamWithFakeHarness(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("shell script harness test")
	}
	dataDir := t.TempDir()
	bin := filepath.Join(dataDir, "fake-pi")
	argsFile := filepath.Join(dataDir, "args.txt")
	t.Setenv("PI_ARGS_FILE", argsFile)
	script := `#!/bin/sh
if [ -n "$PI_ARGS_FILE" ]; then echo "$@" > "$PI_ARGS_FILE"; fi
if [ "$1" = "--version" ]; then echo "1.2.3"; exit 0; fi
if [ "$1" = "--list-models" ]; then
  echo "provider  model   context"
  echo "anthropic claude-sonnet 200K"
  exit 0
fi
# read stdin and emit pi-like JSONL events
cat > /dev/null
echo '{"type":"message_update","assistantMessageEvent":{"type":"text_delta","delta":"Hello "}}'
echo '{"type":"message_update","assistantMessageEvent":{"type":"text_delta","delta":"world"}}'
echo '{"type":"message_end","message":{"role":"assistant","content":[{"type":"text","text":"Hello world"}]}}'
`
	if err := os.WriteFile(bin, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	a := New(dataDir, bin)

	ctx := context.Background()
	v, err := a.Version(ctx)
	if err != nil || v != "1.2.3" {
		t.Fatalf("version=%q err=%v", v, err)
	}
	models, err := a.Models(ctx)
	if err != nil || len(models) != 1 || models[0].ID != "anthropic/claude-sonnet" {
		t.Fatalf("models=%+v err=%v", models, err)
	}

	var out strings.Builder
	err = a.Stream(ctx, harness.TurnRequest{
		VideoID:      "vid",
		SessionID:    "sid",
		SessionName:  "Title",
		SystemPrompt: "sys",
		Prompt:       "prompt",
		Model:        "anthropic/claude-sonnet",
		Thinking:     "high",
	}, func(text string) error {
		out.WriteString(text)
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if out.String() != "Hello world" {
		t.Fatalf("streamed = %q", out.String())
	}
	argsRaw, err := os.ReadFile(argsFile)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(argsRaw), "--thinking high") || !strings.Contains(string(argsRaw), "--model anthropic/claude-sonnet") {
		t.Fatalf("harness args missing thinking/model: %s", argsRaw)
	}
}
