// Package agent discovers optional capabilities exposed to the Pi harness:
// Agent Skills (SKILL.md directories) and network MCP servers from Pi config.
package agent

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// Skill is one discovered Agent Skill.
type Skill struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	Path        string `json:"-"`
	Source      string `json:"source,omitempty"`
}

// MCPServer is one network (HTTP) MCP server from Pi's mcp.json.
type MCPServer struct {
	Name        string `json:"name"`
	URL         string `json:"url"`
	Description string `json:"description,omitempty"`
}

// SkillRoots returns directories scanned for skills, in priority order.
func SkillRoots(dataDir, homeDir string) []string {
	var roots []string
	add := func(p string) {
		if p == "" {
			return
		}
		p = filepath.Clean(p)
		for _, existing := range roots {
			if existing == p {
				return
			}
		}
		roots = append(roots, p)
	}
	if dataDir != "" {
		add(filepath.Join(dataDir, "skills"))
	}
	if homeDir != "" {
		add(filepath.Join(homeDir, ".agents", "skills"))
		add(filepath.Join(homeDir, ".pi", "agent", "skills"))
	}
	return roots
}

// DiscoverSkills walks skill roots for SKILL.md files. First match per name wins.
func DiscoverSkills(dataDir, homeDir string) []Skill {
	seen := map[string]bool{}
	var out []Skill
	for _, root := range SkillRoots(dataDir, homeDir) {
		info, err := os.Stat(root)
		if err != nil || !info.IsDir() {
			continue
		}
		_ = filepath.WalkDir(root, func(path string, d os.DirEntry, err error) error {
			if err != nil {
				return nil
			}
			if d.IsDir() {
				if strings.HasPrefix(d.Name(), ".") && path != root {
					return filepath.SkipDir
				}
				return nil
			}
			if d.Name() != "SKILL.md" {
				return nil
			}
			skill, ok := parseSkillFile(path, root)
			if !ok || seen[skill.Name] {
				return nil
			}
			seen[skill.Name] = true
			out = append(out, skill)
			return nil
		})
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out
}

func parseSkillFile(path, root string) (Skill, bool) {
	raw, err := os.ReadFile(path)
	if err != nil || len(raw) > 512*1024 {
		return Skill{}, false
	}
	content := strings.TrimPrefix(string(raw), "\ufeff")
	content = strings.ReplaceAll(content, "\r\n", "\n")
	meta := parseFrontmatter(content)
	name := strings.TrimSpace(meta["name"])
	if name == "" {
		name = filepath.Base(filepath.Dir(path))
	}
	desc := strings.TrimSpace(meta["description"])
	if desc == "" {
		return Skill{}, false
	}
	rel, err := filepath.Rel(root, filepath.Dir(path))
	if err != nil {
		rel = filepath.Base(filepath.Dir(path))
	}
	return Skill{
		Name:        name,
		Description: desc,
		Path:        filepath.Dir(path),
		Source:      rel,
	}, true
}

// parseFrontmatter reads simple `key: value` YAML frontmatter between --- fences.
func parseFrontmatter(content string) map[string]string {
	out := map[string]string{}
	if !strings.HasPrefix(content, "---\n") {
		return out
	}
	rest := content[4:]
	end := strings.Index(rest, "\n---")
	if end < 0 {
		return out
	}
	lines := strings.Split(rest[:end], "\n")
	for i := 0; i < len(lines); i++ {
		line := lines[i]
		if strings.HasPrefix(line, " ") || strings.HasPrefix(line, "\t") {
			continue
		}
		key, val, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		key = strings.TrimSpace(key)
		val = strings.TrimSpace(val)
		if val == ">" || val == "|" || val == ">-" || val == "|-" {
			var parts []string
			for i+1 < len(lines) {
				next := lines[i+1]
				if !strings.HasPrefix(next, " ") && !strings.HasPrefix(next, "\t") {
					break
				}
				parts = append(parts, strings.TrimSpace(next))
				i++
			}
			if val == ">" || val == ">-" {
				val = strings.Join(parts, " ")
			} else {
				val = strings.Join(parts, "\n")
			}
		} else {
			val = strings.Trim(val, `"'`)
		}
		out[key] = val
	}
	return out
}

// ResolveSkills maps selected names to discovered skills, preserving config order.
func ResolveSkills(dataDir, homeDir string, names []string) []Skill {
	if len(names) == 0 {
		return nil
	}
	all := DiscoverSkills(dataDir, homeDir)
	byName := make(map[string]Skill, len(all))
	for _, s := range all {
		byName[s.Name] = s
	}
	seen := map[string]bool{}
	var out []Skill
	for _, name := range names {
		name = strings.TrimSpace(name)
		if name == "" || seen[name] {
			continue
		}
		if s, ok := byName[name]; ok {
			seen[name] = true
			out = append(out, s)
		}
	}
	return out
}

type mcpConfig struct {
	MCPServers map[string]struct {
		URL         string `json:"url"`
		Description string `json:"description"`
		Enabled     *bool  `json:"enabled"`
	} `json:"mcpServers"`
}

// MCPConfigPath returns Pi's user-level mcp.json path.
func MCPConfigPath(homeDir string) string {
	return filepath.Join(homeDir, ".pi", "agent", "mcp.json")
}

// DiscoverMCP returns only network (url-based) MCP servers from Pi's mcp.json.
func DiscoverMCP(homeDir string) []MCPServer {
	if homeDir == "" {
		return nil
	}
	raw, err := os.ReadFile(MCPConfigPath(homeDir))
	if err != nil {
		return nil
	}
	var cfg mcpConfig
	if err := json.Unmarshal(raw, &cfg); err != nil {
		return nil
	}
	var out []MCPServer
	for name, srv := range cfg.MCPServers {
		if strings.TrimSpace(srv.URL) == "" {
			continue
		}
		if srv.Enabled != nil && !*srv.Enabled {
			continue
		}
		out = append(out, MCPServer{
			Name:        name,
			URL:         strings.TrimSpace(srv.URL),
			Description: strings.TrimSpace(srv.Description),
		})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out
}

// MCPEntries returns raw server definitions from Pi's mcp.json.
func MCPEntries(homeDir string) map[string]json.RawMessage {
	if homeDir == "" {
		return nil
	}
	raw, err := os.ReadFile(MCPConfigPath(homeDir))
	if err != nil {
		return nil
	}
	var cfg struct {
		MCPServers map[string]json.RawMessage `json:"mcpServers"`
	}
	if err := json.Unmarshal(raw, &cfg); err != nil {
		return nil
	}
	return cfg.MCPServers
}

// MCPAllServerNames returns every server name configured in Pi's mcp.json
// (including stdio servers), used to disable unselected servers per workspace.
func MCPAllServerNames(homeDir string) []string {
	entries := MCPEntries(homeDir)
	names := make([]string, 0, len(entries))
	for name := range entries {
		names = append(names, name)
	}
	sort.Strings(names)
	return names
}
