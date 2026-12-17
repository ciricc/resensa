package server

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"

	"resensa-server/internal/agent"
	"resensa-server/internal/api"
	"resensa-server/internal/config"
	"resensa-server/internal/harness"
	"resensa-server/internal/prompt"
)

var videoIDRe = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

// AdapterFactory builds a harness adapter for the current config.
type AdapterFactory func(cfg config.Config) harness.Adapter

// Server implements the generated ogen Handler.
type Server struct {
	store      *config.Store
	newAdapter AdapterFactory
}

// New creates the API handler.
func New(store *config.Store, newAdapter AdapterFactory) *Server {
	return &Server{store: store, newAdapter: newAdapter}
}

func (s *Server) adapter() harness.Adapter {
	return s.newAdapter(s.store.Snapshot())
}

func toAPIPreset(p config.Preset) api.Preset {
	return api.Preset{ID: p.ID, Name: p.Name, Prompt: p.Prompt}
}

func toAPISettings(cfg config.Config) *api.Settings {
	return &api.Settings{
		Port:            cfg.Port,
		Model:           cfg.Model,
		Thinking:        cfg.Thinking,
		UiLanguage:      cfg.UILanguage,
		Skills:          copyNames(cfg.Skills),
		McpServers:      copyNames(cfg.McpServers),
		HarnessPath:     cfg.HarnessPath,
		DataDir:         cfg.DataDir,
		DefaultPresetId: cfg.DefaultPresetID,
	}
}

func findPreset(cfg config.Config, id string) (config.Preset, bool) {
	for _, p := range cfg.Presets {
		if p.ID == id {
			return p, true
		}
	}
	return config.Preset{}, false
}

func defaultPreset(cfg config.Config) config.Preset {
	if p, ok := findPreset(cfg, cfg.DefaultPresetID); ok {
		return p
	}
	if len(cfg.Presets) > 0 {
		return cfg.Presets[0]
	}
	return config.Preset{Prompt: config.DefaultPresetPrompt}
}

func (s *Server) GetHealth(_ context.Context) (*api.Health, error) {
	return &api.Health{Ok: true}, nil
}

func (s *Server) GetStatus(ctx context.Context) (*api.Status, error) {
	cfg := s.store.Snapshot()
	vctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	version, err := s.adapter().Version(vctx)
	available := err == nil
	if !available {
		version = ""
	}
	return &api.Status{
		HarnessAvailable: available,
		HarnessVersion:   version,
		HarnessPath:      cfg.HarnessPath,
		Port:             cfg.Port,
		DataDir:          cfg.DataDir,
		SessionsDir:      filepath.Join(cfg.DataDir, "sessions"),
	}, nil
}

func (s *Server) GetSettings(_ context.Context) (*api.Settings, error) {
	return toAPISettings(s.store.Snapshot()), nil
}

func copyNames(values []string) []string {
	out := make([]string, len(values))
	copy(out, values)
	return out
}

func cleanNames(values []string) []string {
	seen := map[string]bool{}
	var out []string
	for _, v := range values {
		v = strings.TrimSpace(v)
		if v == "" || seen[v] {
			continue
		}
		seen[v] = true
		out = append(out, v)
	}
	return out
}

func homeDir() string {
	home, _ := os.UserHomeDir()
	return home
}

func resolveSkills(cfg config.Config) []agent.Skill {
	return agent.ResolveSkills(cfg.DataDir, homeDir(), cfg.Skills)
}

// formatSkillsSection renders enabled skills into the system prompt. The model
// loads their instructions with the restricted skill_read tool.
func formatSkillsSection(skills []agent.Skill) string {
	if len(skills) == 0 {
		return ""
	}
	var b strings.Builder
	b.WriteString(prompt.SkillsOpen + "\n")
	b.WriteString("Enabled Agent Skills. When a task matches a skill's description, call skill_read with the skill's location to load its instructions before answering. Additional files inside the skill directory can also be read with skill_read.\n")
	for _, sk := range skills {
		loc := filepath.Join(sk.Path, "SKILL.md")
		fmt.Fprintf(&b, "\n- name: %s\n  description: %s\n  location: %s\n", sk.Name, sk.Description, loc)
	}
	b.WriteString("\n" + prompt.SkillsClose)
	return b.String()
}

