package agent

import (
	"os"
	"path/filepath"
	"testing"
)

func TestDiscoverSkillsAndResolve(t *testing.T) {
	dataDir := t.TempDir()
	homeDir := t.TempDir()

	writeSkill(t, filepath.Join(dataDir, "skills", "argument-check"), "argument-check", "Check arguments")
	writeSkill(t, filepath.Join(homeDir, ".agents", "skills", "research"), "research", "Research a topic")
	writeSkill(t, filepath.Join(homeDir, ".pi", "agent", "skills", "no-desc"), "no-desc", "")

	skills := DiscoverSkills(dataDir, homeDir)
	if len(skills) != 2 {
		t.Fatalf("skills = %+v", skills)
	}
	if skills[0].Name != "argument-check" || skills[0].Description != "Check arguments" || skills[0].Source != "argument-check" {
		t.Fatalf("skill[0] = %+v", skills[0])
	}
	resolved := ResolveSkills(dataDir, homeDir, []string{"research", "missing", "argument-check"})
	if len(resolved) != 2 || resolved[0].Name != "research" || resolved[1].Name != "argument-check" {
		t.Fatalf("resolved = %+v", resolved)
	}
}

func TestDiscoverMCPNetworkOnly(t *testing.T) {
	homeDir := t.TempDir()
	dir := filepath.Join(homeDir, ".pi", "agent")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	cfg := `{
  "mcpServers": {
    "search": {"url": "https://mcp.example.com/mcp", "description": "Web search"},
    "stdio": {"command": "npx", "args": ["-y", "some-mcp"]},
    "disabled": {"url": "https://off.example.com/mcp", "enabled": false}
  }
}`
	if err := os.WriteFile(filepath.Join(dir, "mcp.json"), []byte(cfg), 0o644); err != nil {
		t.Fatal(err)
	}
	servers := DiscoverMCP(homeDir)
	if len(servers) != 1 || servers[0].Name != "search" || servers[0].URL != "https://mcp.example.com/mcp" {
		t.Fatalf("servers = %+v", servers)
	}
	if names := MCPAllServerNames(homeDir); len(names) != 3 {
		t.Fatalf("all names = %+v", names)
	}
}

func writeSkill(t *testing.T, dir, name, desc string) {
	t.Helper()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	body := "---\nname: " + name + "\ndescription: " + desc + "\n---\n\n# Skill\n"
	if err := os.WriteFile(filepath.Join(dir, "SKILL.md"), []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
}
