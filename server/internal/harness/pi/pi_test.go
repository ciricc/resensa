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

func TestSessionParsingToolCalls(t *testing.T) {
	dataDir := t.TempDir()
	a := New(dataDir, "pi")
	dir := filepath.Join(dataDir, "sessions", "vid123")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	session := `{"type":"session","version":3,"id":"sess-tools","timestamp":"2026-01-02T03:04:05.000Z","cwd":"/tmp/w"}
{"type":"message","id":"a1","parentId":null,"timestamp":"2026-01-02T03:04:05.000Z","message":{"role":"system","content":"","sections":{"preamble":"sys"}}}
{"type":"message","id":"a2","parentId":"a1","timestamp":"2026-01-02T03:04:06.000Z","message":{"role":"user","content":"question"}}
{"type":"message","id":"a3","parentId":"a2","timestamp":"2026-01-02T03:04:07.000Z","message":{"role":"assistant","content":[{"type":"toolCall","id":"call-1","name":"mcp__search_http__web_search","arguments":{"query":"facts"}}]}}
{"type":"message","id":"a4","parentId":"a3","timestamp":"2026-01-02T03:04:08.000Z","message":{"role":"toolResult","toolCallId":"call-1","toolName":"mcp__search_http__web_search","content":[{"type":"text","text":"result text"}],"isError":false}}
{"type":"message","id":"a5","parentId":"a4","timestamp":"2026-01-02T03:04:09.000Z","message":{"role":"assistant","content":[{"type":"text","text":"Final answer"}]}}
{"type":"message","id":"a6","parentId":"a5","timestamp":"2026-01-02T03:04:10.000Z","message":{"role":"user","content":"follow-up"}}
{"type":"message","id":"a7","parentId":"a6","timestamp":"2026-01-02T03:04:11.000Z","message":{"role":"assistant","content":[{"type":"toolCall","id":"call-2","name":"skill_read","arguments":{"path":"/skills/demo/SKILL.md"}}]}}
`
	if err := os.WriteFile(filepath.Join(dir, "2026-01-02T03-04-05-000Z_sess-tools.jsonl"), []byte(session), 0o644); err != nil {
		t.Fatal(err)
	}
	sess, err := a.ReadSession("vid123", "sess-tools")
	if err != nil {
		t.Fatal(err)
	}
	if len(sess.Messages) != 4 {
		t.Fatalf("messages = %+v", sess.Messages)
	}
	final := sess.Messages[1]
	if final.Role != "assistant" || final.Content != "Final answer" || len(final.Tools) != 1 {
		t.Fatalf("assistant with tools = %+v", final)
	}
	tc := final.Tools[0]
	if tc.ID != "call-1" || tc.Name != "mcp__search_http__web_search" || tc.Args != `{"query":"facts"}` || tc.IsError || tc.Result != "result text" {
		t.Fatalf("tool call = %+v", tc)
	}
	last := sess.Messages[3]
	if last.Role != "assistant" || last.Content != "" || len(last.Tools) != 1 || last.Tools[0].Name != "skill_read" {
		t.Fatalf("pending tool-only assistant = %+v", last)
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
echo '{"type":"tool_execution_start","toolCallId":"call-1","toolName":"skill_read","args":{"path":"/skills/demo/SKILL.md"}}'
echo '{"type":"tool_execution_end","toolCallId":"call-1","toolName":"skill_read","result":{"content":[{"type":"text","text":"skill body"}]},"isError":false,"durationMs":12}'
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
	var toolEvents []harness.StreamEvent
	err = a.Stream(ctx, harness.TurnRequest{
		VideoID:      "vid",
		SessionID:    "sid",
		SessionName:  "Title",
		SystemPrompt: "sys",
		Prompt:       "prompt",
		Model:        "anthropic/claude-sonnet",
		Thinking:     "high",
	}, func(ev harness.StreamEvent) error {
		if ev.Type == "text" {
			out.WriteString(ev.Text)
		} else {
			toolEvents = append(toolEvents, ev)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if out.String() != "Hello world" {
		t.Fatalf("streamed = %q", out.String())
	}
	if len(toolEvents) != 2 || toolEvents[0].Type != "tool_start" || toolEvents[0].Tool == nil || toolEvents[0].Tool.Args != `{"path":"/skills/demo/SKILL.md"}` {
		t.Fatalf("tool events = %+v", toolEvents)
	}
	if end := toolEvents[1]; end.Type != "tool_end" || end.Tool == nil || end.Tool.IsError || end.Tool.DurationMs != 12 || end.Tool.Result != "skill body" || !end.Tool.Done {
		t.Fatalf("tool end event = %+v", end)
	}
	argsRaw, err := os.ReadFile(argsFile)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(argsRaw), "--thinking high") || !strings.Contains(string(argsRaw), "--model anthropic/claude-sonnet") {
		t.Fatalf("harness args missing thinking/model: %s", argsRaw)
	}
}

func TestStreamCapabilitiesFlags(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("shell script harness test")
	}
	home := t.TempDir()
	t.Setenv("HOME", home)

	skillDir := filepath.Join(home, ".agents", "skills", "demo")
	if err := os.MkdirAll(skillDir, 0o755); err != nil {
		t.Fatal(err)
	}
	skillMD := "---\nname: demo\ndescription: Demo skill\n---\n\n# Demo\n"
	if err := os.WriteFile(filepath.Join(skillDir, "SKILL.md"), []byte(skillMD), 0o644); err != nil {
		t.Fatal(err)
	}
	mcpDir := filepath.Join(home, ".pi", "agent")
	if err := os.MkdirAll(mcpDir, 0o755); err != nil {
		t.Fatal(err)
	}
	mcpJSON := `{"mcpServers":{"search-http":{"url":"http://localhost:18080/mcp"},"local":{"command":"npx"}}}`
	if err := os.WriteFile(filepath.Join(mcpDir, "mcp.json"), []byte(mcpJSON), 0o644); err != nil {
		t.Fatal(err)
	}

	dataDir := t.TempDir()
	argsFile := filepath.Join(dataDir, "args.txt")
	envFile := filepath.Join(dataDir, "env.txt")
	t.Setenv("PI_ARGS_FILE", argsFile)
	t.Setenv("PI_ENV_FILE", envFile)
	bin := filepath.Join(dataDir, "fake-pi")
	script := `#!/bin/sh
if [ -n "$PI_ARGS_FILE" ]; then echo "$@" > "$PI_ARGS_FILE"; fi
if [ -n "$PI_ENV_FILE" ]; then echo "$RESENSA_SKILL_ROOTS" > "$PI_ENV_FILE"; fi
cat > /dev/null
echo '{"type":"message_end","message":{"role":"assistant","content":[{"type":"text","text":"OK"}]}}'
`
	if err := os.WriteFile(bin, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	a := New(dataDir, bin)
	ctx := context.Background()

	if err := a.Stream(ctx, harness.TurnRequest{
		VideoID: "vid", SessionID: "sid", SystemPrompt: "sys", Prompt: "prompt",
		Skills: []string{"demo", "missing"}, McpServers: []string{"search-http"},
	}, func(harness.StreamEvent) error { return nil }); err != nil {
		t.Fatal(err)
	}
	rawArgs, _ := os.ReadFile(argsFile)
	args := string(rawArgs)
	for _, want := range []string{
		"-e builtin:mcp", "--approve", "--no-skills", "--no-extensions",
		"--tools skill_read,mcp__search_http__*", "resensa-tools.ts",
	} {
		if !strings.Contains(args, want) {
			t.Fatalf("args missing %q: %s", want, args)
		}
	}
	if strings.Contains(args, "--no-tools") || strings.Contains(args, "--no-mcp") {
		t.Fatalf("args unexpectedly disable tools/mcp: %s", args)
	}
	rawEnv, _ := os.ReadFile(envFile)
	if strings.TrimSpace(string(rawEnv)) != skillDir {
		t.Fatalf("RESENSA_SKILL_ROOTS = %q", rawEnv)
	}
	extPath := filepath.Join(dataDir, "extensions", "resensa-tools.ts")
	if _, err := os.Stat(extPath); err != nil {
		t.Fatalf("embedded extension not written: %v", err)
	}
	mcpOutPath := filepath.Join(dataDir, "workspaces", "vid", ".pi", "mcp.json")
	rawMCP, err := os.ReadFile(mcpOutPath)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(rawMCP), `"search-http"`) || !strings.Contains(string(rawMCP), `"exposure": "direct"`) || !strings.Contains(string(rawMCP), `"local"`) || !strings.Contains(string(rawMCP), `http://localhost:18080/mcp`) {
		t.Fatalf("workspace mcp override = %s", rawMCP)
	}
	// In a container, localhost MCP URLs are mapped to the Docker host gateway.
	t.Setenv("RESENSA_IN_CONTAINER", "1")
	if err := a.Stream(ctx, harness.TurnRequest{
		VideoID: "vid", SessionID: "sid", SystemPrompt: "sys", Prompt: "prompt",
		Skills: []string{"demo"}, McpServers: []string{"search-http"},
	}, func(harness.StreamEvent) error { return nil }); err != nil {
		t.Fatal(err)
	}
	rawMCP, _ = os.ReadFile(mcpOutPath)
	if !strings.Contains(string(rawMCP), `http://host.docker.internal:18080/mcp`) {
		t.Fatalf("localhost URL not rewritten in container: %s", rawMCP)
	}
	t.Setenv("RESENSA_IN_CONTAINER", "")

	// No capabilities selected: default locked-down invocation.
	t.Setenv("PI_ARGS_FILE", argsFile)
	if err := a.Stream(ctx, harness.TurnRequest{
		VideoID: "vid", SessionID: "sid", SystemPrompt: "sys", Prompt: "prompt",
	}, func(harness.StreamEvent) error { return nil }); err != nil {
		t.Fatal(err)
	}
	rawArgs, _ = os.ReadFile(argsFile)
	args = string(rawArgs)
	for _, want := range []string{"--no-tools", "--no-mcp", "--no-skills", "--no-extensions"} {
		if !strings.Contains(args, want) {
			t.Fatalf("default args missing %q: %s", want, args)
		}
	}
	if _, err := os.Stat(mcpOutPath); !os.IsNotExist(err) {
		t.Fatalf("workspace mcp override should be removed")
	}
}