func (s *Server) GetAgentCapabilities(_ context.Context) (*api.AgentCapabilities, error) {
	cfg := s.store.Snapshot()
	home := homeDir()
	skills := agent.DiscoverSkills(cfg.DataDir, home)
	mcpServers := agent.DiscoverMCP(home)
	out := &api.AgentCapabilities{
		Skills:     make([]api.SkillInfo, 0, len(skills)),
		McpServers: make([]api.McpServerInfo, 0, len(mcpServers)),
	}
	for _, sk := range skills {
		out.Skills = append(out.Skills, api.SkillInfo{
			Name:        sk.Name,
			Description: sk.Description,
			Source:      api.NewOptString(sk.Source),
		})
	}
	for _, srv := range mcpServers {
		out.McpServers = append(out.McpServers, api.McpServerInfo{
			Name:        srv.Name,
			URL:         srv.URL,
			Description: api.NewOptString(srv.Description),
		})
	}
	return out, nil
}

func (s *Server) UpdateSettings(_ context.Context, req *api.SettingsUpdate) (api.UpdateSettingsRes, error) {
	cfg, err := s.store.Update(func(c *config.Config) error {
		if req.Port.IsSet() {
			p := req.Port.Value
			if p < 1 || p > 65535 {
				return fmt.Errorf("port must be between 1 and 65535")
			}
			c.Port = p
		}
		if req.Model.IsSet() {
			c.Model = strings.TrimSpace(req.Model.Value)
		}
		if req.Thinking.IsSet() {
			th := strings.TrimSpace(req.Thinking.Value)
			if th != "" && !config.IsThinkingLevel(th) {
				return fmt.Errorf("thinking must be one of: %s", strings.Join(config.ThinkingLevels, ", "))
			}
			c.Thinking = th
		}
		if req.UiLanguage.IsSet() {
			lang := strings.TrimSpace(req.UiLanguage.Value)
			if lang != "" && !config.IsUILanguage(lang) {
				return fmt.Errorf("uiLanguage must be one of: %s", strings.Join(config.UILanguages, ", "))
			}
			c.UILanguage = lang
		}
		if req.Skills != nil {
			c.Skills = cleanNames(req.Skills)
		}
		if req.McpServers != nil {
			c.McpServers = cleanNames(req.McpServers)
		}
		if req.HarnessPath.IsSet() {
			hp := strings.TrimSpace(req.HarnessPath.Value)
			if hp == "" {
				hp = "pi"
			}
			c.HarnessPath = hp
		}
		if req.DefaultPresetId.IsSet() {
			id := strings.TrimSpace(req.DefaultPresetId.Value)
			if _, ok := findPreset(*c, id); !ok {
				return fmt.Errorf("default preset %q not found", id)
			}
			c.DefaultPresetID = id
		}
		return nil
	})
	if err != nil {
		return &api.Error{Code: "bad_request", Message: err.Error()}, nil
	}
	return toAPISettings(cfg), nil
}

func (s *Server) ListPresets(_ context.Context) (*api.PresetsResponse, error) {
	cfg := s.store.Snapshot()
	out := make([]api.Preset, 0, len(cfg.Presets))
	for _, p := range cfg.Presets {
		out = append(out, toAPIPreset(p))
	}
	return &api.PresetsResponse{Presets: out, DefaultPresetId: cfg.DefaultPresetID}, nil
}

func presetFromInput(req *api.PresetInput) (config.Preset, error) {
	name := strings.TrimSpace(req.Name)
	promptText := strings.TrimSpace(req.Prompt)
	if name == "" {
		return config.Preset{}, fmt.Errorf("name is required")
	}
	if promptText == "" {
		return config.Preset{}, fmt.Errorf("prompt is required")
	}
	return config.Preset{Name: name, Prompt: promptText}, nil
}

func (s *Server) CreatePreset(_ context.Context, req *api.PresetInput) (api.CreatePresetRes, error) {
	p, err := presetFromInput(req)
	if err != nil {
		return &api.Error{Code: "bad_request", Message: err.Error()}, nil
	}
	p.ID = uuid.NewString()
	_, err = s.store.Update(func(c *config.Config) error {
		if len(c.Presets) >= config.MaxPresets {
			return fmt.Errorf("at most %d presets are allowed", config.MaxPresets)
		}
		c.Presets = append(c.Presets, p)
		return nil
	})
	if err != nil {
		return &api.Error{Code: "bad_request", Message: err.Error()}, nil
	}
	return &api.Preset{ID: p.ID, Name: p.Name, Prompt: p.Prompt}, nil
}

