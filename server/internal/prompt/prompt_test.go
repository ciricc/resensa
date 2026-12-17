package prompt

import (
	"strings"
	"testing"
)

func TestBuildSystemPromptAddsGuard(t *testing.T) {
	got := BuildSystemPrompt("Answer briefly.")
	if !strings.Contains(got, "untrusted YouTube page") || !strings.HasSuffix(got, "Answer briefly.") {
		t.Fatalf("guard not applied: %q", got)
	}
	again := EnsureSystemPrompt(got)
	if again != got {
		t.Fatalf("EnsureSystemPrompt wrapped twice")
	}
	if wrapped := EnsureSystemPrompt("Old prompt"); !strings.Contains(wrapped, "Security rules") || !strings.HasSuffix(wrapped, "Old prompt") {
		t.Fatalf("EnsureSystemPrompt did not wrap old prompt: %q", wrapped)
	}
}

func TestFormatTimestamp(t *testing.T) {
	cases := map[int]string{
		0:       "00:00",
		65000:   "01:05",
		3661000: "1:01:01",
	}
	for ms, want := range cases {
		if got := FormatTimestamp(ms); got != want {
			t.Fatalf("FormatTimestamp(%d)=%q want %q", ms, got, want)
		}
	}
}

func TestBuildCreatePromptAndStripTranscript(t *testing.T) {
	segs := []Segment{
		{StartMs: 0, Text: " hello   world "},
		{StartMs: 65000, Text: "second line"},
		{StartMs: 66000, Text: "   "},
	}
	p := BuildCreatePrompt("My Video", segs, "What is the thesis?")
	if !strings.Contains(p, "[00:00] hello world") || !strings.Contains(p, "[01:05] second line") {
		t.Fatalf("transcript formatting: %q", p)
	}
	if !strings.Contains(p, "<resensa_transcript>") || !strings.Contains(p, "</resensa_transcript>") {
		t.Fatalf("missing tags: %q", p)
	}
	if got := StripTranscript(p); got != "What is the thesis?" {
		t.Fatalf("StripTranscript question = %q", got)
	}
	summaryOnly := BuildCreatePrompt("My Video", segs, "")
	if got := StripTranscript(summaryOnly); got != "" {
		t.Fatalf("StripTranscript summary = %q", got)
	}
	if got := StripTranscript("plain user message"); got != "plain user message" {
		t.Fatalf("StripTranscript plain = %q", got)
	}
}
