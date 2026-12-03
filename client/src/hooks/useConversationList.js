import { useQuery, useQueryClient } from "@tanstack/react-query";
import axios from "axios";

export const conversationKey = (platform, userId) => ["conversations", platform, userId];

export function mergeMessages(existing = [], incoming = []) {
  const byId = new Map(existing.map(message => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);
  return Array.from(byId.values()).sort((a, b) => new Date(a.time) - new Date(b.time));
}

function mergeList(cached, incoming, platform) {
  const byId = new Map(cached.map(row => [row.id, row]));
  const serverIds = new Set(incoming.map(row => row.id));
  const participants = new Set(incoming.flatMap(row => (row.participants || []).map(p => p.id)));
  const socketOnly = cached.filter(row => row._fromSocket && !serverIds.has(row.id) &&
    !(row.participants || []).some(p => participants.has(p.id)));

  return socketOnly.concat(incoming.map(row => {
    const previous = byId.get(row.id);
    if (!previous) return row;
    const newerPreview = new Date(previous.lastMessage?.time || 0) > new Date(row.lastMessage?.time || 0);
    return {
      ...row,
      messages: platform === "email" ? mergeMessages(previous.messages, row.messages)
        : previous.messages?.length ? previous.messages : row.messages,
      lastMessage: newerPreview ? previous.lastMessage : row.lastMessage,
      _messagesLoaded: previous._messagesLoaded || row._messagesLoaded,
      _historyAt: previous._historyAt,
      _loadedOlder: previous._loadedOlder,
      _hasMoreMessages: previous._hasMoreMessages,
    };
  }));
}

export default function useConversationList(platform, user, enabled = true) {
  const client = useQueryClient();
  return useQuery({
    queryKey: conversationKey(platform, user?._id),
    enabled: !!user?.token && enabled,
    queryFn: async ({ queryKey, signal }) => {
      const response = await axios.get("/api/" + platform + "/conversations", {
        params: platform === "email" ? undefined : { slim: 1 },
        headers: { Authorization: "Bearer " + user.token },
        timeout: 60000,
        signal,
      });
      return mergeList(client.getQueryData(queryKey) || [], response.data.conversations || [], platform);
    },
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    retry: (count, error) => error?.response?.status !== 401 && count < 1,
  });
}