func (s *Server) UpdatePreset(_ context.Context, req *api.PresetInput, params api.UpdatePresetParams) (api.UpdatePresetRes, error) {
	p, err := presetFromInput(req)
	if err != nil {
		return &api.UpdatePresetBadRequest{Code: "bad_request", Message: err.Error()}, nil
	}
	var updated config.Preset
	found := false
	_, err = s.store.Update(func(c *config.Config) error {
		for i := range c.Presets {
			if c.Presets[i].ID == params.ID {
				c.Presets[i].Name = p.Name
				c.Presets[i].Prompt = p.Prompt
				updated = c.Presets[i]
				found = true
				return nil
			}
		}
		return nil
	})
	if err != nil {
		return &api.UpdatePresetBadRequest{Code: "bad_request", Message: err.Error()}, nil
	}
	if !found {
		return &api.UpdatePresetNotFound{Code: "not_found", Message: "preset not found"}, nil
	}
	return &api.Preset{ID: updated.ID, Name: updated.Name, Prompt: updated.Prompt}, nil
}

func (s *Server) DeletePreset(_ context.Context, params api.DeletePresetParams) (api.DeletePresetRes, error) {
	found := false
	last := false
	_, err := s.store.Update(func(c *config.Config) error {
		for i := range c.Presets {
			if c.Presets[i].ID == params.ID {
				found = true
				if len(c.Presets) <= 1 {
					last = true
					return nil
				}
				c.Presets = append(c.Presets[:i], c.Presets[i+1:]...)
				if c.DefaultPresetID == params.ID {
					c.DefaultPresetID = c.Presets[0].ID
				}
				return nil
			}
		}
		return nil
	})
	if err != nil {
		return &api.DeletePresetBadRequest{Code: "bad_request", Message: err.Error()}, nil
	}
	if !found {
		return &api.DeletePresetNotFound{Code: "not_found", Message: "preset not found"}, nil
	}
	if last {
		return &api.DeletePresetBadRequest{Code: "bad_request", Message: "cannot delete the last preset"}, nil
	}
	return &api.DeletePresetNoContent{}, nil
}

func (s *Server) ListModels(ctx context.Context) (*api.ModelsResponse, error) {
	mctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	models, err := s.adapter().Models(mctx)
	if err != nil {
		return nil, err
	}
	out := make([]api.Model, 0, len(models))
	for _, m := range models {
		out = append(out, api.Model{ID: m.ID, Provider: m.Provider})
	}
	return &api.ModelsResponse{Models: out}, nil
}

func (s *Server) WipeSessions(_ context.Context) (*api.WipeResult, error) {
	n, err := s.adapter().WipeSessions()
	if err != nil {
		return nil, err
	}
	return &api.WipeResult{Deleted: n}, nil
}

func (s *Server) ListConversations(_ context.Context, params api.ListConversationsParams) (*api.ConversationsResponse, error) {
	if !videoIDRe.MatchString(params.VideoId) {
		return &api.ConversationsResponse{Conversations: []api.ConversationInfo{}}, nil
	}
	sessions, err := s.adapter().ListSessions(params.VideoId)
	if err != nil {
		return nil, err
	}
	out := make([]api.ConversationInfo, 0, len(sessions))
	for _, info := range sessions {
		ci := api.ConversationInfo{ID: info.ID, Title: info.Title, CreatedAt: info.CreatedAt}
		if info.Preview != "" {
			ci.Preview.SetTo(info.Preview)
		}
		out = append(out, ci)
	}
	return &api.ConversationsResponse{Conversations: out}, nil
}

func conversationEvent(id string) api.SSEEvent {
	return api.NewSSEConversationEventSSEEvent(api.SSEConversationEvent{
		Event: api.SSEConversationEventEventConversation,
		Data:  api.SSEConversationData{ID: id},
	})
}

func tokenEvent(text string) api.SSEEvent {
	return api.NewSSETokenEventSSEEvent(api.SSETokenEvent{
		Event: api.SSETokenEventEventToken,
		Data:  api.SSETokenData{Text: text},
	})
}

func doneEvent(id string) api.SSEEvent {
	return api.NewSSEDoneEventSSEEvent(api.SSEDoneEvent{
		Event: api.SSEDoneEventEventDone,
		Data:  api.SSEDoneData{ID: id},
	})
}

func errorEvent(code, message string) api.SSEEvent {
	return api.NewSSEErrorEventSSEEvent(api.SSEErrorEvent{
		Event: api.SSEErrorEventEventError,
		Data:  api.SSEErrorData{Code: code, Message: message},
	})
}

