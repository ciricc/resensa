package pi

import (
	"bufio"
	"bytes"
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"

	"resensa-server/internal/agent"
	"resensa-server/internal/harness"
)

//go:embed resensa-tools.ts
var toolsExtensionSource string

const toolsExtensionName = "resensa-tools.ts"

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

	home, _ := os.UserHomeDir()
	skills := agent.ResolveSkills(a.dataDir, home, req.Skills)
	hasSkills := len(skills) > 0
	mcpNames := uniqueNames(req.McpServers)
	hasMCP := len(mcpNames) > 0
	containerMode := inContainer()

	args := []string{
		"--print",
		"--mode", "json",
		"--no-extensions",
		"--no-skills",
		"--no-context-files",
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

	// Always trust the Program-managed empty .pi/APPEND_SYSTEM.md so the user's
	// global Pi append-system instructions do not leak into Resensa prompts.
	if err := writeWorkspaceAppendSystem(workDir); err != nil {
		return err
	}
	args = append(args, "--approve")

	var toolList []string
	if hasSkills {
		extPath, err := a.ensureToolsExtension()
		if err != nil {
			return err
		}
		args = append(args, "-e", extPath)
		// Skills themselves are injected into the system prompt by Program;
		// Pi's own skill discovery stays disabled and --skill is not passed.
		toolList = append(toolList, "skill_read")
	}
	if hasMCP {
		if err := writeWorkspaceMCPConfig(workDir, home, mcpNames, containerMode); err != nil {
			return err
		}
		args = append(args, "-e", "builtin:mcp")
		for _, name := range mcpNames {
			toolList = append(toolList, mcpToolPattern(name))
		}
	} else {
		removeWorkspaceMCPConfig(workDir)
		args = append(args, "--no-mcp")
	}
	if len(toolList) > 0 {
		args = append(args, "--tools", strings.Join(toolList, ","))
	} else {
		args = append(args, "--no-tools")
	}

	cmd := exec.CommandContext(ctx, bin, args...)
	cmd.Dir = workDir
	env := os.Environ()
	if hasSkills {
		roots := make([]string, 0, len(skills))
		for _, sk := range skills {
			roots = append(roots, sk.Path)
		}
		env = append(env, "RESENSA_SKILL_ROOTS="+strings.Join(roots, string(os.PathListSeparator)))
	}
	cmd.Env = env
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
				if err := emit(harness.StreamEvent{Type: "text", Text: ev.AssistantMessageEvent.Delta}); err != nil {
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
		case "tool_execution_start":
			if ev.ToolCallID != "" {
				if err := emit(harness.StreamEvent{
					Type: "tool_start",
					Tool: &harness.ToolEvent{
						ID:   ev.ToolCallID,
						Name: ev.ToolName,
						Args: compactArgs(ev.Args),
					},
				}); err != nil {
					kill()
					return err
				}
			}
		case "tool_execution_end":
			if ev.ToolCallID != "" {
				dur := 0
				if ev.DurationMs != nil {
					dur = *ev.DurationMs
				}
				if err := emit(harness.StreamEvent{
					Type: "tool_end",
					Tool: &harness.ToolEvent{
						ID:         ev.ToolCallID,
						Name:       ev.ToolName,
						IsError:    ev.IsError,
						DurationMs: dur,
						Result:     toolResultText(ev.Result),
						Done:       true,
					},
				}); err != nil {
					kill()
					return err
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
		if err := emit(harness.StreamEvent{Type: "text", Text: fallback}); err != nil {
			return err
		}
	}
	return nil
}

type piEvent struct {
	Type                  string            `json:"type"`
	Message               *piMessage        `json:"message"`
	AssistantMessageEvent *piAssistantEvent `json:"assistantMessageEvent"`
	ToolCallID            string            `json:"toolCallId"`
	ToolName              string            `json:"toolName"`
	Args                  json.RawMessage   `json:"args"`
	Result                json.RawMessage   `json:"result"`
	IsError               bool              `json:"isError"`
	DurationMs            *int              `json:"durationMs"`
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
	ToolCallID   string            `json:"toolCallId"`
	ToolName     string            `json:"toolName"`
	IsError      bool              `json:"isError"`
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

// compactArgs returns a compact JSON string for tool arguments, truncated for
// display.
func compactArgs(raw json.RawMessage) string {
	if len(raw) == 0 {
		return ""
	}
	var buf bytes.Buffer
	if err := json.Compact(&buf, raw); err != nil {
		return truncate(strings.TrimSpace(string(raw)), 1000)
	}
	return truncate(buf.String(), 1000)
}

// toolResultText extracts plain text from a Pi tool result payload and
// truncates it for UI display.
func toolResultText(raw json.RawMessage) string {
	if len(raw) == 0 {
		return ""
	}
	var payload struct {
		Content []struct {
			Type string `json:"type"`
			Text string `json:"text"`
		} `json:"content"`
	}
	if err := json.Unmarshal(raw, &payload); err == nil && len(payload.Content) > 0 {
		var parts []string
		for _, c := range payload.Content {
			if c.Type == "text" && c.Text != "" {
				parts = append(parts, c.Text)
			}
		}
		return truncate(strings.TrimSpace(strings.Join(parts, "\n")), 2000)
	}
	var str string
	if err := json.Unmarshal(raw, &str); err == nil {
		return truncate(strings.TrimSpace(str), 2000)
	}
	return truncate(strings.TrimSpace(string(raw)), 2000)
}

// parseAssistantContent extracts text and tool calls from an assistant
// message content array.
func parseAssistantContent(raw json.RawMessage) (string, []harness.ToolCall) {
	if len(raw) == 0 {
		return "", nil
	}
	var s string
	if err := json.Unmarshal(raw, &s); err == nil {
		return s, nil
	}
	var blocks []struct {
		Type      string          `json:"type"`
		Text      string          `json:"text"`
		ID        string          `json:"id"`
		Name      string          `json:"name"`
		Arguments json.RawMessage `json:"arguments"`
	}
	if err := json.Unmarshal(raw, &blocks); err != nil {
		return "", nil
	}
	var texts []string
	var tools []harness.ToolCall
	for _, b := range blocks {
		switch b.Type {
		case "text":
			if b.Text != "" {
				texts = append(texts, b.Text)
			}
		case "toolCall":
			if b.ID != "" || b.Name != "" {
				tools = append(tools, harness.ToolCall{
					ID:   b.ID,
					Name: b.Name,
					Args: compactArgs(b.Arguments),
				})
			}
		}
	}
	return strings.Join(texts, ""), tools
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

	type toolResult struct {
		isError bool
		result  string
	}
	toolResults := map[string]toolResult{}
	var pendingTools []harness.ToolCall
	resolveTools := func(calls []harness.ToolCall) []harness.ToolCall {
		out := make([]harness.ToolCall, len(calls))
		copy(out, calls)
		for i := range out {
			if res, ok := toolResults[out[i].ID]; ok {
				out[i].IsError = res.isError
				out[i].Result = res.result
			}
		}
		return out
	}
	flushPendingTools := func() {
		if len(pendingTools) == 0 {
			return
		}
		sess.Messages = append(sess.Messages, harness.Message{
			Role:    "assistant",
			Content: "",
			Tools:   resolveTools(pendingTools),
		})
		pendingTools = nil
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
		case "user":
			flushPendingTools()
			txt := strings.TrimSpace(messageText(e.Message.Content))
			if txt != "" {
				sess.Messages = append(sess.Messages, harness.Message{Role: "user", Content: txt})
			}
		case "assistant":
			txt, calls := parseAssistantContent(e.Message.Content)
			txt = strings.TrimSpace(txt)
			if txt == "" {
				pendingTools = append(pendingTools, calls...)
				continue
			}
			tools := resolveTools(append(pendingTools, calls...))
			pendingTools = nil
			sess.Messages = append(sess.Messages, harness.Message{Role: "assistant", Content: txt, Tools: tools})
		case "toolResult":
			if e.Message.ToolCallID != "" {
				toolResults[e.Message.ToolCallID] = toolResult{
					isError: e.Message.IsError,
					result:  truncate(strings.TrimSpace(messageText(e.Message.Content)), 2000),
				}
			}
		}
	}
	flushPendingTools()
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

func uniqueNames(values []string) []string {
	seen := map[string]bool{}
	var out []string
	for _, v := range values {
		v = strings.TrimSpace(v)
		if v == "" || seen[v] {
			continue
		}
		// Pi MCP server names only allow letters, digits, "_" and "-".
		if strings.ContainsAny(v, " \t\n/\\") {
			continue
		}
		seen[v] = true
		out = append(out, v)
	}
	return out
}

func (a *Adapter) ensureToolsExtension() (string, error) {
	dir := filepath.Join(a.dataDir, "extensions")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	path := filepath.Join(dir, toolsExtensionName)
	if existing, err := os.ReadFile(path); err == nil && string(existing) == toolsExtensionSource {
		return path, nil
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, []byte(toolsExtensionSource), 0o644); err != nil {
		return "", err
	}
	if err := os.Rename(tmp, path); err != nil {
		return "", err
	}
	return path, nil
}

// inContainer reports whether the server runs inside a container, where
// host-localhost URLs must be mapped to the Docker host gateway.
func inContainer() bool {
	if os.Getenv("RESENSA_IN_CONTAINER") == "1" {
		return true
	}
	_, err := os.Stat("/.dockerenv")
	return err == nil
}

// writeWorkspaceMCPConfig creates a project-level Pi MCP override that enables
// only the selected network servers (direct exposure) and disables the rest.
// Selected entries are copied in full so localhost URLs can be rewritten to
// host.docker.internal when running in a container.
func writeWorkspaceMCPConfig(workDir, homeDir string, selected []string, containerMode bool) error {
	selectedSet := map[string]bool{}
	for _, name := range selected {
		selectedSet[name] = true
	}
	entries := agent.MCPEntries(homeDir)
	servers := map[string]map[string]any{}
	for name, raw := range entries {
		if !selectedSet[name] {
			servers[name] = map[string]any{"enabled": false}
			continue
		}
		var entry map[string]any
		if err := json.Unmarshal(raw, &entry); err != nil {
			continue
		}
		if containerMode {
			rewriteLocalhostURL(entry)
		}
		entry["enabled"] = true
		entry["exposure"] = "direct"
		servers[name] = entry
	}
	for name := range selectedSet {
		if _, ok := servers[name]; !ok {
			servers[name] = map[string]any{"enabled": true, "exposure": "direct"}
		}
	}
	data, err := json.MarshalIndent(map[string]any{"mcpServers": servers}, "", "  ")
	if err != nil {
		return err
	}
	dir := filepath.Join(workDir, ".pi")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(dir, "mcp.json"), data, 0o644)
}

// rewriteLocalhostURL replaces localhost/127.0.0.1/[::1] hosts with
// host.docker.internal, keeping port and path intact.
func rewriteLocalhostURL(entry map[string]any) {
	rawURL, ok := entry["url"].(string)
	if !ok || rawURL == "" {
		return
	}
	u, err := url.Parse(rawURL)
	if err != nil {
		return
	}
	host := strings.ToLower(u.Hostname())
	if host != "localhost" && host != "127.0.0.1" && host != "::1" {
		return
	}
	if port := u.Port(); port != "" {
		u.Host = "host.docker.internal:" + port
	} else {
		u.Host = "host.docker.internal"
	}
	entry["url"] = u.String()
}

func removeWorkspaceMCPConfig(workDir string) {
	_ = os.Remove(filepath.Join(workDir, ".pi", "mcp.json"))
}

// writeWorkspaceAppendSystem writes an empty project APPEND_SYSTEM.md. With
// --approve Pi prefers the project file over the agent-directory one, which
// keeps unrelated user-level instructions out of Resensa prompts.
func writeWorkspaceAppendSystem(workDir string) error {
	dir := filepath.Join(workDir, ".pi")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(dir, "APPEND_SYSTEM.md"), nil, 0o644)
}

// mcpToolPattern returns the Pi tool-name pattern for an MCP server. Pi
// replaces every non-alphanumeric/underscore character in server names with
// an underscore when naming mcp__<server>__<tool> tools.
func mcpToolPattern(server string) string {
	var b strings.Builder
	for _, r := range server {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '_' {
			b.WriteRune(r)
		} else {
			b.WriteByte('_')
		}
	}
	return "mcp__" + b.String() + "__*"
}
