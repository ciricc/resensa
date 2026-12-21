import { useState, useEffect } from "react";

export function extractVideoId(): string | null {
  const url = new URL(window.location.href);
  // Standard watch page
  if (url.pathname === "/watch") {
    return url.searchParams.get("v");
  }
  // Shorts
  const shortsMatch = url.pathname.match(/^\/shorts\/([a-zA-Z0-9_-]{11})/);
  if (shortsMatch) return shortsMatch[1];
  return null;
}

/**
 * Detects YouTube SPA navigation and returns the current video ID.
 * Re-triggers whenever the user navigates to a different video.
 */
export function useYouTubeNavigation(): string | null {
  const [videoId, setVideoId] = useState<string | null>(extractVideoId);

  useEffect(() => {
    const handleNavigate = () => {
      const newId = extractVideoId();
      setVideoId((prev) => (prev !== newId ? newId : prev));
    };

    // YouTube fires this custom event on SPA navigation
    window.addEventListener("yt-navigate-finish", handleNavigate);

    // Fallback: popstate for browser back/forward
    window.addEventListener("popstate", handleNavigate);

    return () => {
      window.removeEventListener("yt-navigate-finish", handleNavigate);
      window.removeEventListener("popstate", handleNavigate);
    };
  }, []);

  return videoId;
}
