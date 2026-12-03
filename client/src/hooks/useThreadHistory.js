import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { conversationKey, mergeMessages } from "./useConversationList";

const hasPagedHistory = platform => ["facebook", "instagram", "whatsapp"].includes(platform);

export default function useThreadHistory({
  user, platform, selectedConv, activeTabRef, selectedConvRef, setSelectedConv, setUnreadConvIds, messagesEndRef,
}) {
  const client = useQueryClient();
  const [olderRequest, setOlderRequest] = useState(null);
  const [failed, setFailed] = useState(null);
  const isOpen = (platform, id) => activeTabRef.current === platform && selectedConvRef.current?.id === id;

  const previous = useRef({});
  const anchor = useRef(null);
  const atBottom = useRef(true);
  const selectedId = selectedConv?.id;
  const messageCount = selectedConv?.messages?.length || 0;

  useLayoutEffect(() => {
    const list = messagesEndRef.current?.parentElement;
    const opened = previous.current.id !== selectedId || previous.current.platform !== platform;
    if (list) {
      const saved = anchor.current;
      if (saved && saved.id === selectedId && saved.platform === platform) {
        list.scrollTop = saved.top + list.scrollHeight - saved.height;
      } else if (opened || !previous.current.count || atBottom.current) {
        list.scrollTop = list.scrollHeight;
      }
      atBottom.current = list.scrollHeight - list.scrollTop - list.clientHeight < 48;
    }
    anchor.current = null;
    previous.current = { id: selectedId, platform, count: messageCount };
  }, [selectedId, platform, messageCount, messagesEndRef]);

  useEffect(() => {
    const list = messagesEndRef.current?.parentElement;
    if (!list) return;
    const trackPosition = () => { atBottom.current = list.scrollHeight - list.scrollTop - list.clientHeight < 48; };
    list.addEventListener("scroll", trackPosition, { passive: true });
    return () => list.removeEventListener("scroll", trackPosition);
  }, [platform, selectedId, messagesEndRef]);

  async function loadPage(platform, conv, { before, afterSync } = {}) {
    const page = await client.fetchQuery({
      queryKey: ["thread-history", user._id, platform, conv.id, before || "", !!afterSync],
      queryFn: async ({ signal }) => (await axios.get("/api/" + platform + "/messages-paged", {
        params: { conversationId: conv.id, participantId: conv.participants?.[0]?.id, limit: 30, before, afterSync },
        headers: { Authorization: "Bearer " + user.token },
        signal,
      })).data,
      staleTime: 0,
      gcTime: 0,
      retry: false,
    });
    const apply = row => ({
      ...row,
      messages: mergeMessages(row.messages, page.messages),
      _messagesLoaded: true,
      _historyAt: before ? row._historyAt : page.refreshSuggested ? 0 : Date.now(),
      _hasMoreMessages: !before && row._loadedOlder ? row._hasMoreMessages : page.hasMore,
      _loadedOlder: !!before || row._loadedOlder,
    });
    client.setQueryData(conversationKey(platform, user._id), rows =>
      rows?.map(row => row.id === conv.id ? apply(row) : row));
    if (isOpen(platform, conv.id)) {
      const list = messagesEndRef.current?.parentElement;
      if (before && list && page.messages?.length) anchor.current = { platform, id: conv.id, top: list.scrollTop, height: list.scrollHeight };
      setSelectedConv(row => row?.id === conv.id && isOpen(platform, conv.id) ? apply(row) : row);
    }
    return page;
  }

  async function handleSelectConv(conv) {
    const platform = activeTabRef.current;
    setFailed(null);
    selectedConvRef.current = conv;
    setSelectedConv(conv);
    setUnreadConvIds(previous => {
      if (!previous.has(conv.id)) return previous;
      const next = new Set(previous);
      next.delete(conv.id);
      return next;
    });
    if (!hasPagedHistory(platform) || (conv._messagesLoaded && Date.now() - (conv._historyAt || 0) < 30000)) return;
    try {
      const page = await loadPage(platform, conv);
      // Stored messages are already visible. The follow-up joins the server's existing sync.
      if (page.refreshSuggested) await loadPage(platform, conv, { afterSync: 1 });
    } catch (error) {
      if (isOpen(platform, conv.id)) setFailed({ platform, id: conv.id });
      console.error("Failed to load conversation history:", error.message);
    }
  }

  async function loadOlderMessages() {
    const platform = activeTabRef.current;
    const conv = selectedConvRef.current;
    const before = conv?.messages?.[0]?.time;
    if (!before || !hasPagedHistory(platform)) return;
    const id = platform + ":" + conv.id;
    if (olderRequest === id) return;
    setOlderRequest(id);
    try {
      await loadPage(platform, conv, { before });
    } catch (error) {
      console.error("Failed to load older messages:", error.message);
    } finally {
      setOlderRequest(current => current === id ? null : current);
    }
  }

  return {
    handleSelectConv,
    loadOlderMessages,
    loadingOlder: olderRequest === activeTabRef.current + ":" + selectedConvRef.current?.id,
    historyFailed: !!failed && isOpen(failed.platform, failed.id),
  };
}
