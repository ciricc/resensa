package config

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

// DefaultPort is the default localhost port Program listens on.
const DefaultPort = 4315

// MaxPresets caps the number of presets: the widget lists all of them in the
// Summary menu, so the list must stay small and scannable.
const MaxPresets = 10

// DefaultPresetPrompt is the built-in summarizer system prompt.
const DefaultPresetPrompt = `You summarize YouTube video transcripts for a reader who has NOT watched the video.

Write your answer in English.

What to keep:
- The speaker's main thesis and concrete conclusions.
- Specific numbers, names, scenarios, examples and conditions that motivate a claim.
- Concrete recommendations: what to do and what to avoid.
- Drop filler, sponsor reads, calls to action and repetitions.

Formatting:
- Use clean markdown: a short overview paragraph, then scannable sections, numbered lists or bold key terms.
- Use a markdown table when comparing several things; use a fenced mermaid diagram (three backticks + mermaid) when a flow, timeline or structure benefits from a diagram.
- The transcript lines carry timestamps like [mm:ss]. When you reference a specific moment, quote or claim, insert a timecode marker of the form {{ts:MM:SS}} (or {{ts:H:MM:SS}} for videos over an hour) right after the claim. Use only timestamps that exist in the transcript.
- Answer follow-up questions about the video using the transcript in the conversation context.`

// Preset is a named summarizer prompt template.
type Preset struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Prompt string `json:"prompt"`
}

// ThinkingLevels are the reasoning levels understood by the Pi harness.
var ThinkingLevels = []string{"off", "minimal", "low", "medium", "high", "xhigh", "max"}

// IsThinkingLevel reports whether s is a valid Pi thinking level.
func IsThinkingLevel(s string) bool {
	for _, lvl := range ThinkingLevels {
		if lvl == s {
			return true
		}
	}
	return false
}

// UILanguages are the locales shipped with the Settings UI.
var UILanguages = []string{"en", "ru"}

// IsUILanguage reports whether s is a supported Settings UI locale.
func IsUILanguage(s string) bool {
	for _, lng := range UILanguages {
		if lng == s {
			return true
		}
	}
	return false
}

// Config is everything Program persists in config.json.
type Config struct {
	Port            int      `json:"port"`
	Model           string   `json:"model,omitempty"`
	Thinking        string   `json:"thinking,omitempty"`
	UILanguage      string   `json:"uiLanguage,omitempty"`
	Skills          []string `json:"skills,omitempty"`
	McpServers      []string `json:"mcpServers,omitempty"`
	HarnessPath     string   `json:"harnessPath,omitempty"`
	DefaultPresetID string   `json:"defaultPresetId"`
	Presets         []Preset `json:"presets"`
	DataDir         string   `json:"-"`
}

// DefaultConfig returns the config a fresh installation starts with.
func DefaultConfig(dataDir string) Config {
	return Config{
		Port:            DefaultPort,
		HarnessPath:     "pi",
		DefaultPresetID: "default",
		Presets: []Preset{
			{
				ID:     "default",
				Name:   "Summary",
				Prompt: DefaultPresetPrompt,
			},
		},
		DataDir: dataDir,
	}
}

// Store is a mutex-protected JSON config file.
type Store struct {
	mu   sync.RWMutex
	path string
	cfg  Config
}