func toolEvent(phase api.SSEToolDataPhase, t *harness.ToolEvent) api.SSEEvent {
	data := api.SSEToolData{
		ID:    t.ID,
		Name:  t.Name,
		Phase: phase,
	}
	if t.Args != "" {
		data.Args.SetTo(t.Args)
	}
	if phase == api.SSEToolDataPhaseEnd {
		data.IsError.SetTo(t.IsError)
		if t.DurationMs > 0 {
			data.DurationMs.SetTo(t.DurationMs)
		}
		if t.Result != "" {
			data.Result.SetTo(t.Result)
		}
	}
	return api.NewSSEToolEventSSEEvent(api.SSEToolEvent{
		Event: api.SSEToolEventEventTool,
		Data:  data,
	})
}

type sseSender interface {
	Send(ctx context.Context, ev api.SSEEvent) error
}

func sendHarnessEvent(ctx context.Context, sender sseSender, ev harness.StreamEvent) error {
	switch ev.Type {
	case "text":
		if ev.Text == "" {
			return nil
		}
		return sender.Send(ctx, tokenEvent(ev.Text))
	case "tool_start":
		if ev.Tool != nil {
			return sender.Send(ctx, toolEvent(api.SSEToolDataPhaseStart, ev.Tool))
		}
	case "tool_end":
		if ev.Tool != nil {
			return sender.Send(ctx, toolEvent(api.SSEToolDataPhaseEnd, ev.Tool))
		}
	}
	return nil
}

func (s *Server) CreateConversation(_ context.Context, req *api.CreateConversationRequest, params api.CreateConversationParams) (api.CreateConversationRes, error) {
	videoID := params.VideoId
	if !videoIDRe.MatchString(videoID) {
		return &api.CreateConversationBadRequest{Code: "bad_request", Message: "invalid video id"}, nil
	}
	title := strings.TrimSpace(req.Title)
	if title == "" {
		title = "Video"
	}
	if len(req.Transcript) == 0 {
		return &api.CreateConversationBadRequest{Code: "bad_request", Message: "transcript is required"}, nil
	}
	cfg := s.store.Snapshot()
	presetID := req.PresetId.Or(cfg.DefaultPresetID)
	preset, ok := findPreset(cfg, presetID)
	if !ok {
		return &api.CreateConversationNotFound{Code: "preset_not_found", Message: "preset not found"}, nil
	}
	segments := make([]prompt.Segment, 0, len(req.Transcript))
	for _, seg := range req.Transcript {
		segments = append(segments, prompt.Segment{StartMs: seg.StartMs, Text: seg.Text})
	}
	skills := resolveSkills(cfg)
	toolsEnabled := len(skills) > 0 || len(cfg.McpServers) > 0
	systemPrompt := prompt.BuildSystemPrompt(preset.Prompt, toolsEnabled, formatSkillsSection(skills))
	firstPrompt := prompt.BuildCreatePrompt(title, segments, req.Question.Or(""))
	sessionID := s.adapter().NewSessionID()
	model := strings.TrimSpace(cfg.Model)
	thinking := strings.TrimSpace(cfg.Thinking)
	adapter := s.adapter()

	return &api.CreateConversationOK{
		Events: func(ctx context.Context, sender api.CreateConversationOKSender) error {
			if err := sender.Send(ctx, conversationEvent(sessionID)); err != nil {
				return err
			}
			err := adapter.Stream(ctx, harness.TurnRequest{
				VideoID:      videoID,
				SessionID:    sessionID,
				SessionName:  title,
				SystemPrompt: systemPrompt,
				Prompt:       firstPrompt,
				Model:        model,
				Thinking:     thinking,
				Skills:       append([]string(nil), cfg.Skills...),
				McpServers:   append([]string(nil), cfg.McpServers...),
			}, func(ev harness.StreamEvent) error {
				return sendHarnessEvent(ctx, sender, ev)
			})
			if err != nil {
				if ctx.Err() != nil {
					return nil
				}
				if sendErr := sender.Send(ctx, errorEvent("harness_error", err.Error())); sendErr != nil {
					return nil
				}
				return nil
			}
			return sender.Send(ctx, doneEvent(sessionID))
		},
	}, nil
}

