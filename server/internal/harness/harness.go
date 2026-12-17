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

// Message is a user or assistant message read from a session.
type Message struct {
	Role    string
	Content string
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
}

// EmitFunc receives streamed assistant text chunks.
type EmitFunc func(text string) error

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
