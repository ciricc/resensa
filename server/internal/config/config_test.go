package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLoadMigratesLanguageIntoPrompt(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("RESENSA_DATA_DIR", dir)

	legacy := `{
  "port": 4315,
  "harnessPath": "pi",
  "defaultPresetId": "default",
  "presets": [
    {"id": "default", "name": "Summary", "language": "Русский", "prompt": "Answer in {{language}}."}
  ]
}`
	cfgPath := filepath.Join(dir, "config.json")
	if err := os.WriteFile(cfgPath, []byte(legacy), 0o644); err != nil {
		t.Fatal(err)
	}

	store, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	p := store.Snapshot().Presets[0]
	if p.Prompt != "Answer in Русский." {
		t.Fatalf("prompt not migrated: %q", p.Prompt)
	}
	raw, err := os.ReadFile(cfgPath)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(raw), `"language"`) || strings.Contains(string(raw), "{{language}}") {
		t.Fatalf("config not rewritten: %s", raw)
	}
}