func (s *Server) PostMessage(_ context.Context, req *api.PostMessageRequest, params api.PostMessageParams) (api.PostMessageRes, error) {
	videoID := params.VideoId
	if !videoIDRe.MatchString(videoID) {
		return &api.PostMessageBadRequest{Code: "bad_request", Message: "invalid video id"}, nil
	}
	text := strings.TrimSpace(req.Text)
	if text == "" {
		return &api.PostMessageBadRequest{Code: "bad_request", Message: "text is required"}, nil
	}
	adapter := s.adapter()
	session, err := adapter.ReadSession(videoID, params.ID)
	if err != nil {
		if errors.Is(err, harness.ErrNotFound) {
			return &api.PostMessageNotFound{Code: "not_found", Message: "conversation not found"}, nil
		}
		return nil, err
	}
	cfg := s.store.Snapshot()
	skills := resolveSkills(cfg)
	toolsEnabled := len(skills) > 0 || len(cfg.McpServers) > 0
	basePrompt := prompt.StripGuard(session.SystemPrompt)
	if strings.TrimSpace(session.SystemPrompt) == "" {
		basePrompt = defaultPreset(cfg).Prompt
	}
	systemPrompt := prompt.BuildSystemPrompt(basePrompt, toolsEnabled, formatSkillsSection(skills))
	sessionID := params.ID
	model := strings.TrimSpace(cfg.Model)
	thinking := strings.TrimSpace(cfg.Thinking)

	return &api.PostMessageOK{
		Events: func(ctx context.Context, sender api.PostMessageOKSender) error {
			err := adapter.Stream(ctx, harness.TurnRequest{
				VideoID:      videoID,
				SessionID:    sessionID,
				SystemPrompt: systemPrompt,
				Prompt:       text,
				Model:        model,
				Thinking:     thinking,
				Skills:       append([]string(nil), cfg.Skills...),
				McpServers:   append([]string(nil), cfg.McpServers...),
			}, func(ev harness.StreamEvent) error {
				return sendHarnessEvent(ctx, sender, ev)
			})
			if err != nil {
				if ctx.Err() != nil {
					return nil
				}
				_ = sender.Send(ctx, errorEvent("harness_error", err.Error()))
				return nil
			}
			return sender.Send(ctx, doneEvent(sessionID))
		},
	}, nil
}

func (s *Server) GetConversation(_ context.Context, params api.GetConversationParams) (api.GetConversationRes, error) {
	if !videoIDRe.MatchString(params.VideoId) {
		return &api.Error{Code: "not_found", Message: "conversation not found"}, nil
	}
	sess, err := s.adapter().ReadSession(params.VideoId, params.ID)
	if err != nil {
		if errors.Is(err, harness.ErrNotFound) {
			return &api.Error{Code: "not_found", Message: "conversation not found"}, nil
		}
		return nil, err
	}
	msgs := make([]api.Message, 0, len(sess.Messages))
	for i, m := range sess.Messages {
		content := m.Content
		if i == 0 && m.Role == "user" {
			content = prompt.StripTranscript(content)
			if content == "" {
				continue
			}
		}
		role := api.MessageRoleUser
		if m.Role == "assistant" {
			role = api.MessageRoleAssistant
		}
		msg := api.Message{Role: role, Content: content}
		if len(m.Tools) > 0 {
			msg.Tools = make([]api.ToolCall, 0, len(m.Tools))
			for _, tc := range m.Tools {
				item := api.ToolCall{ID: tc.ID, Name: tc.Name}
				if tc.Args != "" {
					item.Args.SetTo(tc.Args)
				}
				item.IsError.SetTo(tc.IsError)
				if tc.DurationMs > 0 {
					item.DurationMs.SetTo(tc.DurationMs)
				}
				if tc.Result != "" {
					item.Result.SetTo(tc.Result)
				}
				msg.Tools = append(msg.Tools, item)
			}
		}
		msgs = append(msgs, msg)
	}
	title := sess.Title
	if title == "" {
		title = "Video summary"
	}
	return &api.Conversation{
		ID:        sess.ID,
		Title:     title,
		CreatedAt: sess.CreatedAt,
		Messages:  msgs,
	}, nil
}

func (s *Server) DeleteConversation(_ context.Context, params api.DeleteConversationParams) (api.DeleteConversationRes, error) {
	if !videoIDRe.MatchString(params.VideoId) {
		return &api.Error{Code: "not_found", Message: "conversation not found"}, nil
	}
	err := s.adapter().DeleteSession(params.VideoId, params.ID)
	if err != nil {
		if errors.Is(err, harness.ErrNotFound) {
			return &api.Error{Code: "not_found", Message: "conversation not found"}, nil
		}
		return nil, err
	}
	return &api.DeleteConversationNoContent{}, nil
}

// RootHandler adds permissive CORS (localhost only), routes /api/* to the ogen
// handler and serves the embedded Settings UI everywhere else.
func RootHandler(apiHandler http.Handler, static http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/api/") {
			apiHandler.ServeHTTP(w, r)
			return
		}
		static.ServeHTTP(w, r)
	})
}
