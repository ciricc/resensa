package pi

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"

	"resensa-server/internal/harness"
)

// Adapter invokes the Pi coding agent CLI as a headless harness.
type Adapter struct {
	bin     string
	dataDir string
}

// New creates a Pi harness adapter.
func New(dataDir, bin string) *Adapter {
	bin = strings.TrimSpace(bin)
	if bin == "" {
		bin = "pi"
	}
	return &Adapter{bin: bin, dataDir: dataDir}
}

func (a *Adapter) Name() string { return "pi" }

func (a *Adapter) resolveBin() (string, error) {
	if strings.Contains(a.bin, "/") || strings.ContainsRune(a.bin, os.PathSeparator) {
		if _, err := os.Stat(a.bin); err != nil {
			return "", fmt.Errorf("harness binary %q: %w", a.bin, err)
		}
		return a.bin, nil
	}
	p, err := exec.LookPath(a.bin)
	if err != nil {
		return "", fmt.Errorf("harness %q not found in PATH", a.bin)
	}
	return p, nil
}

func cmdError(err error, stderr string) error {
	if err == nil {
		return nil
	}
	var exitErr *exec.ExitError
	if errors.As(err, &exitErr) && strings.TrimSpace(stderr) == "" {
		stderr = string(exitErr.Stderr)
	}
	msg := strings.TrimSpace(stderr)
	if len(msg) > 600 {
		msg = msg[len(msg)-600:]
	}
	if msg != "" {
		return fmt.Errorf("harness: %s", msg)
	}
	return fmt.Errorf("harness: %w", err)
}

func (a *Adapter) Version(ctx context.Context) (string, error) {
	bin, err := a.resolveBin()
	if err != nil {
		return "", err
	}
	out, err := exec.CommandContext(ctx, bin, "--version").Output()
	if err != nil {
		return "", fmt.Errorf("harness version: %w", err)
	}
	line := strings.TrimSpace(string(out))
	if i := strings.IndexByte(line, '\n'); i >= 0 {
		line = line[:i]
	}
	return line, nil
}

func (a *Adapter) Models(ctx context.Context) ([]harness.Model, error) {
	bin, err := a.resolveBin()
	if err != nil {
		return nil, err
	}
	out, err := exec.CommandContext(ctx, bin, "--list-models").Output()
	if err != nil {
		return nil, fmt.Errorf("list models: %w", err)
	}
	var models []harness.Model
	for _, line := range strings.Split(string(out), "\n") {
		fields := strings.Fields(line)
		if len(fields) < 2 {
			continue
		}
		if fields[0] == "provider" && fields[1] == "model" {
			continue
		}
		if strings.HasPrefix(line, "Warning") || strings.HasPrefix(line, "No models") {
			continue
		}
		models = append(models, harness.Model{
			Provider: fields[0],
			ID:       fields[0] + "/" + fields[1],
		})
	}
	return models, nil
}

func (a *Adapter) NewSessionID() string { return uuid.NewString() }

func safeSegment(s string) bool {
	if s == "" || s == "." || s == ".." {
		return false
	}
	return !strings.ContainsAny(s, "/\\\x00")
}

func (a *Adapter) sessionsDir(videoID string) string {
	return filepath.Join(a.dataDir, "sessions", videoID)
}

func (a *Adapter) workspaceDir(videoID string) string {
	return filepath.Join(a.dataDir, "workspaces", videoID)
}

