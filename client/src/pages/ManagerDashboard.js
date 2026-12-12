import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
  useDeferredValue,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import useConversationList, { conversationKey } from "../hooks/useConversationList";
import useThreadHistory from "../hooks/useThreadHistory";
import axios from "axios";
import { io } from "socket.io-client";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ChannelSelector, ConversationTools, EmptyThread, ThreadFields, ThreadStatus, conversationTime } from "../components/ConversationTools";
import DashboardLayout from "../components/DashboardLayout";
import { useAuth } from "../context/AuthContext";
import {
  ArrowLeft,
  RefreshCw,
  MessageSquare,
  BarChart3,
  Users,
  TrendingUp,
  Clock,
  CheckCircle2,
  Activity,
  Unlock,
  FolderOpen,
  CalendarDays,
} from "lucide-react";
import PlatformIcon from "../components/PlatformIcon";
import AdAttribution from "../components/AdAttribution";
import { appointmentsUrl } from "../utils/appointments";
import AppointmentsPanel from "../components/AppointmentsPanel";
import ProspectExport from "../components/ProspectExport";
import TablePager, { keepIfSame, usePagedRows } from "../components/TablePager";
import EmailBody from "../components/EmailBody";
import MaturityChip, { AwaitingReplyBadge } from "../components/MaturityChip";
import FreinSelector from "../components/FreinSelector";
import CommentField from "../components/CommentField";
import DossierPanel from "../components/DossierPanel";
import {
  STAGE_LABELS,
  STAGE_COLORS,
  DEFAULT_STAGE,
  TYPOLOGY_LABELS,
} from "../constants/pipeline";
import { useLeadInsights } from "../hooks/useLeadInsights";
import {
  SORT_MODES,
  UNKNOWN_MATURITY_RANK,
  maturitySortRank,
} from "../constants/leadQualification";
const AnalyticsCharts = React.lazy(() => import("../components/AnalyticsCharts"));

/** Small header chip (priority, typologie, RDV, dossier toggle). */
const mgrChip = (color) => ({
  display: "inline-flex",
  alignItems: "center",
  gap: 4,
  fontSize: 10,
  fontWeight: 700,
  color,
  border: `1px solid ${color.startsWith("var(") ? "var(--border-primary)" : color + "66"}`,
  backgroundColor: color.startsWith("var(") ? "transparent" : color + "1a",
  borderRadius: 6,
  padding: "2px 7px",
  whiteSpace: "nowrap",
  fontFamily: "'Hanken Grotesk', sans-serif",
});

/* ── Constants ── */
// Pipeline stages from the shared constants; the old names stay as aliases
// because the list and header read them in many places.
const CLASSIFICATION_LABELS = STAGE_LABELS;
const CLASSIFICATION_COLORS = { ...STAGE_COLORS, rdv: "#A98BD6" };

// A conversation's id is not stable across list sources: Meta's list keys an
// Instagram thread as "t_…", the DB-built list (webhook rows, or Meta in
// backoff) keys it by the sender's id. Classifications, appointments and
// locks were saved under whichever id was current — so look up both.
const lookupBy = (map, conv) => {
  if (!map || !conv) return undefined;
  if (map[conv.id] !== undefined) return map[conv.id];
  const pid = conv.participants?.[0]?.id;
  return pid ? map[pid] : undefined;
};

