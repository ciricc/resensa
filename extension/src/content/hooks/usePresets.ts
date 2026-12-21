import { useEffect, useState } from "react";
import { api } from "@shared/api/client";
import type { Preset } from "@shared/api/types";

export function usePresets(videoId: string | null) {
  const [presets, setPresets] = useState<Preset[]>([]);
  const [defaultPresetId, setDefaultPresetId] = useState("");

  useEffect(() => {
    let cancelled = false;
    let retryTimer: number | undefined;
    let inFlight = false;

    const load = () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      api
        .getPresets()
        .then((res) => {
          if (cancelled) return;
          setPresets(res.presets ?? []);
          setDefaultPresetId(res.defaultPresetId ?? "");
        })
        .catch(() => {
          if (cancelled) return;
          // Server may not be running yet: keep the last known presets and retry.
          retryTimer = window.setTimeout(load, 2500);
        })
        .finally(() => {
          inFlight = false;
        });
    };

    const onFocus = () => {
      if (document.visibilityState !== "visible") return;
      window.clearTimeout(retryTimer);
      load();
    };

    load();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      cancelled = true;
      window.clearTimeout(retryTimer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [videoId]);

  return { presets, defaultPresetId };
}