func (a *Adapter) Stream(ctx context.Context, req harness.TurnRequest, emit harness.EmitFunc) error {
	if !safeSegment(req.VideoID) {
		return fmt.Errorf("invalid video id")
	}
	if !safeSegment(req.SessionID) {
		return fmt.Errorf("invalid session id")
	}
	bin, err := a.resolveBin()
	if err != nil {
		return err
	}
	sessionsDir := a.sessionsDir(req.VideoID)
	workDir := a.workspaceDir(req.VideoID)
	if err := os.MkdirAll(sessionsDir, 0o755); err != nil {
		return err
	}
	if err := os.MkdirAll(workDir, 0o755); err != nil {
		return err
	}

	tmpDir := filepath.Join(a.dataDir, "tmp")
	if err := os.MkdirAll(tmpDir, 0o700); err != nil {
		return err
	}
	promptFile := filepath.Join(tmpDir, uuid.NewString()+".md")
	if err := os.WriteFile(promptFile, []byte(req.SystemPrompt), 0o600); err != nil {
		return err
	}
	defer os.Remove(promptFile)

	args := []string{
		"--print",
		"--mode", "json",
		"--no-tools",
		"--no-extensions",
		"--no-skills",
		"--no-context-files",
		"--no-mcp",
		"--session-dir", sessionsDir,
		"--session-id", req.SessionID,
		"--system-prompt", promptFile,
	}
	if strings.TrimSpace(req.SessionName) != "" {
		args = append(args, "--name", req.SessionName)
	}
	if strings.TrimSpace(req.Model) != "" {
		args = append(args, "--model", req.Model)
	}
	if strings.TrimSpace(req.Thinking) != "" {
		args = append(args, "--thinking", req.Thinking)
	}

	cmd := exec.CommandContext(ctx, bin, args...)
	cmd.Dir = workDir
	cmd.Stdin = strings.NewReader(req.Prompt)
	var stderr strings.Builder
	cmd.Stderr = &stderr
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("start harness: %w", err)
	}

	scanner := bufio.NewScanner(stdout)
	scanner.Buffer(make([]byte, 64*1024), 64*1024*1024)
	streamed := false
	fallback := ""
	harnessErr := ""

	kill := func() {
		if cmd.Process != nil {
			_ = cmd.Process.Kill()
		}
		_ = cmd.Wait()
	}

	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		var ev piEvent
		if err := json.Unmarshal([]byte(line), &ev); err != nil {
			continue
		}
		switch ev.Type {
		case "message_update":
			if ev.AssistantMessageEvent != nil && ev.AssistantMessageEvent.Type == "text_delta" && ev.AssistantMessageEvent.Delta != "" {
				streamed = true
				if err := emit(ev.AssistantMessageEvent.Delta); err != nil {
					kill()
					return err
				}
			}
		case "message_end":
			if ev.Message != nil && ev.Message.Role == "assistant" {
				if ev.Message.ErrorMessage != "" {
					harnessErr = ev.Message.ErrorMessage
				}
				txt := messageText(ev.Message.Content)
				if !streamed && txt != "" {
					fallback = txt
				}
			}
		}
	}
	scanErr := scanner.Err()
	waitErr := cmd.Wait()
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if scanErr != nil {
		return fmt.Errorf("read harness output: %w", scanErr)
	}
	if waitErr != nil {
		if harnessErr != "" {
			return errors.New(harnessErr)
		}
		return cmdError(waitErr, stderr.String())
	}
	if !streamed && fallback != "" {
		if err := emit(fallback); err != nil {
			return err
		}
	}
	return nil
}

type piEvent struct {
	Type                  string            `json:"type"`
	Message               *piMessage        `json:"message"`
	AssistantMessageEvent *piAssistantEvent `json:"assistantMessageEvent"`
}

type piAssistantEvent struct {
	Type  string `json:"type"`
	Delta string `json:"delta"`
}

type piMessage struct {
	Role         string            `json:"role"`
	Content      json.RawMessage   `json:"content"`
	StopReason   string            `json:"stopReason"`
	ErrorMessage string            `json:"errorMessage"`
	Sections     map[string]string `json:"sections"`
}

type rawEntry struct {
	Type      string     `json:"type"`
	ID        string     `json:"id"`
	ParentID  *string    `json:"parentId"`
	Timestamp string     `json:"timestamp"`
	Name      string     `json:"name"`
	Message   *piMessage `json:"message"`
}

func messageText(raw json.RawMessage) string {
	if len(raw) == 0 {
		return ""
	}
	var s string
	if err := json.Unmarshal(raw, &s); err == nil {
		return s
	}
	var blocks []struct {
		Type string `json:"type"`
		Text string `json:"text"`
	}
	if err := json.Unmarshal(raw, &blocks); err == nil {
		var parts []string
		for _, b := range blocks {
			if b.Type == "text" && b.Text != "" {
				parts = append(parts, b.Text)
			}
		}
		return strings.Join(parts, "")
	}
	return ""
}

func parseSessionFile(path string) (*harness.Session, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()

	scanner := bufio.NewScanner(f)
	scanner.Buffer(make([]byte, 64*1024), 64*1024*1024)
	sess := &harness.Session{}
	var entries []rawEntry
	first := true
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		var e rawEntry
		if err := json.Unmarshal([]byte(line), &e); err != nil {
			continue
		}
		if first {
			first = false
			if e.Type == "session" {
				sess.ID = e.ID
				if t, err := time.Parse(time.RFC3339Nano, e.Timestamp); err == nil {
					sess.CreatedAt = t
				}
				continue
			}
		}
		entries = append(entries, e)
	}
	if err := scanner.Err(); err != nil {
		return nil, err
	}
	if sess.ID == "" {
		return nil, fmt.Errorf("not a pi session: %s", filepath.Base(path))
	}

	title := ""
	for _, e := range entries {
		if e.Type == "session_info" && strings.TrimSpace(e.Name) != "" {
			title = strings.TrimSpace(e.Name)
		}
	}
	sess.Title = title

	byID := make(map[string]rawEntry, len(entries))
	for _, e := range entries {
		if e.ID != "" {
			byID[e.ID] = e
		}
	}
	chain := entries
	if len(entries) > 0 && entries[len(entries)-1].ID != "" {
		var rev []rawEntry
		cur := entries[len(entries)-1].ID
		seen := map[string]bool{}
		for cur != "" && !seen[cur] {
			seen[cur] = true
			e, ok := byID[cur]
			if !ok {
				break
			}
			rev = append(rev, e)
			if e.ParentID == nil {
				break
			}
			cur = *e.ParentID
		}
		if len(rev) > 0 {
			chain = make([]rawEntry, 0, len(rev))
			for i := len(rev) - 1; i >= 0; i-- {
				chain = append(chain, rev[i])
			}
		}
	}

	for _, e := range chain {
		if e.Type != "message" || e.Message == nil {
			continue
		}
		switch e.Message.Role {
		case "system":
			if sess.SystemPrompt == "" {
				if p := strings.TrimSpace(e.Message.Sections["preamble"]); p != "" {
					sess.SystemPrompt = p
				} else {
					sess.SystemPrompt = strings.TrimSpace(messageText(e.Message.Content))
				}
			}
		case "user", "assistant":
			txt := strings.TrimSpace(messageText(e.Message.Content))
			if txt != "" {
				sess.Messages = append(sess.Messages, harness.Message{Role: e.Message.Role, Content: txt})
			}
		}
	}
	return sess, nil
}

