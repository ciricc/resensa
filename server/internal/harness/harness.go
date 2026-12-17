package harness

import (
	"context"
	"errors"
	"time"
)

// ErrNotFound is returned when a session does not exist.
var ErrNotFound = errors.New("not found")

// Model is one model reported by the harness.
type Model struct {
	ID       string
	Provider string
}

// SessionInfo is a lightweight session entry shown in history.
type SessionInfo struct {
	ID        string
	Title     string
	CreatedAt time.Time
	Preview   string
}

// ToolCall describes one tool invocation attached to an assistant turn.
type ToolCall struct {
	ID         string
	Name       string
	Args       string // compact JSON arguments (may be truncated)
	IsError    bool
	DurationMs int
	Result     string // truncated plain-text result (optional)
}

// Message is a user or assistant message read from a session.
type Message struct {
	Role    string
	Content string
	Tools   []ToolCall
}

// Session is a stored conversation read from the harness.
type Session struct {
	ID           string
	Title        string
	CreatedAt    time.Time
	SystemPrompt string
	Messages     []Message
}

// TurnRequest describes one harness invocation.
type TurnRequest struct {
	VideoID      string
	SessionID    string
	SessionName  string // only set when creating a new session
	SystemPrompt string
	Prompt       string
	Model        string
	Thinking     string
	Skills       []string // selected skill names (resolved by the adapter)
	McpServers   []string // selected network MCP server names
}

// ToolEvent describes a tool lifecycle event streamed from the harness.
type ToolEvent struct {
	ID         string
	Name       string
	Args       string
	IsError    bool
	DurationMs int
	Result     string
	Done       bool
}

// StreamEvent is one streamed harness event: assistant text or a tool lifecycle
// update.
type StreamEvent struct {
	Type string // "text", "tool_start", "tool_end"
	Text string
	Tool *ToolEvent
}

// EmitFunc receives streamed harness events.
type EmitFunc func(ev StreamEvent) error

// Adapter hides a concrete CLI/SDK harness behind a small interface.
type Adapter interface {
	Name() string
	Version(ctx context.Context) (string, error)
	Models(ctx context.Context) ([]Model, error)
	NewSessionID() string
	Stream(ctx context.Context, req TurnRequest, emit EmitFunc) error
	ListSessions(videoID string) ([]SessionInfo, error)
	ReadSession(videoID, sessionID string) (*Session, error)
	DeleteSession(videoID, sessionID string) error
	WipeSessions() (int, error)
}