// Load reads config.json (or creates it with defaults when missing).
func Load() (*Store, error) {
	dataDir := os.Getenv("RESENSA_DATA_DIR")
	if dataDir == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return nil, fmt.Errorf("home dir: %w", err)
		}
		dataDir = filepath.Join(home, ".resensa")
	}
	cfgPath := os.Getenv("RESENSA_CONFIG")
	if cfgPath == "" {
		cfgPath = filepath.Join(dataDir, "config.json")
	}

	cfg := DefaultConfig(dataDir)
	rewrite := false
	raw, err := os.ReadFile(cfgPath)
	switch {
	case err == nil:
		if err := json.Unmarshal(raw, &cfg); err != nil {
			return nil, fmt.Errorf("parse %s: %w", cfgPath, err)
		}
		// Keep DataDir from environment/arguments; it is not persisted.
		cfg.DataDir = dataDir
		if cfg.Port == 0 {
			cfg.Port = DefaultPort
		}
		if cfg.HarnessPath == "" {
			cfg.HarnessPath = "pi"
		}
		if len(cfg.Presets) == 0 {
			cfg.Presets = DefaultConfig(dataDir).Presets
		}
		if cfg.DefaultPresetID == "" {
			cfg.DefaultPresetID = cfg.Presets[0].ID
		}

		// Legacy configs stored a separate preset language and a {{language}}
		// placeholder in the prompt. Inline it and rewrite the file without it.
		var legacy struct {
			Presets []struct {
				ID       string `json:"id"`
				Language string `json:"language"`
			} `json:"presets"`
		}
		_ = json.Unmarshal(raw, &legacy)
		legacyLang := make(map[string]string, len(legacy.Presets))
		for _, lp := range legacy.Presets {
			if lang := strings.TrimSpace(lp.Language); lang != "" {
				legacyLang[lp.ID] = lang
			}
		}
		for i := range cfg.Presets {
			pr := &cfg.Presets[i]
			lang := legacyLang[pr.ID]
			if lang != "" {
				rewrite = true
			}
			if strings.Contains(pr.Prompt, "{{language}}") {
				if lang == "" {
					lang = "English"
				}
				pr.Prompt = strings.ReplaceAll(pr.Prompt, "{{language}}", lang)
				rewrite = true
			}
		}
	case os.IsNotExist(err):
		// will be saved below
	default:
		return nil, fmt.Errorf("read %s: %w", cfgPath, err)
	}

	if port := os.Getenv("RESENSA_PORT"); port != "" {
		var p int
		if _, err := fmt.Sscanf(port, "%d", &p); err == nil && p > 0 {
			cfg.Port = p
		}
	}

	s := &Store{path: cfgPath, cfg: cfg}
	if _, err := os.Stat(cfgPath); os.IsNotExist(err) || rewrite {
		if err := s.saveLocked(); err != nil {
			return nil, err
		}
	}
	return s, nil
}

// Path returns the config file path.
func (s *Store) Path() string { return s.path }

// Snapshot returns a copy of the current config.
func (s *Store) Snapshot() Config {
	s.mu.RLock()
	defer s.mu.RUnlock()
	cfg := s.cfg
	cfg.Presets = append([]Preset(nil), s.cfg.Presets...)
	return cfg
}

// Update applies fn to a copy of the config, saves it and returns the new snapshot.
// If fn returns an error nothing is persisted.
func (s *Store) Update(fn func(*Config) error) (Config, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	next := s.cfg
	next.Presets = append([]Preset(nil), s.cfg.Presets...)
	if err := fn(&next); err != nil {
		return Config{}, err
	}
	if next.Port <= 0 || next.Port > 65535 {
		return Config{}, fmt.Errorf("port must be between 1 and 65535")
	}
	next.DataDir = s.cfg.DataDir
	prev := s.cfg
	s.cfg = next
	if err := s.saveLocked(); err != nil {
		s.cfg = prev
		return Config{}, err
	}
	out := next
	out.Presets = append([]Preset(nil), next.Presets...)
	return out, nil
}

func (s *Store) saveLocked() error {
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return err
	}
	raw, err := json.MarshalIndent(s.cfg, "", "  ")
	if err != nil {
		return err
	}
	raw = append(raw, '\n')
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, s.path)
}

// SessionsDir returns the harness session directory for a video.
func (s *Store) SessionsDir(videoID string) string {
	return filepath.Join(s.cfg.DataDir, "sessions", videoID)
}

// WorkspacesDir returns the harness working directory for a video.
func (s *Store) WorkspacesDir(videoID string) string {
	return filepath.Join(s.cfg.DataDir, "workspaces", videoID)
}

// DataDir returns the root data directory.
func (s *Store) DataDir() string { return s.cfg.DataDir }