func (a *Adapter) findSessionFile(videoID, sessionID string) (string, error) {
	if !safeSegment(videoID) || !safeSegment(sessionID) {
		return "", harness.ErrNotFound
	}
	dir := a.sessionsDir(videoID)
	entries, err := os.ReadDir(dir)
	if err != nil {
		if os.IsNotExist(err) {
			return "", harness.ErrNotFound
		}
		return "", err
	}
	var candidates []string
	for _, ent := range entries {
		if ent.IsDir() || !strings.HasSuffix(ent.Name(), ".jsonl") {
			continue
		}
		p := filepath.Join(dir, ent.Name())
		if strings.HasSuffix(strings.TrimSuffix(ent.Name(), ".jsonl"), "_"+sessionID) || strings.Contains(ent.Name(), sessionID) {
			if sess, err := parseSessionFile(p); err == nil && sess.ID == sessionID {
				return p, nil
			}
		}
		candidates = append(candidates, p)
	}
	for _, p := range candidates {
		if sess, err := parseSessionFile(p); err == nil && sess.ID == sessionID {
			return p, nil
		}
	}
	return "", harness.ErrNotFound
}

func (a *Adapter) ListSessions(videoID string) ([]harness.SessionInfo, error) {
	if !safeSegment(videoID) {
		return nil, fmt.Errorf("invalid video id")
	}
	dir := a.sessionsDir(videoID)
	entries, err := os.ReadDir(dir)
	if err != nil {
		if os.IsNotExist(err) {
			return []harness.SessionInfo{}, nil
		}
		return nil, err
	}
	var out []harness.SessionInfo
	for _, ent := range entries {
		if ent.IsDir() || !strings.HasSuffix(ent.Name(), ".jsonl") {
			continue
		}
		sess, err := parseSessionFile(filepath.Join(dir, ent.Name()))
		if err != nil {
			continue
		}
		info := harness.SessionInfo{
			ID:        sess.ID,
			Title:     sess.Title,
			CreatedAt: sess.CreatedAt,
		}
		if info.Title == "" {
			info.Title = "Video summary"
		}
		for _, m := range sess.Messages {
			if m.Role == "assistant" {
				info.Preview = truncate(collapse(m.Content), 180)
				break
			}
		}
		out = append(out, info)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt.After(out[j].CreatedAt) })
	if out == nil {
		out = []harness.SessionInfo{}
	}
	return out, nil
}

func (a *Adapter) ReadSession(videoID, sessionID string) (*harness.Session, error) {
	p, err := a.findSessionFile(videoID, sessionID)
	if err != nil {
		return nil, err
	}
	return parseSessionFile(p)
}

func (a *Adapter) DeleteSession(videoID, sessionID string) error {
	p, err := a.findSessionFile(videoID, sessionID)
	if err != nil {
		return err
	}
	if err := os.Remove(p); err != nil {
		if os.IsNotExist(err) {
			return harness.ErrNotFound
		}
		return err
	}
	return nil
}

func (a *Adapter) WipeSessions() (int, error) {
	sessionsRoot := filepath.Join(a.dataDir, "sessions")
	workspacesRoot := filepath.Join(a.dataDir, "workspaces")
	count := 0
	_ = filepath.WalkDir(sessionsRoot, func(path string, d os.DirEntry, err error) error {
		if err == nil && !d.IsDir() && strings.HasSuffix(path, ".jsonl") {
			count++
		}
		return nil
	})
	if err := os.RemoveAll(sessionsRoot); err != nil {
		return count, err
	}
	if err := os.RemoveAll(workspacesRoot); err != nil {
		return count, err
	}
	return count, nil
}

func collapse(s string) string {
	return strings.Join(strings.Fields(s), " ")
}

func truncate(s string, max int) string {
	r := []rune(s)
	if len(r) <= max {
		return s
	}
	return string(r[:max]) + "…"
}
