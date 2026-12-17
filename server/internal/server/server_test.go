package server_test

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"resensa-server/internal/api"
	"resensa-server/internal/config"
	"resensa-server/internal/harness"
	"resensa-server/internal/server"
)

type fakeAdapter struct {
	sessions map[string]*harness.Session
	wipeN    int
}

func newFakeAdapter() *fakeAdapter {
	return &fakeAdapter{sessions: map[string]*harness.Session{}}
}

func (f *fakeAdapter) Name() string                            { return "fake" }
func (f *fakeAdapter) Version(context.Context) (string, error) { return "9.9.9", nil }
func (f *fakeAdapter) Models(context.Context) ([]harness.Model, error) {
	return []harness.Model{{ID: "p/m", Provider: "p"}}, nil
}
func (f *fakeAdapter) NewSessionID() string { return "sess-new" }
func (f *fakeAdapter) Stream(_ context.Context, req harness.TurnRequest, emit harness.EmitFunc) error {
	if req.SessionName != "" {
		f.sessions[req.VideoID+"/"+req.SessionID] = &harness.Session{
			ID:           req.SessionID,
			Title:        req.SessionName,
			CreatedAt:    time.Unix(1700000000, 0).UTC(),
			SystemPrompt: req.SystemPrompt,
			Messages: []harness.Message{
				{Role: "user", Content: req.Prompt},
				{Role: "assistant", Content: "answer"},
			},
		}
	} else {
		s := f.sessions[req.VideoID+"/"+req.SessionID]
		if s == nil {
			return harness.ErrNotFound
		}
		s.Messages = append(s.Messages,
			harness.Message{Role: "user", Content: req.Prompt},
			harness.Message{Role: "assistant", Content: "follow-up"},
		)
	}
	if err := emit(harness.StreamEvent{Type: "tool_start", Tool: &harness.ToolEvent{ID: "call-1", Name: "mcp__search_http__web_search", Args: `{"query":"test"}`}}); err != nil {
		return err
	}
	if err := emit(harness.StreamEvent{Type: "tool_end", Tool: &harness.ToolEvent{ID: "call-1", Name: "mcp__search_http__web_search", IsError: false, DurationMs: 42, Result: "ok", Done: true}}); err != nil {
		return err
	}
	for _, part := range []string{"Hello ", "world"} {
		if err := emit(harness.StreamEvent{Type: "text", Text: part}); err != nil {
			return err
		}
	}
	return nil
}
func (f *fakeAdapter) ListSessions(videoID string) ([]harness.SessionInfo, error) {
	var out []harness.SessionInfo
	for k, s := range f.sessions {
		if strings.HasPrefix(k, videoID+"/") {
			out = append(out, harness.SessionInfo{ID: s.ID, Title: s.Title, CreatedAt: s.CreatedAt, Preview: "answer"})
		}
	}
	return out, nil
}
func (f *fakeAdapter) ReadSession(videoID, id string) (*harness.Session, error) {
	s := f.sessions[videoID+"/"+id]
	if s == nil {
		return nil, harness.ErrNotFound
	}
	return s, nil
}
func (f *fakeAdapter) DeleteSession(videoID, id string) error {
	if f.sessions[videoID+"/"+id] == nil {
		return harness.ErrNotFound
	}
	delete(f.sessions, videoID+"/"+id)
	return nil
}
func (f *fakeAdapter) WipeSessions() (int, error) {
	n := len(f.sessions)
	f.sessions = map[string]*harness.Session{}
	return n, nil
}

func newTestServer(t *testing.T, fa *fakeAdapter) *httptest.Server {
	t.Helper()
	dir := t.TempDir()
	t.Setenv("RESENSA_DATA_DIR", dir)
	t.Setenv("RESENSA_CONFIG", filepath.Join(dir, "config.json"))
	store, err := config.Load()
	if err != nil {
		t.Fatal(err)
	}
	h := server.New(store, func(config.Config) harness.Adapter { return fa })
	gen, err := api.NewServer(h, api.WithPathPrefix("/api/v1"))
	if err != nil {
		t.Fatal(err)
	}
	ts := httptest.NewServer(server.RootHandler(gen, http.NotFoundHandler()))
	t.Cleanup(ts.Close)
	return ts
}

