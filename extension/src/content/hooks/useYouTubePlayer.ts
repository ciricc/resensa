import { useCallback } from "react";

function getVideoElement(): HTMLVideoElement | null {
  return document.querySelector("video.html5-main-video") as HTMLVideoElement | null;
}

/**
 * Controls the native YouTube player on the page.
 * Works by directly accessing the <video> element in YouTube's DOM.
 */
export function useYouTubePlayer() {
  const seekTo = useCallback((seconds: number) => {
    const video = getVideoElement();
    if (video) {
      video.currentTime = seconds;
      video.play();
      video.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, []);

  const getCurrentTime = useCallback((): number => {
    const video = getVideoElement();
    return video?.currentTime ?? 0;
  }, []);

  return { seekTo, getCurrentTime };
}