/** Format an appointment for display: "lun. 25 août, 14:30". */
const formatAppointment = (value) => {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("fr-FR", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const CHART_COLORS = ["#E8833A", "#5FBF8A", "#5B9BD9", "#E2685F", "#E3A63C"];

// Labels for the "replying to…" context card (ads, posts, stories)
const CONTEXT_KIND_LABELS = {
  ad: "Replied to your ad",
  post: "Replied to your post",
  story_reply: "Replied to your story",
  share: "Shared a post",
  story_mention: "Mentioned you in a story",
  referral: "Came from a link",
};

// WhatsApp media is served through our authenticated proxy; <img>/<video>
// tags can't send headers, so the JWT rides along as a query param.
const resolveAttachmentUrl = (rawUrl, token) => {
  if (!rawUrl) return "";
  if (rawUrl.startsWith("/api/")) {
    return `${rawUrl}${rawUrl.includes("?") ? "&" : "?"}token=${encodeURIComponent(token || "")}`;
  }
  return rawUrl;
};

const TABS = [
  { key: "chats", label: "Conversations", icon: MessageSquare },
  { key: "analytics", label: "Statistiques", icon: BarChart3 },
  { key: "agents", label: "Activité des agents", icon: Users },
];

/* ── Conversation list ordering (lead insights) ── */
const SORT_STORAGE_KEY = "manager.sortMode";
const SORT_KEYS = new Set(SORT_MODES.map((m) => m.key));
const DEFAULT_SORT_MODE = "recent";
const NO_CONVERSATIONS = [];

const readSortMode = () => {
  try {
    const saved = window.localStorage.getItem(SORT_STORAGE_KEY);
    return SORT_KEYS.has(saved) ? saved : DEFAULT_SORT_MODE;
  } catch {
    return DEFAULT_SORT_MODE;
  }
};

const receivedCount = (insight) => Number(insight?.messagesIn) || 0;

/** "1 reçu", "12 reçus" — French keeps 0 and 1 singular. */
const receivedLabel = (count) => `${count} ${count > 1 ? "reçus" : "reçu"}`;

/** Tooltip naming who recorded the frein, and when. */
const freinAuthorTitle = (frein) => {
  if (!frein?.code) return "Motif ou frein principal de l’échange";
  const parts = [];
  if (frein.setByName) parts.push(`par ${frein.setByName}`);
  const at = frein.setAt ? new Date(frein.setAt) : null;
  if (at && !Number.isNaN(at.getTime())) {
    parts.push(
      `le ${at.toLocaleString("fr-FR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })}`,
    );
  }
  return parts.length ? `Renseigné ${parts.join(" ")}` : "Motif renseigné";
};

// Prospects waiting for an answer first, then hottest first. Unknown
// maturity sorts after every level; no insight at all sorts last.
const NO_INSIGHT_RANK = UNKNOWN_MATURITY_RANK + 1;
const maturityRank = (insight) =>
  insight ? maturitySortRank(insight.maturity) : NO_INSIGHT_RANK;

/**
 * Reorder a newest-first list by the chosen mode. The sort is stable and
 * falls back to the incoming index, so ties and conversations without
 * insights keep their recency order at the end of their group.
 */
const sortByInsight = (list, mode, getInsight) => {
  if (mode !== "received" && mode !== "maturity") return list;
  const decorated = list.map((conv, index) => ({
    conv,
    index,
    insight: getInsight(conv),
  }));
  decorated.sort((a, b) => {
    if (mode === "maturity") {
      const rankDiff = maturityRank(a.insight) - maturityRank(b.insight);
      if (rankDiff !== 0) return rankDiff;
    } else if (!a.insight !== !b.insight) {
      return a.insight ? -1 : 1;
    }
    if (a.insight && b.insight) {
      const countDiff = receivedCount(b.insight) - receivedCount(a.insight);
      if (countDiff !== 0) return countDiff;
    }
    return a.index - b.index;
  });
  return decorated.map((d) => d.conv);
};

/* ════════════════════════════════════════════════════════════════════════
   MANAGER DASHBOARD
   ════════════════════════════════════════════════════════════════════════ */
const ManagerDashboard = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  /* ── Top-level tab ── */
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("vue");
  const activeMainTab = TABS.some(tab => tab.key === requestedTab) ? requestedTab : "chats";
  const setActiveMainTab = (vue) => setSearchParams({ vue });

  /* ════════════════════════════════════════
     CHAT STATE
     ════════════════════════════════════════ */
  const [selectedConv, setSelectedConv] = useState(null);
  const [activeTab, setActiveTab] = useState("instagram");
  const [connectionStatus, setConnectionStatus] = useState("disconnected");
  const [classifications, setClassifications] = useState({});
  const [appointments, setAppointments] = useState({});
  // customerId -> { stage, typologie, invoiceRef, isPriority, appointmentAt }
  const [dossiers, setDossiers] = useState({});
  const [dossierOpen, setDossierOpen] = useState(false);
  const [classFilter, setClassFilter] = useState("all");
  // "all" | "none" (not yet recorded) | a typologie key
  const [typologyFilter, setTypologyFilter] = useState("all");
  const [sortMode, setSortMode] = useState(readSortMode);
  const [locks, setLocks] = useState({});
  const [unreadCounts, setUnreadCounts] = useState({
    instagram: 0,
    facebook: 0,
    whatsapp: 0,
    email: 0,
  });
  const [unreadConvIds, setUnreadConvIds] = useState(new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const searchTerm = useDeferredValue(searchQuery);
  const socketRef = useRef(null);
  const messagesEndRef = useRef(null);
  const audioCtxRef = useRef(null);
  const activeTabRef = useRef(activeTab);
  const selectedConvRef = useRef(selectedConv);
  const conversationsRef = useRef([]);

  /* ════════════════════════════════════════
     ANALYTICS STATE
     ════════════════════════════════════════ */
  const [analyticsRange, setAnalyticsRange] = useState(7);
  const [analytics, setAnalytics] = useState(null);
  const [agentStats, setAgentStats] = useState([]);
  const [adAttribution, setAdAttribution] = useState([]);
  const [appointmentStats, setAppointmentStats] = useState(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(true);

  /* ════════════════════════════════════════
     AGENT ACTIVITY STATE
     ════════════════════════════════════════ */
  const [agentLocks, setAgentLocks] = useState([]);
  const [agentLocksLoading, setAgentLocksLoading] = useState(true);

  /* ════════════════════════════════════════════════════════════════════
     CHAT LOGIC (adapted from Inbox.js)
     ════════════════════════════════════════════════════════════════════ */

  // React Query — fetch conversations
  const {
    data: conversations = [],
    isLoading: convLoading,
    error: convError,
  } = useConversationList(activeTab, user, activeMainTab === "chats");

  const fetchError =
    convError?.response?.data?.message || convError?.message || null;

  // Handle auth errors
  useEffect(() => {
    if (convError?.response?.status === 401) {
      logout();
      navigate("/login");
    }
  }, [convError, logout, navigate]);

  // Remember the list ordering per browser
  useEffect(() => {
    try {
      window.localStorage.setItem(SORT_STORAGE_KEY, sortMode);
    } catch {}
  }, [sortMode]);

  // Keep refs in sync
  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);
  useEffect(() => {
    selectedConvRef.current = selectedConv;
  }, [selectedConv]);
  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  // Socket.IO connection
  useEffect(() => {
    if (!user?.token) return;

    const socketUrl =
      process.env.NODE_ENV === "development"
        ? "http://localhost:5000"
        : window.location.origin;

    const socket = io(socketUrl, {
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionAttempts: Infinity,
      timeout: 10000,
      auth: { token: user?.token },
    });
    socketRef.current = socket;

    socket.on("connect", () => {
      setConnectionStatus("connected");
      if (user?._id) socket.emit("join", user._id);
    });
    socket.on("disconnect", () => setConnectionStatus("disconnected"));
    socket.on("connect_error", () => {});
    socket.on("reconnect", () => setConnectionStatus("connected"));

    // New message handler
    socket.on("newMessage", (data) => {
      const { platform, message } = data;
      const currentTab = activeTabRef.current;
      const currentConv = selectedConvRef.current;

      const incomingConvId = data.conversationId || data.senderId;
      const isCurrentlyOpen =
        currentConv &&
        (currentConv.id === incomingConvId ||
          currentConv.participants?.some((p) => p.id === data.senderId));
      if (!isCurrentlyOpen) {
        setUnreadConvIds((prev) => new Set([...prev, incomingConvId]));
      }

      if (platform === currentTab) {
        const convs = conversationsRef.current;
        const isKnown = convs.some(
          (c) =>
            c.id === data.conversationId ||
            c.participants?.some((p) => p.id === data.senderId),
        );

        if (!isKnown) {
          const tempConv = {
            id: data.conversationId || data.senderId,
            participants: [
              {
                id: data.senderId,
                name: data.senderName || message.from || "New User",
                profilePicUrl: data.senderAvatar || null,
              },
            ],
            lastMessage: {
              text: message.text,
              from: data.senderName || message.from || "New User",
              time: message.time,
            },
            messages: [
              {
                id: message.id,
                text: message.text,
                from: data.senderName || message.from || "New User",
                fromId: message.fromId || data.senderId,
                time: message.time,
                attachments: message.attachments || [],
                context: message.context || null,
              },
            ],
            _fromSocket: true,
          };
          queryClient.setQueryData(
            conversationKey(currentTab, user?._id),
            (prev = []) => [tempConv, ...(prev || [])],
          );
        }

        if (!isKnown) {
          setTimeout(
            () =>
              queryClient.invalidateQueries({
                queryKey: conversationKey(currentTab, user?._id),
              }),
            5000,
          );
          setTimeout(
            () =>
              queryClient.invalidateQueries({
                queryKey: conversationKey(currentTab, user?._id),
              }),
            15000,
          );
        }

        if (currentConv) {
          const matchesSelected =
            currentConv.id === data.conversationId ||
            currentConv.participants?.some((p) => p.id === data.senderId);
          if (matchesSelected) {
            setSelectedConv((prev) => {
              if (!prev) return prev;
              const newMsg = {
                id: message.id,
                text: message.text,
                from: message.from,
                fromId: message.fromId,
                time: message.time,
                attachments: message.attachments || [],
                context: message.context || null,
              };
              const existingIdx = (prev.messages || []).findIndex(
                (m) => m.id === message.id,
              );
              if (existingIdx !== -1) {
                const updated = [...prev.messages];
                updated[existingIdx] = {
                  ...updated[existingIdx],
                  from: message.from,
                };
                return { ...prev, messages: updated };
              }
              return {
                ...prev,
                messages: [...(prev.messages || []), newMsg],
                lastMessage: {
                  text: message.text,
                  from: message.from,
                  time: message.time,
                },
              };
            });
          }
        }

        if (isKnown) {
          queryClient.setQueryData(
            conversationKey(currentTab, user?._id),
            (prev = []) =>
              (prev || []).map((c) => {
                const matches =
                  c.id === data.conversationId ||
                  c.participants?.some((p) => p.id === data.senderId);
                if (!matches) return c;
                const existingIdx = (c.messages || []).findIndex(
                  (m) => m.id === message.id,
                );
                if (existingIdx !== -1) {
                  const msgs = [...c.messages];
                  msgs[existingIdx] = {
                    ...msgs[existingIdx],
                    from: message.from,
                  };
                  return {
                    ...c,
                    lastMessage: {
                      text: message.text,
                      from: message.from,
                      time: message.time,
                    },
                    messages: msgs,
                  };
                }
                return {
                  ...c,
                  lastMessage: {
                    text: message.text,
                    from: message.from,
                    time: message.time,
                  },
                  messages: [
                    ...(c.messages || []),
                    {
                      id: message.id,
                      text: message.text,
                      from: message.from,
                      fromId: message.fromId,
                      time: message.time,
                      attachments: message.attachments || [],
                      context: message.context || null,
                    },
                  ],
                };
              }),
          );
        }
      } else {
        setUnreadCounts((prev) => ({
          ...prev,
          [platform]: (prev[platform] || 0) + 1,
        }));
      }

      // Notification sound
      try {
        if (!audioCtxRef.current) {
          audioCtxRef.current = new (
            window.AudioContext || window.webkitAudioContext
          )();
        }
        const ctx = audioCtxRef.current;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = "sine";
        osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.25, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
        osc.start(ctx.currentTime);
        osc.stop(ctx.currentTime + 0.35);
      } catch {}
    });

    // Sent message confirmation
    socket.on("messageSent", (data) => {
      const { platform, message } = data;
      const currentTab = activeTabRef.current;
      const currentConv = selectedConvRef.current;

      if (platform === currentTab) {
        if (currentConv) {
          const matchesSelected =
            currentConv.id === data.conversationId ||
            currentConv.participants?.some((p) => p.id === data.recipientId);
          if (matchesSelected) {
            setSelectedConv((prev) => {
              if (!prev) return prev;
              const filtered = (prev.messages || []).filter(
                (m) =>
                  !(
                    m.id &&
                    m.id.startsWith("temp_") &&
                    m.text === message.text
                  ),
              );
              const exists = filtered.some((m) => m.id === message.id);
              if (exists) return { ...prev, messages: filtered };
              return {
                ...prev,
                messages: [...filtered, message],
                lastMessage: {
                  text: message.text,
                  from: message.from,
                  time: message.time,
                },
              };
            });
          }
        }

        queryClient.setQueryData(
          conversationKey(currentTab, user?._id),
          (prev = []) =>
            (prev || []).map((c) => {
              const matches =
                c.id === data.conversationId ||
                c.participants?.some((p) => p.id === data.recipientId);
              if (!matches) return c;
              const filteredMsgs = (c.messages || []).filter(
                (m) =>
                  !(
                    m.id &&
                    m.id.startsWith("temp_") &&
                    m.text === message.text
                  ),
              );
              const exists = filteredMsgs.some((m) => m.id === message.id);
              const updatedMsgs = exists
                ? filteredMsgs
                : [...filteredMsgs, message];
              return {
                ...c,
                lastMessage: {
                  text: message.text,
                  from: message.from,
                  time: message.time,
                },
                messages: updatedMsgs,
              };
            }),
        );
      }
    });

    socket.on("messageStatus", () => {});
    socket.on("messageReaction", () => {});

    return () => socket.disconnect();
  }, [user?.token, user?._id]); // eslint-disable-line

  const fetchConversations = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: conversationKey(activeTab, user?._id) });
  }, [activeTab, queryClient, user?._id]);

  // Classifications
  const fetchClassifications = useCallback(async () => {
    const token = user?.token;
    if (!token) return;
    try {
      const res = await axios.get("/api/classifications", {
        params: { platform: activeTab },
        headers: { Authorization: `Bearer ${token}` },
      });
      if (activeTabRef.current !== activeTab) return;
      setClassifications(res.data.classifications || {});
      setAppointments(res.data.appointments || {});
      setDossiers(res.data.dossiers || {});
    } catch (error) {
      if (error.response?.status === 401) {
        logout();
        navigate("/login");
        return;
      }
    }
  }, [activeTab, user?.token, logout, navigate]);

  // Locks (for chat sidebar)
  const fetchChatLocks = useCallback(async () => {
    const token = user?.token;
    if (!token) return;
    try {
      const res = await axios.get("/api/locks", {
        params: { platform: activeTab },
        headers: { Authorization: `Bearer ${token}` },
      });
      if (activeTabRef.current !== activeTab) return;
      setLocks(res.data.locks || {});
    } catch (error) {
      if (error.response?.status === 401) {
        logout();
        navigate("/login");
        return;
      }
    }
  }, [activeTab, user?.token, logout, navigate]);

  // Save dossier fields for a conversation. `patch` holds any of
  // { classification (stage code), typologie, invoiceRef, isPriority,
  // appointmentAt (ISO string, or null to clear) }; the RDV date is set from
  // the DossierPanel, independently of the stage.
  const updateClassification = async (conversationId, patch) => {
    const conv =
      selectedConvRef.current?.id === conversationId
        ? selectedConvRef.current
        : conversationsRef.current.find((c) => c.id === conversationId);
    const participantId = conv?.participants?.[0]?.id || null;
    try {
      const token = user?.token;
      const res = await axios.put(
        "/api/classifications",
        {
          conversationId,
          participantId,
          platform: activeTab,
          ...patch,
        },
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const dossier = res.data?.dossier || {};
      // Mirror the server's canonical key (participant id, see Inbox.js)
      const key = participantId || conversationId;
      setAppointments((prev) => {
        const next = { ...prev };
        if (key !== conversationId) delete next[conversationId];
        if (dossier.appointmentAt) next[key] = dossier.appointmentAt;
        else delete next[key];
        return next;
      });
      setClassifications((prev) => {
        const next = { ...prev, [key]: dossier.stage || DEFAULT_STAGE };
        if (key !== conversationId) delete next[conversationId];
        return next;
      });
      setDossiers((prev) => {
        const next = { ...prev, [key]: dossier };
        if (key !== conversationId) delete next[conversationId];
        return next;
      });
      // The stage, priority and RDV feed the maturity
      queryClient.invalidateQueries({ queryKey: ["leadInsights", activeTab] });
    } catch (error) {
      alert(error.response?.data?.message || "Impossible de mettre à jour le dossier.");
      throw error;
    }
  };

  // Every conversation of the tab, newest first
  const recentConversations = useMemo(
    () =>
      [...conversations].sort((a, b) => {
        const tA = new Date(a.lastMessage?.time || 0).getTime();
        const tB = new Date(b.lastMessage?.time || 0).getTime();
        return tB - tA;
      }),
    [conversations],
  );

  // Maturity, message counts and frein — computed by the server for the
  // 200 most recent conversations. Paused outside the Chats tab.
  const { getInsight, saveFrein } = useLeadInsights({
    platform: activeTab,
    conversations:
      activeMainTab === "chats" ? recentConversations : NO_CONVERSATIONS,
    token: user?.token,
  });

  // Sorted + filtered conversations
  const sortedConversations = useMemo(() => {
    let filtered = recentConversations;
    if (classFilter !== "all") {
      filtered = filtered.filter((conv) => {
        const cls = lookupBy(classifications, conv) || DEFAULT_STAGE;
        return cls === classFilter;
      });
    }
    if (typologyFilter !== "all") {
      const wanted = typologyFilter === "none" ? "" : typologyFilter;
      filtered = filtered.filter(
        (conv) => (lookupBy(dossiers, conv)?.typologie || "") === wanted,
      );
    }
    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase();
      filtered = filtered.filter((conv) => {
        const name =
          conv.participants
            ?.map((p) => p.name)
            .join(" ")
            .toLowerCase() || "";
        const email = (conv.email || "").toLowerCase();
        const id = (conv.id || "").toLowerCase();
        const lastMsg = (conv.lastMessage?.text || "").toLowerCase();
        return (
          name.includes(q) ||
          email.includes(q) ||
          id.includes(q) ||
          lastMsg.includes(q)
        );
      });
    }
    // "recent" keeps the newest-first order as is
    return sortByInsight(filtered, sortMode, getInsight);
  }, [
    recentConversations,
    classifications,
    classFilter,
    dossiers,
    typologyFilter,
    searchTerm,
    sortMode,
    getInsight,
  ]);

  // Keep selectedConv in sync
  useEffect(() => {
    if (!selectedConv || !conversations.length) return;
    const updated = conversations.find((c) => c.id === selectedConv.id);
    if (!updated) return;
    setSelectedConv((prev) =>
      prev ? { ...updated, messages: prev.messages } : prev,
    );
  }, [conversations]); // eslint-disable-line

  // Tab change effects
  useEffect(() => {
    if (activeMainTab === "chats") {
      fetchClassifications();
      fetchChatLocks();
      setUnreadCounts((prev) => ({ ...prev, [activeTab]: 0 }));
    }
  }, [activeTab, activeMainTab, fetchClassifications, fetchChatLocks]);

  const { handleSelectConv, loadOlderMessages, loadingOlder, historyFailed } = useThreadHistory({
    user, platform: activeTab, selectedConv, activeTabRef, selectedConvRef, setSelectedConv, setUnreadConvIds, messagesEndRef,
  });

  /* ════════════════════════════════════════════════════════════════════
     ANALYTICS LOGIC
     ════════════════════════════════════════════════════════════════════ */

  const fetchAnalytics = useCallback(
    async (range) => {
      const token = user?.token;
      if (!token) return;
      setAnalyticsLoading(true);
      try {
        const [summaryRes, agentsRes, attributionRes, rdvRes] =
          await Promise.all([
            axios.get(`/api/analytics/summary?range=${range}`, {
              headers: { Authorization: `Bearer ${token}` },
            }),
            axios.get("/api/analytics/agents", {
              headers: { Authorization: `Bearer ${token}` },
            }),
            axios.get(`/api/analytics/ad-attribution?range=${range}`, {
              headers: { Authorization: `Bearer ${token}` },
            }),
            axios.get(appointmentsUrl({ range, limit: 4 }), {
              headers: { Authorization: `Bearer ${token}` },
            }),
          ]);
        setAnalytics(summaryRes.data);
        setAgentStats(agentsRes.data?.agents || []);
        setAdAttribution(attributionRes.data?.ads || []);
        setAppointmentStats(rdvRes.data || null);
      } catch (err) {
        console.error("Analytics fetch failed:", err.message);
      } finally {
        setAnalyticsLoading(false);
      }
    },
    [user?.token],
  );

  useEffect(() => {
    if (activeMainTab === "analytics") {
      fetchAnalytics(analyticsRange);
    }
  }, [activeMainTab, analyticsRange, fetchAnalytics]);

  /* ════════════════════════════════════════════════════════════════════
     AGENT ACTIVITY LOGIC
     ════════════════════════════════════════════════════════════════════ */

  const fetchAgentLocks = useCallback(async () => {
    const token = user?.token;
    if (!token) return;
    try {
      const res = await axios.get("/api/locks/all", {
        headers: { Authorization: `Bearer ${token}` },
      });
      setAgentLocks((previous) => keepIfSame(previous, res.data.locks || []));
    } catch (error) {
      if (error.response?.status === 401) {
        logout();
        navigate("/login");
        return;
      }
    } finally {
      setAgentLocksLoading(false);
    }
  }, [user?.token, logout, navigate]);

  useEffect(() => {
    if (activeMainTab === "agents") {
      fetchAgentLocks();
      // Only while the tab is visible
      const interval = setInterval(() => {
        if (!document.hidden) fetchAgentLocks();
      }, 15000);
      return () => clearInterval(interval);
    }
  }, [activeMainTab, fetchAgentLocks]);

  // Thousands of locks arrive at once; the table draws one page of them.
  const agentLockPaging = usePagedRows(agentLocks);

  const handleUnlock = async (conversationId, platform) => {
    if (
      !window.confirm(
        "Remove this agent assignment? The conversation will be open for anyone to reply.",
      )
    )
      return;
    try {
      const token = user?.token;
      await axios.delete(`/api/locks/${encodeURIComponent(conversationId)}`, {
        params: { platform },
        headers: { Authorization: `Bearer ${token}` },
      });
      fetchAgentLocks();
    } catch (error) {
      alert(
        "Failed to unlock: " +
          (error.response?.data?.message || error.message),
      );
    }
  };

  /* ════════════════════════════════════════════════════════════════════
     INJECT CSS
     ════════════════════════════════════════════════════════════════════ */
  useEffect(() => {
    const styleId = "manager-dashboard-styles";
    const existing = document.getElementById(styleId);
    if (existing) existing.remove();
    const style = document.createElement("style");
    style.id = styleId;
    style.textContent = `
      @keyframes mgrFadeUp {
        from { opacity: 0; transform: translateY(14px); }
        to { opacity: 1; transform: translateY(0); }
      }
      @keyframes mgrShimmer {
        0% { background-position: -200% center; }
        100% { background-position: 200% center; }
      }
      @keyframes mgrNewMsgPulse {
        0%, 100% { background-color: rgba(95, 191, 138, 0.04); }
        50% { background-color: rgba(95, 191, 138, 0.14); }
      }
      .mgr-conv-scroll::-webkit-scrollbar { width: 5px; }
      .mgr-conv-scroll::-webkit-scrollbar-track { background: transparent; }
      .mgr-conv-scroll::-webkit-scrollbar-thumb { background: var(--scrollbar-thumb); border-radius: 3px; }
      .mgr-conv-scroll::-webkit-scrollbar-thumb:hover { background: var(--scrollbar-thumb-hover); }
      .mgr-msg-scroll::-webkit-scrollbar { width: 5px; }
      .mgr-msg-scroll::-webkit-scrollbar-track { background: transparent; }
      .mgr-msg-scroll::-webkit-scrollbar-thumb { background: var(--scrollbar-thumb); border-radius: 3px; }
      .mgr-conv-row:hover { background: var(--bg-hover) !important; }
      .mgr-tab-btn:hover { background: var(--bg-hover) !important; color: var(--text-primary) !important; }
      .mgr-filter-pill:hover { background: var(--bg-hover) !important; }
      .mgr-reply-field:focus { border-color: var(--accent) !important; box-shadow: 0 0 0 3px var(--accent-glow) !important; }
      .mgr-send-btn:hover:not(:disabled) { background: var(--accent-hover) !important; transform: translateY(-1px); }
      .mgr-send-btn:disabled { opacity: 0.35; cursor: not-allowed; }
      .mgr-refresh-icon:hover { background: var(--bg-hover) !important; transform: rotate(180deg); }
      .mgr-class-dropdown { appearance: none; -webkit-appearance: none; cursor: pointer; }
      .mgr-class-dropdown option { background: var(--bg-elevated); color: var(--text-primary); }
      .mgr-sort-select { cursor: pointer; }
      .mgr-sort-select:focus { border-color: var(--accent) !important; }
      .mgr-sort-select option { background: var(--bg-elevated); color: var(--text-primary); }
      .mgr-email-render img { max-width: 100% !important; height: auto !important; }
      .mgr-email-render a { color: var(--accent) !important; }
      .mgr-main-tab:hover { background: var(--bg-hover) !important; }
      .mgr-delete-btn:hover { background: var(--danger, #E2685F) !important; color: #fff !important; border-color: var(--danger, #E2685F) !important; }
      .mgr-unlock-btn:hover { background: var(--accent-hover) !important; transform: translateY(-1px); }
      .mgr-load-older:hover:not(:disabled) { background: var(--bg-hover) !important; color: var(--text-primary) !important; }
      .mgr-load-older:disabled { opacity: 0.5; cursor: wait; }
    `;
    document.head.appendChild(style);
    return () => {
      const el = document.getElementById(styleId);
      if (el) el.remove();
    };
  }, []);

  /* ════════════════════════════════════════════════════════════════════
     TIME HELPER
     ════════════════════════════════════════════════════════════════════ */

  /* ════════════════════════════════════════════════════════════════════
     RENDER
     ════════════════════════════════════════════════════════════════════ */

  const selectedInsight = selectedConv ? getInsight(selectedConv) : null;

  return (
    <DashboardLayout noPadding>
      <div className="inbox-workspace">
        <header className="manager-heading">
          <div className="manager-heading-title">
            <h1>Supervision</h1>
            <span className="connection-state" data-online={connectionStatus === "connected"}>
              {connectionStatus === "connected" ? "En direct" : connectionStatus === "connecting" ? "Connexion…" : "Hors ligne"}
            </span>
          </div>
          <div className="view-switch" role="group" aria-label="Vue de supervision">
            {TABS.map(({ key, label, icon: Icon }) => <button type="button" key={key} aria-pressed={activeMainTab === key}
              onClick={() => { setActiveMainTab(key); if (key !== "chats") setSelectedConv(null); }}>
              <Icon size={15} /> {label}
            </button>)}
          </div>
        </header>

        {/* ══════════════════════════════════════
           TAB: CHATS
           ══════════════════════════════════════ */}
        {activeMainTab === "chats" && (
          <>
            <ChannelSelector active={activeTab} unread={unreadCounts}
              onChange={key => { if (key !== activeTab) { activeTabRef.current = key; selectedConvRef.current = null; setActiveTab(key); setSelectedConv(null); } }} />
            <div className={"conversation-workbench" + (selectedConv ? " has-thread" : "")}>
              <div className="conversation-pane">
                <ConversationTools count={sortedConversations.length} loading={convLoading} refresh={fetchConversations}
                search={searchQuery} setSearch={setSearchQuery} sort={sortMode} setSort={setSortMode}
                stage={classFilter} setStage={setClassFilter} typology={typologyFilter} setTypology={setTypologyFilter} />
                {/* Conversation Items */}
                <div
                  className="mgr-conv-scroll"
                  style={{ flex: 1, overflowY: "auto", overflowX: "hidden" }}
                >
                  {convLoading ? (
                    <div style={{ padding: "12px" }}>
                      {[0, 1, 2, 3].map((i) => (
                        <div
                          key={i}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            padding: "12px",
                            gap: "10px",
                            borderBottom: "1px solid var(--border-primary)",
                          }}
                        >
                          <div
                            className="skeleton"
                            style={{
                              width: 38,
                              height: 38,
                              borderRadius: 10,
                              flexShrink: 0,
                            }}
                          />
                          <div style={{ flex: 1 }}>
                            <div
                              className="skeleton"
                              style={{
                                height: 12,
                                width: "60%",
                                marginBottom: 8,
                              }}
                            />
                            <div
                              className="skeleton"
                              style={{ height: 10, width: "80%" }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : sortedConversations.length === 0 ? (
                    <div
                      style={{
                        padding: "48px 20px",
                        textAlign: "center",
                        color: "var(--text-faint)",
                        fontSize: "13px",
                      }}
                    >
                      <div
                        style={{
                          fontSize: 32,
                          marginBottom: 10,
                          opacity: 0.3,
                        }}
                      >
                        ◇
                      </div>
                      {fetchError ? (
                        <span style={{ color: "#E2685F", fontSize: 12 }}>
                          Error: {fetchError}
                        </span>
                      ) : (
                        "Aucune discussion trouvée."
                      )}
                    </div>
                  ) : (
                    sortedConversations.map((conv) => {
                      const cls =
                        lookupBy(classifications, conv) || DEFAULT_STAGE;
                      const isSelected = selectedConv?.id === conv.id;
                      const isUnread = unreadConvIds.has(conv.id);
                      const insight = getInsight(conv);
                      const received = receivedCount(insight);
                      return (
                        <div
                          key={conv.id}
                          className="mgr-conv-row"
                          style={{
                            display: "flex",
                            alignItems: "center",
                            padding: "13px 16px",
                            borderBottom:
                              "1px solid var(--border-primary)",
                            cursor: "pointer",
                            transition: "all 0.15s ease",
                            minHeight: "70px",
                            backgroundColor: isSelected
                              ? "var(--bg-hover)"
                              : isUnread
                                ? "rgba(95, 191, 138, 0.07)"
                                : "transparent",
                            borderLeft: `3px solid ${
                              isUnread && !isSelected
                                ? "#5FBF8A"
                                : CLASSIFICATION_COLORS[cls]
                            }`,
                            animation: isUnread && !isSelected
                              ? "mgrNewMsgPulse 2.5s ease-in-out 3"
                              : undefined,
                          }}
                          role="button" tabIndex={0} aria-pressed={isSelected}
                      onKeyDown={(e) => {
                        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                          e.preventDefault();
                          handleSelectConv(conv);
                        }
                      }}
                      onClick={() => handleSelectConv(conv)}
                        >
                          <div
                            style={{
                              width: "38px",
                              height: "38px",
                              borderRadius: "10px",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              fontWeight: 700,
                              fontSize: "14px",
                              marginRight: "12px",
                              flexShrink: 0,
                              position: "relative",
                              background:
                                conv.participants?.[0]?.profilePicUrl
                                  ? "transparent"
                                  : `linear-gradient(135deg, ${CLASSIFICATION_COLORS[cls]}33, ${CLASSIFICATION_COLORS[cls]}11)`,
                              border: `2px solid ${CLASSIFICATION_COLORS[cls]}77`,
                              color: CLASSIFICATION_COLORS[cls],
                              overflow: "hidden",
                              padding: 0,
                            }}
                          >
                            {conv.participants?.[0]?.profilePicUrl ? (
                              <img
                                src={conv.participants[0].profilePicUrl}
                                alt={conv.participants[0].name}
                                loading="lazy"
                                decoding="async"
                                style={{
                                  width: "100%",
                                  height: "100%",
                                  objectFit: "cover",
                                  borderRadius: "50%",
                                }}
                                onError={(e) => {
                                  e.target.style.display = "none";
                                  if (e.target.nextSibling)
                                    e.target.nextSibling.style.display =
                                      "flex";
                                }}
                              />
                            ) : null}
                            <span
                              style={{
                                display:
                                  conv.participants?.[0]?.profilePicUrl
                                    ? "none"
                                    : "flex",
                                width: "100%",
                                height: "100%",
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                            >
                              {(
                                conv.participants?.[0]?.name || "?"
                              )[0].toUpperCase()}
                            </span>
                            <span
                              style={{
                                position: "absolute",
                                bottom: -3,
                                right: -3,
                                fontSize: 12,
                                filter:
                                  "drop-shadow(0 0 2px rgba(0,0,0,0.4))",
                              }}
                            >
                              <PlatformIcon
                                platform={activeTab}
                                size={13}
                              />
                            </span>
                          </div>
                          <div
                            style={{
                              flex: 1,
                              overflow: "hidden",
                              minWidth: 0,
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                gap: "8px",
                              }}
                            >
                              <strong
                                style={{
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                  flex: 1,
                                  fontSize: "13px",
                                  color: "var(--text-primary)",
                                  fontWeight:
                                    isUnread && !isSelected ? 800 : 600,
                                }}
                              >
                                {conv.participants
                                  ?.map((p) => p.name)
                                  .join(", ") || "Unknown"}
                              </strong>
                              {lookupBy(dossiers, conv)?.typologie && (
                                <span
                                  style={mgrChip("var(--accent)")}
                                  title="Typologie de la demande"
                                >
                                  {TYPOLOGY_LABELS[lookupBy(dossiers, conv).typologie]}
                                </span>
                              )}
                              {lookupBy(locks, conv) && (
                                <span
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: "3px",
                                    fontSize: "10px",
                                    fontWeight: 600,
                                    color: "var(--accent)",
                                    backgroundColor: "var(--accent)11",
                                    border: "1px solid var(--accent)33",
                                    borderRadius: "6px",
                                    padding: "1px 7px",
                                    whiteSpace: "nowrap",
                                  }}
                                  title={`Assigned to ${lookupBy(locks, conv).agentName}`}
                                >
                                  🔒{" "}
                                  {lookupBy(locks, conv).agentName?.split(" ")[0]}
                                </span>
                              )}
                              <span
                                title={CLASSIFICATION_LABELS[cls]}
                                style={{
                                  display: "inline-block",
                                  width: 8,
                                  height: 8,
                                  borderRadius: "50%",
                                  backgroundColor:
                                    CLASSIFICATION_COLORS[cls],
                                  flexShrink: 0,
                                  marginLeft: "auto",
                                  boxShadow: `0 0 4px ${CLASSIFICATION_COLORS[cls]}88`,
                                }}
                              />
                            </div>
                            <p
                              style={{
                                margin: "3px 0",
                                fontSize: "11px",
                                color: "var(--text-faint)",
                                whiteSpace: "nowrap",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                              }}
                            >
                              {conv.lastMessage?.text || "Aucun message"}
                            </p>
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: "6px",
                                marginTop: "2px",
                                minWidth: 0,
                              }}
                            >
                              <small
                                style={{
                                  fontSize: "10px",
                                  color: "var(--text-dim)",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {conversationTime(conv.lastMessage?.time)}
                              </small>
                              {insight && (
                                <span
                                  style={{
                                    marginLeft: "auto",
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: "5px",
                                    flexShrink: 0,
                                  }}
                                >
                                  {insight.maturity?.awaitingReply && (
                                    <AwaitingReplyBadge compact />
                                  )}
                                  {insight.needsQualification && (
                                    <span
                                      title="Motif ou frein principal non renseigné"
                                      style={{
                                        fontSize: "9px",
                                        fontWeight: 700,
                                        color: "var(--danger)",
                                        border:
                                          "1px solid var(--danger)",
                                        borderRadius: "4px",
                                        padding: "1px 4px",
                                        whiteSpace: "nowrap",
                                      }}
                                    >
                                      À qualifier
                                    </span>
                                  )}
                                  <span
                                    title="Messages reçus du prospect"
                                    style={{
                                      fontSize: "10px",
                                      fontWeight: 600,
                                      color: "var(--text-faint)",
                                      whiteSpace: "nowrap",
                                    }}
                                  >
                                    {receivedLabel(received)}
                                  </span>
                                  <MaturityChip
                                    maturity={insight.maturity}
                                    compact
                                  />
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="thread-pane">
                {selectedConv ? (
                  <>
                    <div className="thread-heading">
                      <button type="button" className="back-to-list" onClick={() => setSelectedConv(null)}><ArrowLeft size={16} /> Discussions</button>
                      <div className="manager-thread-actions">
                        {selectedConv.participants?.[0]?.profilePicUrl && (
                          <img
                            src={
                              selectedConv.participants[0].profilePicUrl
                            }
                            alt={selectedConv.participants[0].name}
                            style={{
                              width: 36,
                              height: 36,
                              borderRadius: "50%",
                              objectFit: "cover",
                              flexShrink: 0,
                              border:
                                "2px solid var(--border-primary)",
                            }}
                            onError={(e) => {
                              e.target.style.display = "none";
                            }}
                          />
                        )}
                        <h3
                          style={{
                            margin: 0,
                            fontSize: "14px",
                            fontWeight: 700,
                            color: "var(--text-primary)",
                          }}
                        >
                          {selectedConv.participants
                            ?.map((p) => p.name)
                            .join(", ") || "Conversation"}
                        </h3>
                        <span
                          style={{
                            fontSize: "9px",
                            color: "var(--accent)",
                            fontWeight: 700,
                            textTransform: "uppercase",
                            letterSpacing: "1.2px",
                            padding: "3px 10px",
                            borderRadius: "4px",
                            backgroundColor: "var(--accent-bg)",
                            border:
                              "1px solid var(--accent-border)",
                          }}
                        >
                          {activeTab.charAt(0).toUpperCase() +
                            activeTab.slice(1)}
                        </span>
                        <ThreadFields stage={lookupBy(classifications, selectedConv) || DEFAULT_STAGE}
                          typology={lookupBy(dossiers, selectedConv)?.typologie}
                          onChange={patch => updateClassification(selectedConv.id, patch).catch(() => {})} />
                        {lookupBy(dossiers, selectedConv)?.isPriority && (
                          <span style={mgrChip("#E3A63C")} title="Dossier prioritaire">
                            ★ Prioritaire
                          </span>
                        )}
                        {lookupBy(appointments, selectedConv) && (
                          <span style={mgrChip("#A98BD6")} title="Rendez-vous fixé">
                            <CalendarDays size={13} />{" "}
                            {new Date(lookupBy(appointments, selectedConv)).toLocaleString("fr-FR", {
                              day: "numeric",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        )}
                        <button
                          className="mgr-filter-pill"
                          style={{
                            ...mgrChip(dossierOpen ? "var(--accent)" : "var(--text-muted)"),
                            cursor: "pointer",
                          }}
                          title="Dossier client : typologie, PAX, facture, priorité, RDV"
                          onClick={() => setDossierOpen((v) => !v)}
                        >
                          <FolderOpen size={14} /> Dossier
                        </button>
                        <button
                          className="mgr-delete-btn"
                          style={{
                            marginLeft: "auto",
                            border:
                              "1px solid var(--border-primary)",
                            borderRadius: "7px",
                            background: "transparent",
                            color: "var(--text-faint)",
                            cursor: "pointer",
                            fontSize: "14px",
                            width: "32px",
                            height: "32px",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            transition: "all 0.2s ease",
                            flexShrink: 0,
                          }}
                          title="Delete this conversation"
                          onClick={async () => {
                            if (
                              !window.confirm(
                                "Delete this conversation and all its messages? This cannot be undone.",
                              )
                            )
                              return;
                            try {
                              await axios.delete(
                                "/api/conversations",
                                {
                                  headers: {
                                    Authorization: `Bearer ${user?.token}`,
                                  },
                                  data: {
                                    conversationId: selectedConv.id,
                                    platform: activeTab,
                                  },
                                },
                              );
                              queryClient.setQueryData(
                                conversationKey(activeTab, user?._id),
                                (prev = []) =>
                                  (prev || []).filter(
                                    (c) =>
                                      c.id !== selectedConv.id,
                                  ),
                              );
                              setSelectedConv(null);
                            } catch (err) {
                              alert(
                                err.response?.data?.message ||
                                  "Failed to delete conversation",
                              );
                            }
                          }}
                        >
                          🗑
                        </button>
                      </div>

                      {/* Lead qualification: maturity, counts, frein */}
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          flexWrap: "wrap",
                          gap: "8px 12px",
                          marginTop: "10px",
                          minWidth: 0,
                        }}
                      >
                        <MaturityChip maturity={selectedInsight?.maturity} showReason />
                        {selectedInsight && (
                          <span
                            style={{
                              fontSize: "11px",
                              color: "var(--text-faint)",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {receivedLabel(receivedCount(selectedInsight))}
                            {" · "}
                            {Number(selectedInsight.messagesOut) || 0}{" "}
                            {Number(selectedInsight.messagesOut) > 1
                              ? "envoyés"
                              : "envoyé"}
                          </span>
                        )}
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "6px",
                            minWidth: 0,
                          }}
                        >
                          <span
                            title={freinAuthorTitle(selectedInsight?.frein)}
                            style={{
                              fontSize: "11px",
                              fontWeight: 600,
                              color: "var(--text-faint)",
                              whiteSpace: "nowrap",
                            }}
                          >
                            Motif / frein :
                          </span>
                          <FreinSelector
                            key={`${activeTab}:${selectedConv.id}`}
                            value={selectedInsight?.frein || null}
                            required={Boolean(
                              selectedInsight?.needsQualification,
                            )}
                            onSave={(code, note) =>
                              saveFrein(selectedConv, code, note)
                            }
                            compact
                          />
                          <CommentField
                            key={`comment:${activeTab}:${selectedConv.id}`}
                            value={lookupBy(dossiers, selectedConv)?.comment || ""}
                            onSave={(comment) =>
                              updateClassification(selectedConv.id, { comment })
                            }
                            compact
                          />
                        </div>
                      </div>
                    </div>

                    {/* Dossier client: typologie, PAX, facture, priorité, RDV */}
                    {dossierOpen && (
                      <DossierPanel
                        key={`${activeTab}:${selectedConv.id}`}
                        dossier={lookupBy(dossiers, selectedConv)}
                        onSave={(patch) =>
                          updateClassification(selectedConv.id, patch)
                        }
                        platform={activeTab}
                        customerId={
                          activeTab === "email"
                            ? selectedConv.email ||
                              selectedConv.participants?.[0]?.email ||
                              selectedConv.id
                            : selectedConv.participants?.[0]?.id || selectedConv.id
                        }
                        canEdit
                      />
                    )}

                    {/* Messages */}
                    <div
                      className="mgr-msg-scroll"
                      style={{
                        flex: 1,
                        overflowY: "auto",
                        padding: "20px 24px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "8px",
                      }}
                    >
                      <ThreadStatus conversation={selectedConv} platform={activeTab} failed={historyFailed}
                        onRetry={() => handleSelectConv({ ...selectedConv, _historyAt: 0 })} />
                      {selectedConv._hasMoreMessages &&
                        activeTab !== "email" && (
                          <button
                            className="mgr-load-older"
                            style={{
                              alignSelf: "center",
                              padding: "6px 16px",
                              borderRadius: "8px",
                              border: "1px solid var(--border-primary)",
                              backgroundColor: "var(--bg-card)",
                              color: "var(--text-faint)",
                              cursor: "pointer",
                              fontSize: "11px",
                              fontWeight: 600,
                              fontFamily: "'Hanken Grotesk', sans-serif",
                              transition: "all 0.2s ease",
                              flexShrink: 0,
                              marginBottom: "4px",
                            }}
                            onClick={loadOlderMessages}
                            disabled={loadingOlder}
                          >
                            {loadingOlder
                              ? "Loading…"
                              : "↑ Load older messages"}
                          </button>
                        )}
                      {selectedConv.messages?.map((msg, idx) => {
                        const isEmail = activeTab === "email";
                        const otherParticipant = selectedConv.participants?.[0];
                        const isOutgoing =
                          msg.direction === "outgoing" ||
                          msg.direction === "outbound" ||
                          msg.from === "You" ||
                          msg.from === "Page" ||
                          msg.from === "Agent" ||
                          (msg.from && msg.from.toLowerCase() === "page") ||
                          (otherParticipant?.id &&
                            msg.fromId &&
                            msg.fromId !== otherParticipant.id &&
                            msg.direction !== "incoming");
                        const isOther = !isOutgoing;
                        return (
                          <div
                            key={msg.id || idx}
                            style={{
                              ...(isEmail
                                ? {
                                    width: "100%",
                                    padding: "18px 22px",
                                    borderRadius: "10px",
                                    fontSize: "13px",
                                    border:
                                      "1px solid var(--border-primary)",
                                    wordWrap: "break-word",
                                    lineHeight: 1.6,
                                  }
                                : {
                                    maxWidth: "68%",
                                    padding: "10px 16px",
                                    borderRadius: "14px",
                                    fontSize: "13px",
                                    wordWrap: "break-word",
                                    lineHeight: 1.55,
                                  }),
                              alignSelf: isEmail
                                ? "stretch"
                                : isOther
                                  ? "flex-start"
                                  : "flex-end",
                              backgroundColor: isEmail
                                ? "var(--bg-elevated)"
                                : isOther
                                  ? "var(--msg-received-bg)"
                                  : "var(--accent)",
                              color: isEmail
                                ? "var(--text-primary)"
                                : isOther
                                  ? "var(--msg-received-color)"
                                  : "var(--bg-primary)",
                              opacity: msg.sending ? 0.5 : 1,
                            }}
                          >
                            <small
                              style={{
                                fontSize: "10px",
                                color: "inherit",
                                opacity: 0.65,
                                fontWeight: 700,
                                textTransform: "uppercase",
                                letterSpacing: "0.6px",
                                display: "block",
                                marginBottom: "2px",
                                fontFamily: "'Space Grotesk', sans-serif",
                              }}
                            >
                              {msg.from}
                            </small>
                            {/* Ad / post / story the customer is replying to */}
                            {msg.context && (
                              <a
                                href={msg.context.url || undefined}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: "10px",
                                  padding: "8px 10px",
                                  margin: "4px 0 8px",
                                  borderRadius: "8px",
                                  backgroundColor: "rgba(0,0,0,0.14)",
                                  border:
                                    "1.5px dashed rgba(140,140,150,0.5)",
                                  textDecoration: "none",
                                  color: "inherit",
                                  maxWidth: "100%",
                                  cursor: msg.context.url
                                    ? "pointer"
                                    : "default",
                                }}
                                onClick={(e) => {
                                  if (!msg.context.url) e.preventDefault();
                                }}
                              >
                                {msg.context.photoUrl && (
                                  <img
                                    src={msg.context.photoUrl}
                                    alt=""
                                    loading="lazy"
                                    style={{
                                      width: 44,
                                      height: 44,
                                      borderRadius: 8,
                                      objectFit: "cover",
                                      flexShrink: 0,
                                    }}
                                    onError={(e) => {
                                      e.target.style.display = "none";
                                    }}
                                  />
                                )}
                                <div style={{ minWidth: 0 }}>
                                  <div
                                    style={{
                                      fontSize: 9,
                                      fontWeight: 700,
                                      textTransform: "uppercase",
                                      letterSpacing: "1.2px",
                                      opacity: 0.75,
                                      marginBottom: 2,
                                      fontFamily:
                                        "'Space Grotesk', sans-serif",
                                    }}
                                  >
                                    {CONTEXT_KIND_LABELS[
                                      msg.context.kind
                                    ] || "In reply to"}
                                  </div>
                                  {msg.context.title && (
                                    <div
                                      style={{
                                        fontSize: 12,
                                        fontWeight: 700,
                                        overflow: "hidden",
                                        textOverflow: "ellipsis",
                                        whiteSpace: "nowrap",
                                      }}
                                    >
                                      {msg.context.title}
                                    </div>
                                  )}
                                  {msg.context.body && (
                                    <div
                                      style={{
                                        fontSize: 11,
                                        opacity: 0.8,
                                        overflow: "hidden",
                                        textOverflow: "ellipsis",
                                        whiteSpace: "nowrap",
                                      }}
                                    >
                                      {msg.context.body}
                                    </div>
                                  )}
                                </div>
                              </a>
                            )}
                            {isEmail && msg.subject && (
                              <p
                                style={{
                                  margin: "6px 0 10px",
                                  fontWeight: 700,
                                  fontSize: 14,
                                  color: "var(--accent)",
                                }}
                              >
                                {msg.subject}
                              </p>
                            )}
                            {msg.html && isEmail ? (
                              <EmailBody
                                html={msg.html}
                                className="mgr-email-render"
                                style={{
                                  margin: "8px 0",
                                  overflow: "auto",
                                  maxHeight: 600,
                                }}
                              />
                            ) : (
                              msg.text && (
                                <p
                                  style={{
                                    margin: "4px 0",
                                    whiteSpace: "pre-wrap",
                                  }}
                                >
                                  {msg.text}
                                </p>
                              )
                            )}
                            {/* Attachments */}
                            {msg.attachments &&
                              msg.attachments.length > 0 && (
                                <div style={{ marginTop: 8 }}>
                                  {msg.attachments.map(
                                    (att, attIdx) => {
                                      const mimeType =
                                        att.mime_type ||
                                        att.contentType ||
                                        att.mimeType ||
                                        "";
                                      const attType = att.type || "";
                                      const imageUrl =
                                        resolveAttachmentUrl(
                                          att.image_data?.url ||
                                            att.url ||
                                            att.file_url ||
                                            "",
                                          user?.token,
                                        );
                                      if (
                                        attType === "image" ||
                                        attType === "sticker" ||
                                        mimeType.startsWith(
                                          "image",
                                        ) ||
                                        att.image_data
                                      ) {
                                        return (
                                          <img
                                            key={attIdx}
                                            src={imageUrl}
                                            alt="attachment"
                                            style={{
                                              maxWidth: "100%",
                                              maxHeight: 300,
                                              borderRadius: 10,
                                              marginTop: 6,
                                              cursor: "pointer",
                                            }}
                                            onClick={() =>
                                              window.open(
                                                imageUrl,
                                                "_blank",
                                              )
                                            }
                                          />
                                        );
                                      }
                                      if (
                                        attType === "video" ||
                                        mimeType.startsWith(
                                          "video",
                                        ) ||
                                        att.video_data
                                      ) {
                                        return (
                                          <video
                                            key={attIdx}
                                            src={resolveAttachmentUrl(
                                              att.video_data
                                                ?.url ||
                                                att.url ||
                                                "",
                                              user?.token,
                                            )}
                                            controls
                                            style={{
                                              maxWidth: "100%",
                                              maxHeight: 300,
                                              borderRadius: 10,
                                              marginTop: 6,
                                            }}
                                          />
                                        );
                                      }
                                      if (
                                        attType === "audio" ||
                                        mimeType.startsWith(
                                          "audio",
                                        )
                                      ) {
                                        return (
                                          <audio
                                            key={attIdx}
                                            src={resolveAttachmentUrl(
                                              att.url ||
                                                att.file_url ||
                                                "",
                                              user?.token,
                                            )}
                                            controls
                                            style={{
                                              marginTop: 6,
                                              width: "100%",
                                            }}
                                          />
                                        );
                                      }
                                      return (
                                        <a
                                          key={attIdx}
                                          href={
                                            resolveAttachmentUrl(
                                              att.url ||
                                                att.file_url ||
                                                "",
                                              user?.token,
                                            ) || "#"
                                          }
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          style={{
                                            display:
                                              "inline-flex",
                                            alignItems: "center",
                                            gap: 5,
                                            marginTop: 6,
                                            color:
                                              "var(--accent)",
                                            textDecoration:
                                              "none",
                                            fontSize: 12,
                                            padding: "5px 10px",
                                            borderRadius: 6,
                                            backgroundColor:
                                              "var(--accent-bg)",
                                            border:
                                              "1px solid var(--accent-border)",
                                          }}
                                        >
                                          📎{" "}
                                          {att.name ||
                                            att.filename ||
                                            "file"}
                                        </a>
                                      );
                                    },
                                  )}
                                </div>
                              )}
                            {!msg.text &&
                              (!msg.attachments ||
                                msg.attachments.length === 0) && (
                                <p
                                  style={{
                                    margin: "4px 0",
                                    whiteSpace: "pre-wrap",
                                  }}
                                >
                                  [Empty message]
                                </p>
                              )}
                            <small
                              style={{
                                fontSize: "9px",
                                color: "inherit",
                                opacity: 0.55,
                                marginTop: "5px",
                                display: "block",
                                fontFamily: "'Space Grotesk', sans-serif",
                                fontVariantNumeric: "tabular-nums",
                              }}
                            >
                              {new Date(msg.time).toLocaleString()}
                            </small>
                          </div>
                        );
                      })}
                      <div ref={messagesEndRef} />
                    </div>

                    {/* Read-only observation bar */}
                    <div
                      style={{
                        display: "flex",
                        padding: "12px 20px",
                        borderTop: "1px solid var(--border-primary)",
                        backgroundColor: "var(--bg-secondary)",
                        gap: "8px",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <span
                        style={{
                          fontSize: "12px",
                          color: "var(--text-faint)",
                          fontWeight: 600,
                          display: "flex",
                          alignItems: "center",
                          gap: "6px",
                        }}
                      >
                        👁️ Read-only view — monitoring conversations
                        {lookupBy(locks, selectedConv) && (
                          <span
                            style={{
                              fontSize: "10px",
                              color: "var(--accent)",
                              backgroundColor: "var(--accent-bg)",
                              border: "1px solid var(--accent-border)",
                              borderRadius: "4px",
                              padding: "2px 8px",
                              fontWeight: 700,
                            }}
                          >
                            🔒 Assigned to {lookupBy(locks, selectedConv).agentName}
                          </span>
                        )}
                      </span>
                    </div>
                  </>
                ) : (
                  <EmptyThread />
                )}
              </div>
            </div>
          </>
        )}

        {/* ══════════════════════════════════════
           TAB: ANALYTICS
           ══════════════════════════════════════ */}
        {activeMainTab === "analytics" && (
          <div
            style={{
              flex: 1,
              overflowY: "auto",
              padding: "28px 32px",
            }}
          >
            {/* Range Selector */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: 20,
              }}
            >
              <h2
                style={{
                  margin: 0,
                  fontFamily: "'Fraunces', Georgia, serif",
                  fontSize: "18px",
                  fontWeight: 700,
                  color: "var(--text-primary)",
                }}
              >
                Vue d’ensemble
              </h2>
              <div
                style={{ display: "flex", alignItems: "center", gap: 10 }}
              >
              <Link className="ui-button" to="/rapports">Rapports de l’agence</Link>
              <ProspectExport range={analyticsRange} />
              <div className="range-tabs">
                {[1, 7, 30].map((r) => (
                  <button
                    key={r}
                    className={`range-tab${analyticsRange === r ? " active" : ""}`}
                    onClick={() => setAnalyticsRange(r)}
                  >
                    {r === 1 ? "Aujourd’hui" : r + " jours"}
                  </button>
                ))}
              </div>
              </div>
            </div>

            {analyticsLoading ? (
              <div className="analytics-grid">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="analytics-card">
                    <div
                      className="skeleton"
                      style={{
                        height: 12,
                        width: "50%",
                        marginBottom: 10,
                      }}
                    />
                    <div
                      className="skeleton"
                      style={{ height: 28, width: "40%" }}
                    />
                  </div>
                ))}
              </div>
            ) : (
              <>
                {/* KPI Cards */}
                <div className="analytics-grid">
                  <div className="analytics-card">
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <TrendingUp
                        size={16}
                        style={{ color: "#E8833A" }}
                      />
                      <div className="analytics-card-label">
                        Total ({analyticsRange} j)
                      </div>
                    </div>
                    <div
                      className="analytics-card-value"
                      style={{ color: "#E8833A" }}
                    >
                      {analytics?.totalInRange ?? "—"}
                    </div>
                    <div className="analytics-card-sub">
                      conversations
                    </div>
                  </div>
                  <div className="analytics-card">
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <Clock
                        size={16}
                        style={{ color: "#5FBF8A" }}
                      />
                      <div className="analytics-card-label">
                        Aujourd’hui
                      </div>
                    </div>
                    <div
                      className="analytics-card-value"
                      style={{ color: "#5FBF8A" }}
                    >
                      {analytics?.todayCount ?? "—"}
                    </div>
                    <div className="analytics-card-sub">
                      clients ayant écrit aujourd’hui
                    </div>
                  </div>
                  <div className="analytics-card">
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <CheckCircle2
                        size={16}
                        style={{ color: "#5B9BD9" }}
                      />
                      <div className="analytics-card-label">
                        This Week
                      </div>
                    </div>
                    <div
                      className="analytics-card-value"
                      style={{ color: "#5B9BD9" }}
                    >
                      {analytics?.weekCount ?? "—"}
                    </div>
                    <div className="analytics-card-sub">
                      7 derniers jours
                    </div>
                  </div>
                  <div className="analytics-card">
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <Activity
                        size={16}
                        style={{ color: "#E3A63C" }}
                      />
                      <div className="analytics-card-label">
                        Active Agents
                      </div>
                    </div>
                    <div
                      className="analytics-card-value"
                      style={{ color: "#E3A63C" }}
                    >
                      {analytics?.activeAgentCount ?? "—"}
                    </div>
                    <div className="analytics-card-sub">
                      agents working
                    </div>
                  </div>
                </div>

                <React.Suspense fallback={<p className="route-loading" role="status">Chargement des graphiques…</p>}>
                  <AnalyticsCharts analytics={analytics} colors={CHART_COLORS} />
                </React.Suspense>

                {/* Agent Ranking */}
                <div
                  className="chart-card"
                  style={{ marginTop: 16 }}
                >
                  <div className="chart-card-title">
                    🏆 Agent Ranking — Most Replies
                  </div>
                  {agentStats.length === 0 ? (
                    <div
                      style={{
                        textAlign: "center",
                        padding: "28px 0",
                        color: "var(--text-faint)",
                        fontSize: 13,
                      }}
                    >
                      No reply data yet
                    </div>
                  ) : (
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 10,
                        padding: "8px 0",
                      }}
                    >
                      {agentStats.map((agent, idx) => {
                        const max = agentStats[0]?.replies || 1;
                        const pct = Math.round(
                          (agent.replies / max) * 100,
                        );
                        const medal =
                          idx === 0
                            ? "🥇"
                            : idx === 1
                              ? "🥈"
                              : idx === 2
                                ? "🥉"
                                : `${idx + 1}.`;
                        return (
                          <div
                            key={agent.agentId || idx}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 10,
                            }}
                          >
                            <span
                              style={{
                                width: 28,
                                fontSize: 16,
                                flexShrink: 0,
                                textAlign: "center",
                              }}
                            >
                              {medal}
                            </span>
                            <div
                              style={{ flex: 1, minWidth: 0 }}
                            >
                              <div
                                style={{
                                  display: "flex",
                                  justifyContent:
                                    "space-between",
                                  marginBottom: 4,
                                }}
                              >
                                <span
                                  style={{
                                    fontSize: 13,
                                    fontWeight: 600,
                                    color:
                                      "var(--text-primary)",
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  {agent.name}
                                </span>
                                <span
                                  style={{
                                    fontSize: 13,
                                    color:
                                      CHART_COLORS[
                                        idx %
                                          CHART_COLORS.length
                                      ],
                                    fontWeight: 700,
                                    marginLeft: 8,
                                    flexShrink: 0,
                                  }}
                                >
                                  {agent.replies} replies
                                </span>
                              </div>
                              <div
                                style={{
                                  height: 6,
                                  borderRadius: 3,
                                  background:
                                    "var(--bg-hover)",
                                  overflow: "hidden",
                                }}
                              >
                                <div
                                  style={{
                                    height: "100%",
                                    borderRadius: 3,
                                    width: `${pct}%`,
                                    background:
                                      CHART_COLORS[
                                        idx %
                                          CHART_COLORS.length
                                      ],
                                    transition:
                                      "width 0.4s ease",
                                  }}
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* RDV agenda */}
                <AppointmentsPanel
                  data={appointmentStats}
                  rangeLabel={` (${analyticsRange}j)`}
                />

                {/* Ad / post attribution */}
                <AdAttribution
                  ads={adAttribution}
                  rangeLabel={` in the last ${analyticsRange} day${analyticsRange > 1 ? "s" : ""}`}
                />
              </>
            )}
          </div>
        )}

        {/* ══════════════════════════════════════
           TAB: AGENT ACTIVITY
           ══════════════════════════════════════ */}
        {activeMainTab === "agents" && (
          <div
            style={{
              flex: 1,
              overflowY: "auto",
              padding: "28px 32px",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: 20,
              }}
            >
              <h2
                style={{
                  margin: 0,
                  fontFamily: "'Fraunces', Georgia, serif",
                  fontSize: "18px",
                  fontWeight: 700,
                  color: "var(--text-primary)",
                }}
              >
                Active Agent Assignments
              </h2>
              <button
                onClick={fetchAgentLocks}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "8px 16px",
                  borderRadius: "8px",
                  border: "1px solid var(--border-primary)",
                  backgroundColor: "transparent",
                  color: "var(--text-secondary)",
                  cursor: "pointer",
                  fontSize: 12,
                  fontWeight: 600,
                  fontFamily: "'Hanken Grotesk', sans-serif",
                  transition: "all 0.2s ease",
                }}
              >
                <RefreshCw size={14} /> Refresh
              </button>
            </div>

            <div
              style={{
                backgroundColor: "var(--bg-secondary)",
                border: "1px solid var(--border-primary)",
                borderRadius: "12px",
                padding: "24px",
              }}
            >
              {agentLocksLoading ? (
                <div
                  style={{
                    padding: "32px",
                    textAlign: "center",
                    color: "var(--text-faint)",
                    fontSize: "14px",
                  }}
                >
                  Loading assignments…
                </div>
              ) : agentLocks.length === 0 ? (
                <div
                  style={{
                    padding: "48px 20px",
                    textAlign: "center",
                    color: "var(--text-faint)",
                    fontSize: "14px",
                  }}
                >
                  <div
                    style={{
                      fontSize: 40,
                      marginBottom: 12,
                      opacity: 0.3,
                    }}
                  >
                    ✓
                  </div>
                  No active assignments — all conversations are open.
                </div>
              ) : (
                <div style={{ overflowX: "auto" }}>
                  <table
                    style={{
                      width: "100%",
                      borderCollapse: "collapse",
                      fontSize: "13px",
                    }}
                  >
                    <thead>
                      <tr>
                        {[
                          "Platform",
                          "Conversation",
                          "Agent",
                          "Assigned Since",
                          "Action",
                        ].map((h) => (
                          <th
                            key={h}
                            style={{
                              textAlign:
                                h === "Action" ? "center" : "left",
                              padding: "10px 14px",
                              borderBottom:
                                "2px solid var(--border-primary)",
                              color: "var(--text-dim)",
                              fontWeight: 700,
                              fontSize: "11px",
                              textTransform: "uppercase",
                              letterSpacing: "0.5px",
                            }}
                          >
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {agentLockPaging.pageRows.map((lock, i) => (
                        <tr
                          key={lock.conversationId + lock.platform}
                          style={{
                            backgroundColor:
                              i % 2 === 0
                                ? "transparent"
                                : "var(--bg-hover)",
                            animation: `mgrFadeUp 0.3s ease-out ${i * 0.05}s both`,
                          }}
                        >
                          <td
                            style={{
                              padding: "12px 14px",
                              borderBottom:
                                "1px solid var(--border-primary)",
                              verticalAlign: "middle",
                            }}
                          >
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "4px",
                                fontSize: "12px",
                                fontWeight: 600,
                              }}
                            >
                              <PlatformIcon
                                platform={lock.platform}
                                size={20}
                              />{" "}
                              {lock.platform
                                .charAt(0)
                                .toUpperCase() +
                                lock.platform.slice(1)}
                            </span>
                          </td>
                          <td
                            style={{
                              padding: "12px 14px",
                              borderBottom:
                                "1px solid var(--border-primary)",
                              verticalAlign: "middle",
                            }}
                          >
                            <code
                              style={{
                                fontSize: "11px",
                                fontFamily: "monospace",
                                backgroundColor:
                                  "var(--bg-hover)",
                                padding: "3px 8px",
                                borderRadius: "4px",
                                color: "var(--text-faint)",
                              }}
                            >
                              {lock.conversationId.length > 24
                                ? lock.conversationId.slice(
                                    0,
                                    24,
                                  ) + "…"
                                : lock.conversationId}
                            </code>
                          </td>
                          <td
                            style={{
                              padding: "12px 14px",
                              borderBottom:
                                "1px solid var(--border-primary)",
                              verticalAlign: "middle",
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: "10px",
                              }}
                            >
                              <div
                                style={{
                                  width: "32px",
                                  height: "32px",
                                  borderRadius: "8px",
                                  backgroundColor:
                                    "var(--accent)22",
                                  border:
                                    "2px solid var(--accent)44",
                                  color: "var(--accent)",
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  fontWeight: 700,
                                  fontSize: "12px",
                                  flexShrink: 0,
                                }}
                              >
                                {(
                                  lock.agentName || "?"
                                )[0].toUpperCase()}
                              </div>
                              <div>
                                <div
                                  style={{
                                    fontWeight: 600,
                                    fontSize: "13px",
                                    color:
                                      "var(--text-primary)",
                                  }}
                                >
                                  {lock.agentName}
                                </div>
                                <div
                                  style={{
                                    fontSize: "11px",
                                    color:
                                      "var(--text-faint)",
                                  }}
                                >
                                  {lock.agentEmail}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td
                            style={{
                              padding: "12px 14px",
                              borderBottom:
                                "1px solid var(--border-primary)",
                              verticalAlign: "middle",
                              color: "var(--text-primary)",
                            }}
                          >
                            {new Date(
                              lock.lockedAt,
                            ).toLocaleString()}
                          </td>
                          <td
                            style={{
                              padding: "12px 14px",
                              borderBottom:
                                "1px solid var(--border-primary)",
                              textAlign: "center",
                              verticalAlign: "middle",
                            }}
                          >
                            <button
                              className="mgr-unlock-btn"
                              style={{
                                padding: "6px 14px",
                                borderRadius: "7px",
                                border: "none",
                                backgroundColor:
                                  "var(--accent)",
                                color: "var(--bg-primary)",
                                cursor: "pointer",
                                fontSize: "12px",
                                fontWeight: 600,
                                fontFamily:
                                  "'Hanken Grotesk', sans-serif",
                                transition: "all 0.2s ease",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "5px",
                              }}
                              onClick={() =>
                                handleUnlock(
                                  lock.conversationId,
                                  lock.platform,
                                )
                              }
                            >
                              <Unlock size={13} /> Unlock
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <TablePager paging={agentLockPaging} label="Pages des affectations" />
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
};

export default ManagerDashboard;
