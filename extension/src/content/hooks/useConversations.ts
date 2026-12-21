import { useCallback, useEffect, useState } from "react";
import { api } from "@shared/api/client";
import type { ConversationInfo } from "@shared/api/types";

export function emitConversationsChanged(videoId: string) {
  window.dispatchEvent(new CustomEvent("resensa:conversations-changed", { detail: { videoId } }));
}

export function useConversations(videoId: string | null) {
  const [conversations, setConversations] = useState<ConversationInfo[]>([]);
  const [loading, setLoading] = useState(false);

  const refetch = useCallback(async () => {
    if (!videoId) {
      setConversations([]);
      return;
    }
    setLoading(true);
    try {
      const res = await api.listConversations(videoId);
      setConversations(res.conversations ?? []);
    } catch {
      setConversations([]);
    } finally {
      setLoading(false);
    }
  }, [videoId]);

  useEffect(() => {
    setConversations([]);
    refetch();
  }, [refetch]);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ videoId?: string }>).detail;
      if (detail?.videoId && detail.videoId !== videoId) return;
      void refetch();
    };
    window.addEventListener("resensa:conversations-changed", handler);
    return () => window.removeEventListener("resensa:conversations-changed", handler);
  }, [refetch, videoId]);

  const remove = useCallback(
    async (id: string) => {
      if (!videoId) return;
      try {
        await api.deleteConversation(videoId, id);
        setConversations((prev) => prev.filter((c) => c.id !== id));
      } catch {
        // keep list as-is on failure
      }
    },
    [videoId]
  );

  return { conversations, loading, refetch, remove };
}