func doJSON(t *testing.T, method, url, body string) (int, []byte) {
	t.Helper()
	req, err := http.NewRequest(method, url, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, raw
}

func TestSettingsPresetsAndStatus(t *testing.T) {
	fa := newFakeAdapter()
	ts := newTestServer(t, fa)

	code, raw := doJSON(t, "GET", ts.URL+"/api/v1/status", "")
	if code != 200 || !strings.Contains(string(raw), `"harnessAvailable":true`) {
		t.Fatalf("status %d %s", code, raw)
	}
	code, raw = doJSON(t, "GET", ts.URL+"/api/v1/settings", "")
	if code != 200 || !strings.Contains(string(raw), `"defaultPresetId":"default"`) {
		t.Fatalf("settings %d %s", code, raw)
	}
	// update model and thinking
	code, raw = doJSON(t, "PUT", ts.URL+"/api/v1/settings", `{"model":"anthropic/claude-sonnet","thinking":"high"}`)
	if code != 200 || !strings.Contains(string(raw), `"model":"anthropic/claude-sonnet"`) || !strings.Contains(string(raw), `"thinking":"high"`) {
		t.Fatalf("update settings %d %s", code, raw)
	}
	code, raw = doJSON(t, "PUT", ts.URL+"/api/v1/settings", `{"thinking":"bogus"}`)
	if code != 400 {
		t.Fatalf("invalid thinking should be rejected: %d %s", code, raw)
	}
	code, raw = doJSON(t, "PUT", ts.URL+"/api/v1/settings", `{"thinking":""}`)
	if code != 200 || !strings.Contains(string(raw), `"thinking":""`) {
		t.Fatalf("clear thinking %d %s", code, raw)
	}
	code, raw = doJSON(t, "PUT", ts.URL+"/api/v1/settings", `{"uiLanguage":"ru"}`)
	if code != 200 || !strings.Contains(string(raw), `"uiLanguage":"ru"`) {
		t.Fatalf("update uiLanguage %d %s", code, raw)
	}
	code, raw = doJSON(t, "PUT", ts.URL+"/api/v1/settings", `{"uiLanguage":"de"}`)
	if code != 400 {
		t.Fatalf("invalid uiLanguage should be rejected: %d %s", code, raw)
	}
	code, raw = doJSON(t, "PUT", ts.URL+"/api/v1/settings", `{"skills":["argument-check","argument-check"],"mcpServers":["search"]}`)
	if code != 200 || !strings.Contains(string(raw), `"skills":["argument-check"]`) || !strings.Contains(string(raw), `"mcpServers":["search"]`) {
		t.Fatalf("update agent settings %d %s", code, raw)
	}
	code, raw = doJSON(t, "GET", ts.URL+"/api/v1/agent/capabilities", "")
	if code != 200 || !strings.Contains(string(raw), `"skills":[`) || !strings.Contains(string(raw), `"mcpServers":[`) {
		t.Fatalf("capabilities %d %s", code, raw)
	}
	// create preset
	code, raw = doJSON(t, "POST", ts.URL+"/api/v1/presets", `{"name":"Brief","prompt":"Summarize briefly"}`)
	if code != 201 {
		t.Fatalf("create preset %d %s", code, raw)
	}
	var created api.Preset
	if err := json.Unmarshal(raw, &created); err != nil || created.ID == "" {
		t.Fatalf("preset json: %v %s", err, raw)
	}
	// update preset
	code, raw = doJSON(t, "PUT", ts.URL+"/api/v1/presets/"+created.ID, `{"name":"Brief 2","prompt":"p"}`)
	if code != 200 || !strings.Contains(string(raw), `"name":"Brief 2"`) {
		t.Fatalf("update preset %d %s", code, raw)
	}
	// set default to created, then delete it -> default falls back
	code, raw = doJSON(t, "PUT", ts.URL+"/api/v1/settings", `{"defaultPresetId":"`+created.ID+`"}`)
	if code != 200 {
		t.Fatalf("set default %d %s", code, raw)
	}
	code, raw = doJSON(t, "DELETE", ts.URL+"/api/v1/presets/"+created.ID, "")
	if code != 204 {
		t.Fatalf("delete preset %d %s", code, raw)
	}
	code, raw = doJSON(t, "GET", ts.URL+"/api/v1/presets", "")
	if code != 200 || !strings.Contains(string(raw), `"defaultPresetId":"default"`) {
		t.Fatalf("presets after delete %d %s", code, raw)
	}
	code, _ = doJSON(t, "DELETE", ts.URL+"/api/v1/presets/default", "")
	if code != 400 {
		t.Fatalf("deleting last preset should fail: %d", code)
	}
	code, raw = doJSON(t, "GET", ts.URL+"/api/v1/models", "")
	if code != 200 || !strings.Contains(string(raw), `"id":"p/m"`) {
		t.Fatalf("models %d %s", code, raw)
	}
	// preset cap: fill up to MaxPresets, the next create must be rejected
	code, raw = doJSON(t, "GET", ts.URL+"/api/v1/presets", "")
	if code != 200 {
		t.Fatalf("presets %d %s", code, raw)
	}
	var presetsResp struct {
		Presets []api.Preset `json:"presets"`
	}
	if err := json.Unmarshal(raw, &presetsResp); err != nil {
		t.Fatalf("presets json: %v %s", err, raw)
	}
	for i := len(presetsResp.Presets); i < config.MaxPresets; i++ {
		code, raw = doJSON(t, "POST", ts.URL+"/api/v1/presets", fmt.Sprintf(`{"name":"P%d","prompt":"p"}`, i))
		if code != 201 {
			t.Fatalf("create preset %d: %d %s", i, code, raw)
		}
	}
	code, raw = doJSON(t, "POST", ts.URL+"/api/v1/presets", `{"name":"Too many","prompt":"p"}`)
	if code != 400 || !strings.Contains(string(raw), "at most") {
		t.Fatalf("preset cap not enforced: %d %s", code, raw)
	}
}

func TestConversationFlowSSE(t *testing.T) {
	fa := newFakeAdapter()
	ts := newTestServer(t, fa)

	body := `{"title":"My Video","transcript":[{"startMs":0,"text":"hello"},{"startMs":65000,"text":"world"}]}`
	code, raw := doJSON(t, "POST", ts.URL+"/api/v1/videos/vid123/conversations", body)
	if code != 200 {
		t.Fatalf("create %d %s", code, raw)
	}
	sse := string(raw)
	for _, want := range []string{"event: conversation", `"id":"sess-new"`, "event: tool", `"phase":"start"`, `"phase":"end"`, `"durationMs":42`, "event: token", `"text":"Hello "`, "event: done"} {
		if !strings.Contains(sse, want) {
			t.Fatalf("SSE missing %q:\n%s", want, sse)
		}
	}
	// check the stored first prompt contained the tagged transcript
	sess := fa.sessions["vid123/sess-new"]
	if sess == nil {
		t.Fatal("session not created")
	}
	if !strings.Contains(sess.Messages[0].Content, "<resensa_transcript>") || !strings.Contains(sess.Messages[0].Content, "[01:05] world") {
		t.Fatalf("first prompt: %q", sess.Messages[0].Content)
	}
	if !strings.Contains(sess.SystemPrompt, "Security rules") || !strings.Contains(sess.SystemPrompt, "untrusted YouTube page") {
		t.Fatalf("system prompt guard missing: %q", sess.SystemPrompt)
	}

	// list
	code, raw = doJSON(t, "GET", ts.URL+"/api/v1/videos/vid123/conversations", "")
	if code != 200 || !strings.Contains(string(raw), `"id":"sess-new"`) {
		t.Fatalf("list %d %s", code, raw)
	}
	// get -> transcript message stripped (empty) so only assistant remains
	code, raw = doJSON(t, "GET", ts.URL+"/api/v1/videos/vid123/conversations/sess-new", "")
	if code != 200 || strings.Contains(string(raw), "resensa_transcript") || !strings.Contains(string(raw), `"content":"answer"`) {
		t.Fatalf("get %d %s", code, raw)
	}
	// follow-up
	code, raw = doJSON(t, "POST", ts.URL+"/api/v1/videos/vid123/conversations/sess-new/messages", `{"text":"Why?"}`)
	if code != 200 || !strings.Contains(string(raw), "event: token") || !strings.Contains(string(raw), `"text":"Hello "`) {
		t.Fatalf("follow-up %d %s", code, raw)
	}
	// get shows user question and both assistant answers
	code, raw = doJSON(t, "GET", ts.URL+"/api/v1/videos/vid123/conversations/sess-new", "")
	if code != 200 || !strings.Contains(string(raw), `"content":"Why?"`) || !strings.Contains(string(raw), `"content":"follow-up"`) {
		t.Fatalf("get after followup %d %s", code, raw)
	}
	// delete
	code, _ = doJSON(t, "DELETE", ts.URL+"/api/v1/videos/vid123/conversations/sess-new", "")
	if code != 204 {
		t.Fatalf("delete %d", code)
	}
	code, _ = doJSON(t, "GET", ts.URL+"/api/v1/videos/vid123/conversations/sess-new", "")
	if code != 404 {
		t.Fatalf("get deleted %d", code)
	}
	// wipe
	fa.sessions["vid123/x"] = &harness.Session{ID: "x"}
	code, raw = doJSON(t, "DELETE", ts.URL+"/api/v1/data/sessions", "")
	if code != 200 || !strings.Contains(string(raw), `"deleted":1`) {
		t.Fatalf("wipe %d %s", code, raw)
	}
}
