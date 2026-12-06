"use client";

/**
 * La messagerie Yessal — chef d'orchestre, en plein écran façon Discord
 * (maquette validée le 2026-10-29).
 *
 *   ┌ canaux / salons / directs ┬ fil de la conversation ┬ membres ┐
 *
 * Ce fichier ne garde que l'ÉTAT et le TEMPS RÉEL ; le rendu vit dans
 * `ChatSidebar`, `MessageThread`, `Composer`, `ConversationInfo`,
 * `ChannelCards` et `SidePanels`.
 *
 * ── Le temps réel, canal par canal ──────────────────────────────────────────
 *
 *   private-user.{moi}     new-invitation · chat-updated (salons et directs)
 *   private-kourel         chat-updated des canaux du Kourel (un seul envoi pour tous)
 *   private-chat.{fil}     new-message · message-edited · message-reaction · message-deleted · chat-read
 *   presence-chat.{fil}    qui a le fil ouvert · client-typing
 *
 * ── L'envoi optimiste ───────────────────────────────────────────────────────
 *
 * La bulle part dans le fil AVANT la réponse du serveur, marquée « en cours ».
 * Sur une connexion de Dakar, c'est ce qui évite le double envoi.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import Pusher from "pusher-js";
import { toast } from "sonner";
import { ArrowLeft, Ban, BellOff, PanelRight, Search, X } from "lucide-react";
import { useConfirm } from "@/components/vireo/ConfirmDialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  addChatMembers,
  createChat,
  createInvitation,
  deleteMessage,
  editMessage,
  getArchivedChats,
  getAudienceOptions,
  getChatMembers,
  getChats,
  getInvitations,
  getMessagesPage,
  getMessagingPreferences,
  getPilotageConfig,
  getPusherAuthSignature,
  leaveChat,
  deleteChat,
  clearChat,
  markChatAsRead,
  pinMessage,
  removeChatMember,
  respondToInvitation,
  searchMembers,
  searchMessages,
  renewChatSession,
  sendChatMessage,
  setChannelAuthor,
  setChatModerator,
  toggleChatMute,
  toggleMessageReaction,
  updateMessagingPreferences,
  updatePilotageConfig,
  type ChatInviteMode,
} from "@/app/actions/comms";
import { blockUser, getBlocks, getChatReports, resolveChatReport, unblockUser } from "@/app/actions/moderation";
import {
  BLOCK_EFFECT,
  isBlockable,
  TERMS_REQUIRED,
  type Report,
  type SalonReportAction,
} from "@/lib/moderation";
import { chatIcon } from "./ChannelIcons";
import { ChannelSettings } from "./ChannelSettings";
import { ChatSidebar, type SidebarPanel } from "./ChatSidebar";
import { Composer } from "./Composer";
import { apercuVideo, envoyerFichier } from "./envoi-fichier";
import { ConversationInfo } from "./ConversationInfo";
import { MemberPicker } from "./MemberPicker";
import { MessageThread } from "./MessageThread";
import { ReportMessageDialog } from "./ReportMessageDialog";
import { TermsDialog } from "./TermsDialog";
import { InvitesPanel, PilotagePanel, SearchPanel, SettingsPanel } from "./SidePanels";
import { formatTime, initials, roleLabel } from "./format";
import type {
  ChatInvitationRow,
  ChatMember,
  ChatRow,
  ChatUpdatedEvent,
  DaaraOption,
  DirectorySearchUser,
  MessageRow,
  MessagingPreferences,
  PilotageConfig,
  PresenceMember,
  Reaction,
} from "./types";

const PUSHER_KEY = process.env.NEXT_PUBLIC_PUSHER_KEY || "bea7b0eb7536983d2be8";
const PUSHER_CLUSTER = process.env.NEXT_PUBLIC_PUSHER_CLUSTER || "eu";

/** On renvoie « écrit » au plus toutes les 3 s, et on l'éteint après 2,5 s de silence. */
const TYPING_THROTTLE_MS = 3000;
const TYPING_IDLE_MS = 2500;
/** Un « écrit… » reçu s'efface seul s'il n'est pas renouvelé (onglet fermé, réseau coupé). */
const TYPING_EXPIRE_MS = 6000;

const CHEF_MODES: { value: ChatInviteMode; label: string }[] = [
  { value: "manual", label: "Choisir des membres manuellement" },
  { value: "daara_all", label: "Tout le Daara (membres, coordinateur, collecteurs)" },
  { value: "daara_members", label: "Membres du Daara uniquement" },
  { value: "daara_collectors", label: "Collecteurs du Daara" },
  { value: "daara_chefs", label: "Coordinateurs du Daara (votre Daara)" },
];

const ADMIN_MODES: { value: ChatInviteMode; label: string }[] = [
  { value: "manual", label: "Choisir des personnes manuellement" },
  { value: "daara_all", label: "Un Daara entier (tous rôles communautaires)" },
  { value: "daara_members", label: "Membres d'un Daara" },
  { value: "daara_collectors", label: "Collecteurs d'un Daara" },
  { value: "daara_chefs", label: "Coordinateurs d'un Daara" },
  { value: "global_chefs", label: "Tous les coordinateurs de Daara (plateforme)" },
  { value: "global_collectors", label: "Tous les collecteurs (plateforme)" },
  /* Les membres SUIVENT le titre : qui le reçoit entre, qui le perd sort. */
  { value: "by_title" as ChatInviteMode, label: "Les porteurs d'un titre (suit le titre)" },
];

function needsPresetDaara(mode: ChatInviteMode) {
  return mode === "daara_all" || mode === "daara_members" || mode === "daara_collectors" || mode === "daara_chefs";
}

/** Les canaux du Kourel restent en tête ; le reste suit l'activité. */
function sortChats(rows: ChatRow[]) {
  const at = (c: ChatRow) => new Date(c.last_message?.sent_at || c.last_activity_at || 0).getTime();
  return [...rows].sort((a, b) => at(b) - at(a));
}

function fileKind(file: File): MessageRow["file_kind"] {
  if (file.type.startsWith("image/")) return "image";
  if (file.type.startsWith("audio/")) return "audio";
  if (file.type.startsWith("video/")) return "video";
  return "document";
}

type PresenceMembers = { each: (fn: (m: { id: string; info: PresenceMember }) => void) => void };
type PresenceChannel = {
  bind: (event: string, handler: (payload: never) => void) => void;
  trigger: (event: string, data: unknown) => boolean;
};

type ReactionState = { emoji: string; count: number; user_ids: number[] };

function applyReaction(reactions: Reaction[] = [], emoji: string, add: boolean, mine: boolean): Reaction[] {
  const next = reactions.map((r) => ({ ...r }));
  const i = next.findIndex((r) => r.emoji === emoji);
  if (add) {
    if (i >= 0) {
      next[i].count += 1;
      if (mine) next[i].reacted_by_me = true;
    } else next.push({ emoji, count: 1, reacted_by_me: mine });
  } else if (i >= 0) {
    next[i].count -= 1;
    if (mine) next[i].reacted_by_me = false;
    if (next[i].count <= 0) next.splice(i, 1);
  }
  return next;
}

export function ChatInterface({
  initialChats,
  currentUserId,
  currentUserName = "",
  currentUserAvatar = null,
  initialSelectedChatId,
  inviteUser = null,
  daaraId,
  viewerRole = "member",
  daarasForSelect = [],
  termsAcceptedAt = null,
  initialInfoPanel = null,
}: {
  initialChats: ChatRow[];
  currentUserId: number;
  currentUserName?: string;
  currentUserAvatar?: string | null;
  initialSelectedChatId?: number | null;
  /** Membre à pré-cocher dans la fenêtre de création (lien « Inviter »). */
  inviteUser?: DirectorySearchUser | null;
  daaraId?: number | null;
  viewerRole?: string;
  daarasForSelect?: DaaraOption[];
  /** Date d'accord aux conditions d'utilisation (`profile.terms_accepted_at`), `null` : jamais. */
  termsAcceptedAt?: string | null;
  /** `signalements` : le lien de la notification des modérateurs ouvre le panneau d'infos. */
  initialInfoPanel?: "signalements" | null;
}) {
  const canCreateSalon = viewerRole === "admin" || viewerRole === "chef_daara";
  const isAdmin = viewerRole === "admin";
  const { ask, dialog } = useConfirm();

  const [panel, setPanel] = useState<SidebarPanel>("chats");
  /** Sous 768 px, la colonne des canaux et le fil ne tiennent pas côte à côte. */
  const [mobileView, setMobileView] = useState<"list" | "thread">(initialSelectedChatId ? "thread" : "list");
  const [showInfo, setShowInfo] = useState(initialInfoPanel === "signalements");

  const [chatList, setChatList] = useState<ChatRow[]>(() => sortChats(initialChats));
  const [selectedId, setSelectedId] = useState<number | null>(() => {
    const wanted = initialChats.find((c) => Number(c.id) === Number(initialSelectedChatId));
    if (wanted) return wanted.id;
    /* Par défaut, la dernière conversation active hors canaux — sinon le canal du guide. */
    const sorted = sortChats(initialChats);
    return (sorted.find((c) => c.chat_type !== "channel") ?? sorted[0])?.id ?? null;
  });
  /* Les fils archivés (administration) : chargés à la demande, `null` replié. */
  const [archivedChats, setArchivedChats] = useState<ChatRow[] | null>(null);
  const selectedChat = useMemo(
    () => chatList.find((c) => c.id === selectedId) ?? archivedChats?.find((c) => c.id === selectedId) ?? null,
    [chatList, archivedChats, selectedId],
  );
  const selectedIdRef = useRef<number | null>(selectedId);
  /* La liste vue par les écouteurs Pusher, sans se réabonner à chaque message. */
  const chatListRef = useRef<ChatRow[]>(chatList);
  useEffect(() => {
    chatListRef.current = chatList;
  }, [chatList]);
  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  /* Sur grand écran, le panneau des membres est ouvert d'office, comme sur la maquette. */
  useEffect(() => {
    if (window.matchMedia("(min-width: 1280px)").matches) setShowInfo(true);
  }, []);

  const [messages, setMessages] = useState<MessageRow[]>([]);
  /* Le fil vu par l'acceptation des conditions, qui renvoie ses bulles en attente. */
  const messagesRef = useRef<MessageRow[]>(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  const [loadingThread, setLoadingThread] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [members, setMembers] = useState<ChatMember[]>([]);
  const [unreadMark, setUnreadMark] = useState<{ fromId: number | null; count: number }>({ fromId: null, count: 0 });
  const [replyingTo, setReplyingTo] = useState<MessageRow | null>(null);
  const [focusId, setFocusId] = useState<number | null>(null);
  /* Incrémenté à chaque reconnexion de Pusher : le fil ouvert se recale. */
  const [resyncTick, setResyncTick] = useState(0);

  const [threadQuery, setThreadQuery] = useState("");
  const [threadResults, setThreadResults] = useState<MessageRow[] | null>(null);
  const threadSearchRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [onlineMembers, setOnlineMembers] = useState<Record<string, PresenceMember>>({});
  const [typingUsers, setTypingUsers] = useState<Record<string, { name: string; at: number }>>({});
  const lastTypingSentRef = useRef(0);
  const typingIdleRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const markReadTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pusherRef = useRef<Pusher | null>(null);
  const presenceRef = useRef<PresenceChannel | null>(null);

  const [searchTerm, setSearchTerm] = useState("");
  const [searchResult, setSearchResult] = useState<DirectorySearchUser[]>([]);
  const [invitations, setInvitations] = useState<ChatInvitationRow[]>([]);
  const [preferences, setPreferences] = useState<MessagingPreferences | null>(null);
  const [pilotage, setPilotage] = useState<PilotageConfig | null>(null);
  const [infoBusy, setInfoBusy] = useState(false);

  const [isPending, startTransition] = useTransition();
  const [newOpen, setNewOpen] = useState(false);
  /* Réglages d'un canal (création ou édition) — administration. */
  const [channelDialog, setChannelDialog] = useState<"create" | "edit" | null>(null);
  /* Salon par titre : les titres choisis, et leur liste. */
  const [titleIds, setTitleIds] = useState<number[]>([]);
  const [titleOptions, setTitleOptions] = useState<{ id: number; name: string }[]>([]);
  const [newName, setNewName] = useState("");
  const [inviteMode, setInviteMode] = useState<ChatInviteMode>("manual");
  const [presetDaaraId, setPresetDaaraId] = useState<string>("");
  const [manualPicked, setManualPicked] = useState<DirectorySearchUser[]>([]);
  const [createError, setCreateError] = useState("");

  /* ── Signaler, bloquer, conditions d'utilisation (stores, 2026-12-05) ── */
  const [reporting, setReporting] = useState<MessageRow | null>(null);
  /* Les membres que j'ai bloqués. Le serveur filtre déjà fils, aperçus et
     non-lus ; pas les événements Pusher, que l'écran écarte lui-même. */
  const [blockedIds, setBlockedIds] = useState<Set<number>>(() => new Set());
  const blockedRef = useRef<Set<number>>(blockedIds);
  useEffect(() => {
    blockedRef.current = blockedIds;
  }, [blockedIds]);
  /* Ce que le refus `terms_required` a laissé en suspens, renvoyé dès
     l'acceptation : les bulles restées dans le fil, et la création de salon. */
  const [termsOpen, setTermsOpen] = useState(false);
  /* Lu dans le profil : sans accord, le dialogue s'ouvre AVANT tout envoi
     (rien n'est téléversé pour rien). Le 403 `terms_required` reste le filet. */
  const [termsAccepted, setTermsAccepted] = useState(Boolean(termsAcceptedAt));
  const termsRetryCreateRef = useRef(false);
  /* Signalements ouverts du salon, pour ses modérateurs (Q4, 2026-12-06).
     `null` : pas un salon que je modère, ou pas encore chargés. */
  const [chatReports, setChatReports] = useState<Report[] | null>(null);

  const modeOptions = isAdmin ? ADMIN_MODES : CHEF_MODES;

  // ─── Chargements annexes ──────────────────────────────────────────────
  const loadPreferences = useCallback(async () => {
    const res = await getMessagingPreferences();
    if (res.data) setPreferences(res.data);
  }, []);
  const loadInvitations = useCallback(async () => {
    const res = await getInvitations();
    if (res.data) setInvitations(res.data);
  }, []);
  const loadPilotage = useCallback(async () => {
    const res = await getPilotageConfig(daaraId || undefined);
    if (res.data) setPilotage(res.data);
  }, [daaraId]);
  const reloadChats = useCallback(async () => {
    const res = await getChats();
    if (res.data) setChatList(sortChats(res.data as ChatRow[]));
  }, []);

  useEffect(() => {
    let active = true;
    void getBlocks().then((res) => {
      if (active && res.data) setBlockedIds(new Set(res.data.map((b) => b.user.id)));
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    loadPreferences();
    loadInvitations();
    loadPilotage();
    return () => {
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    };
  }, [loadPreferences, loadInvitations, loadPilotage]);

  const patchChat = useCallback((id: number, patch: Partial<ChatRow> | ((c: ChatRow) => Partial<ChatRow>)) => {
    setChatList((rows) =>
      sortChats(rows.map((c) => (c.id === id ? { ...c, ...(typeof patch === "function" ? patch(c) : patch) } : c))),
    );
  }, []);

  const markRead = useCallback(
    (chatId: number) => {
      patchChat(chatId, { unread_count: 0 });
      markChatAsRead(String(chatId));
    },
    [patchChat],
  );

  // ─── Pusher : connexion, canal personnel et canal commun ──────────────
  useEffect(() => {
    const pusher = new Pusher(PUSHER_KEY, {
      cluster: PUSHER_CLUSTER,
      channelAuthorization: {
        customHandler: async ({ channelName, socketId }, callback) => {
          try {
            const res = (await getPusherAuthSignature(channelName, socketId)) as { auth?: string; channel_data?: string };
            if (typeof res.auth === "string") callback(null, { auth: res.auth, channel_data: res.channel_data });
            else callback(new Error("Pusher auth failed"), null);
          } catch (e) {
            callback(e as Error, null);
          }
        },
      },
    });
    pusherRef.current = pusher;

    const onChatUpdated = (data: ChatUpdatedEvent) => {
      /* Un message d'un membre bloqué ne remonte ni l'aperçu ni les non-lus. */
      const sender = data.last_message?.sender_id;
      if (sender && blockedRef.current.has(sender)) return;
      /* Un fil absent de la liste (salon où l'on vient d'être ajouté, canal
         tout juste créé) : on recharge. HORS du `setChatList` — `reloadChats`
         appelle une action serveur, qui met à jour le routeur de Next ; depuis
         une fonction de mise à jour d'état, React refuse (« Cannot update a
         component while rendering a different component »). */
      if (!chatListRef.current.some((c) => c.id === data.chat_id)) {
        void reloadChats();
        return;
      }
      setChatList((rows) => {
        const row = rows.find((c) => c.id === data.chat_id);
        if (!row) return rows;
        const mine = data.last_message.sender_id === currentUserId;
        const open = selectedIdRef.current === data.chat_id && document.visibilityState === "visible";
        return sortChats(
          rows.map((c) =>
            c.id === data.chat_id
              ? {
                  ...c,
                  last_message: { ...data.last_message, is_mine: mine },
                  last_activity_at: data.last_message.sent_at,
                  unread_count: mine || open ? 0 : (c.unread_count ?? 0) + 1,
                }
              : c,
          ),
        );
      });
    };

    const userChannel = pusher.subscribe(`private-user.${currentUserId}`);
    userChannel.bind("new-invitation", () => {
      loadInvitations();
      toast("Nouvelle demande de discussion", { description: "Ouvrez les demandes pour répondre." });
    });
    userChannel.bind("chat-updated", onChatUpdated);
    /* Discussion supprimée sur un autre appareil, salon supprimé par
       l'administration : la liste se recharge, et le fil ouvert se ferme
       s'il n'y figure plus. Cet événement partait sans que rien l'écoute. */
    userChannel.bind("chat-settings", (data: { chat_id: number }) => {
      void reloadChats();
      if (selectedIdRef.current === data.chat_id) setResyncTick((t) => t + 1);
    });
    /* Lu sur un autre appareil : la pastille s'éteint ici aussi. */
    userChannel.bind("chat-read", (data: { chat_id: number; user_id: number }) => {
      if (data.user_id !== currentUserId) return;
      setChatList((rows) => rows.map((c) => (c.id === data.chat_id ? { ...c, unread_count: 0 } : c)));
    });
    const kourel = pusher.subscribe("private-kourel");
    kourel.bind("chat-updated", onChatUpdated);
    /* Un canal créé, renommé, archivé, ciblé autrement : la liste se recharge ;
       et si c'est le fil ouvert (les montants viennent d'être affichés, par
       exemple), ses messages aussi. */
    kourel.bind("chat-settings", (data: { chat_id: number }) => {
      void reloadChats();
      if (selectedIdRef.current === data.chat_id) setResyncTick((t) => t + 1);
    });

    /* Après une coupure, des événements ont pu se perdre : la liste et le fil
       ouvert se rechargent. La toute première connexion n'en a pas besoin. */
    let dejaConnecte = false;
    pusher.connection.bind("connected", () => {
      if (dejaConnecte) {
        void reloadChats();
        setResyncTick((t) => t + 1);
      }
      dejaConnecte = true;
    });

    return () => {
      pusher.disconnect();
      pusherRef.current = null;
    };
  }, [currentUserId, loadInvitations, reloadChats]);

  // ─── Ouverture d'une conversation ─────────────────────────────────────
  useEffect(() => {
    if (!selectedId) return;
    let active = true;
    const startingUnread = chatList.find((c) => c.id === selectedId)?.unread_count ?? 0;

    setMessages([]);
    setMembers([]);
    setReplyingTo(null);
    setHasMore(false);
    setLoadingThread(true);
    setUnreadMark({ fromId: null, count: 0 });
    setThreadQuery("");
    setThreadResults(null);

    (async () => {
      const [page, mem] = await Promise.all([getMessagesPage(selectedId), getChatMembers(String(selectedId))]);
      if (!active) return;
      const rows = (page.data as MessageRow[]) ?? [];
      if (page.error) toast.error(page.error);
      setMessages(rows);
      setHasMore(page.hasMore);
      setMembers((mem.data as ChatMember[]) ?? []);
      setLoadingThread(false);

      /* Le repère « non lus » se pose avant le premier message reçu non lu. */
      if (startingUnread > 0) {
        let left = startingUnread;
        let fromId: number | null = null;
        for (let i = rows.length - 1; i >= 0 && left > 0; i--) {
          const m = rows[i];
          if (m.message_type !== "system" && m.sender.id !== currentUserId && !m.is_deleted) {
            fromId = m.id;
            left--;
          }
        }
        setUnreadMark({ fromId, count: startingUnread });
      }
      markRead(selectedId);
    })();

    return () => {
      active = false;
    };
    // `chatList` est lu une fois à l'ouverture, pour le compte de non-lus ; le suivre rechargerait le fil à chaque message.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, currentUserId, markRead]);

  // ─── Canaux du fil ouvert ─────────────────────────────────────────────
  useEffect(() => {
    if (!selectedId) return;
    const pusher = pusherRef.current;
    if (!pusher) return;
    const chatId = selectedId;

    const msgChannel = pusher.subscribe(`private-chat.${chatId}`);
    msgChannel.bind("chat-pinned", (data: { chat_id: number; pinned_message: ChatRow["pinned_message"] }) => {
      patchChat(data.chat_id, { pinned_message: data.pinned_message });
    });
    msgChannel.bind("chat-settings", () => {
      void reloadChats();
      setResyncTick((t) => t + 1);
    });
    msgChannel.bind("new-message", (data: MessageRow) => {
      /* Le serveur ne filtre pas le temps réel : un membre bloqué est écarté ici. */
      if (data.sender?.id && blockedRef.current.has(data.sender.id)) return;
      setMessages((prev) => {
        if (prev.some((m) => m.id === data.id)) return prev;
        /* Mon propre message peut arriver par Pusher avant la réponse HTTP :
           il remplace alors sa bulle optimiste au lieu de la doubler. */
        if (data.sender?.id === currentUserId) {
          /* Par l'identifiant donné à la bulle — et, pour un événement d'un
             serveur plus ancien qui ne le renvoie pas, par le contenu. */
          const idx = prev.findIndex((m) =>
            data.client_id
              ? m.local?.clientId === data.client_id
              : m.local?.status === "sending" && m.content === data.content && m.message_type === data.message_type,
          );
          if (idx >= 0) {
            const next = [...prev];
            if (next[idx].local?.previewUrl) URL.revokeObjectURL(next[idx].local!.previewUrl!);
            next[idx] = data;
            return next;
          }
        }
        return [...prev, data];
      });
      setTypingUsers((prev) => {
        const next = { ...prev };
        delete next[String(data.sender?.id)];
        return next;
      });
      if (data.sender?.id !== currentUserId) {
        if (markReadTimeoutRef.current) clearTimeout(markReadTimeoutRef.current);
        markReadTimeoutRef.current = setTimeout(() => {
          if (document.visibilityState === "visible") markRead(chatId);
        }, 700);
      }
    });
    msgChannel.bind("message-edited", (data: MessageRow) => {
      setMessages((prev) => prev.map((m) => (m.id === data.id ? { ...m, content: data.content, edited_at: data.edited_at } : m)));
    });
    msgChannel.bind(
      "message-reaction",
      (data: { message_id: number; emoji: string; user_id: number; action: "add" | "remove"; reactions?: ReactionState[] }) => {
        /* L'état complet, quand le serveur l'envoie : appliqué tel quel, y
           compris pour ses propres réactions faites depuis un autre appareil. */
        if (data.reactions) {
          const next = data.reactions.map((r) => ({
            emoji: r.emoji,
            count: r.count,
            reacted_by_me: r.user_ids.includes(currentUserId),
          }));
          setMessages((prev) => prev.map((m) => (m.id === data.message_id ? { ...m, reactions: next } : m)));
          return;
        }
        // Les miennes sont déjà appliquées, de façon optimiste.
        if (data.user_id === currentUserId) return;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === data.message_id ? { ...m, reactions: applyReaction(m.reactions, data.emoji, data.action === "add", false) } : m,
          ),
        );
      },
    );
    msgChannel.bind("message-deleted", (data: { message_id: number }) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === data.message_id ? { ...m, is_deleted: true, content: "Message supprimé", file_url: null } : m)),
      );
    });
    msgChannel.bind("chat-read", (data: { user_id: number; read_at: string }) => {
      if (data.user_id !== currentUserId) patchChat(chatId, { peer_last_read_at: data.read_at });
    });

    const presence = pusher.subscribe(`presence-chat.${chatId}`) as unknown as PresenceChannel;
    presenceRef.current = presence;
    presence.bind("pusher:subscription_succeeded", ((list: PresenceMembers) => {
      const active: Record<string, PresenceMember> = {};
      list.each((m) => {
        if (!m.info?.hidden) active[m.id] = m.info;
      });
      setOnlineMembers(active);
    }) as never);
    presence.bind("pusher:member_added", ((m: { id: string; info: PresenceMember }) => {
      if (!m.info?.hidden) setOnlineMembers((prev) => ({ ...prev, [m.id]: m.info }));
    }) as never);
    presence.bind("pusher:member_removed", ((m: { id: string }) => {
      setOnlineMembers((prev) => {
        const next = { ...prev };
        delete next[m.id];
        return next;
      });
      setTypingUsers((prev) => {
        const next = { ...prev };
        delete next[m.id];
        return next;
      });
    }) as never);
    presence.bind("client-typing", ((data: { user_id: number; name: string; typing: boolean }) => {
      if (data.user_id === currentUserId) return;
      setTypingUsers((prev) => {
        const next = { ...prev };
        if (data.typing) next[String(data.user_id)] = { name: data.name, at: Date.now() };
        else delete next[String(data.user_id)];
        return next;
      });
    }) as never);

    return () => {
      /* Au démontage, la connexion est déjà coupée par l'effet du canal
         personnel : se désabonner d'un socket fermé ne fait que salir la
         console. */
      if (pusherRef.current === pusher && pusher.connection.state === "connected") {
        pusher.unsubscribe(`private-chat.${chatId}`);
        pusher.unsubscribe(`presence-chat.${chatId}`);
      }
      presenceRef.current = null;
      setTypingUsers({});
      setOnlineMembers({});
      if (markReadTimeoutRef.current) {
        clearTimeout(markReadTimeoutRef.current);
        markReadTimeoutRef.current = null;
      }
    };
  }, [selectedId, currentUserId, markRead, patchChat, reloadChats]);

  /* Reconnexion : la dernière page du fil ouvert est refusionnée. */
  useEffect(() => {
    const chatId = selectedIdRef.current;
    if (!resyncTick || !chatId) return;
    let active = true;
    getMessagesPage(chatId).then((page) => {
      if (!active || selectedIdRef.current !== chatId) return;
      const fresh = (page.data as MessageRow[]) ?? [];
      setMessages((prev) => {
        const byId = new Map(prev.filter((m) => !m.local).map((m) => [m.id, m]));
        for (const m of fresh) byId.set(m.id, m);
        const pending = prev.filter((m) => m.local);
        return [...[...byId.values()].sort((a, b) => new Date(a.sent_at).getTime() - new Date(b.sent_at).getTime()), ...pending];
      });
    });
    return () => {
      active = false;
    };
  }, [resyncTick]);

  /* Les « écrit… » orphelins s'éteignent seuls. */
  useEffect(() => {
    if (Object.keys(typingUsers).length === 0) return;
    const t = setInterval(() => {
      setTypingUsers((prev) => {
        const now = Date.now();
        const next = Object.fromEntries(Object.entries(prev).filter(([, v]) => now - v.at < TYPING_EXPIRE_MS));
        return Object.keys(next).length === Object.keys(prev).length ? prev : next;
      });
    }, 1500);
    return () => clearInterval(t);
  }, [typingUsers]);

  /* Revenir sur l'onglet, c'est lire ce qui est arrivé entre-temps. */
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible" && selectedIdRef.current) {
        const row = chatList.find((c) => c.id === selectedIdRef.current);
        if (row?.unread_count) markRead(row.id);
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [chatList, markRead]);

  // ─── Recherche dans la conversation ───────────────────────────────────
  const onThreadSearch = (q: string) => {
    setThreadQuery(q);
    if (threadSearchRef.current) clearTimeout(threadSearchRef.current);
    if (!selectedId || q.trim().length < 2) return setThreadResults(null);
    const chatId = selectedId;
    threadSearchRef.current = setTimeout(async () => {
      const res = await searchMessages(chatId, q.trim());
      if (selectedIdRef.current === chatId) setThreadResults(((res.data as MessageRow[]) ?? []).slice(-30).reverse());
    }, 300);
  };

  // ─── Actions du fil ───────────────────────────────────────────────────
  const loadOlder = useCallback(async () => {
    if (!selectedId || loadingOlder || !hasMore) return;
    const oldest = messages.find((m) => !m.local);
    if (!oldest) return;
    setLoadingOlder(true);
    const page = await getMessagesPage(selectedId, oldest.id);
    if (selectedIdRef.current === selectedId) {
      setMessages((prev) => [...((page.data as MessageRow[]) ?? []), ...prev]);
      setHasMore(page.hasMore);
    }
    setLoadingOlder(false);
  }, [selectedId, loadingOlder, hasMore, messages]);

  const pushTyping = useCallback(() => {
    const presence = presenceRef.current;
    if (!presence) return;
    const now = Date.now();
    const firstName = currentUserName.split(" ")[0] || "Quelqu'un";
    if (now - lastTypingSentRef.current > TYPING_THROTTLE_MS) {
      lastTypingSentRef.current = now;
      presence.trigger("client-typing", { user_id: currentUserId, name: firstName, typing: true });
    }
    if (typingIdleRef.current) clearTimeout(typingIdleRef.current);
    typingIdleRef.current = setTimeout(() => {
      lastTypingSentRef.current = 0;
      presenceRef.current?.trigger("client-typing", { user_id: currentUserId, name: firstName, typing: false });
    }, TYPING_IDLE_MS);
  }, [currentUserId, currentUserName]);

  const deliver = useCallback((chatId: number, local: MessageRow) => {
    const formData = new FormData();
    formData.append("chat", String(chatId));
    formData.append("content", local.content);
    if (local.local?.clientId) formData.append("client_id", local.local.clientId);
    if (local.local?.file) formData.append("file", local.local.file);
    if (local.reply_to) formData.append("reply_to", String(local.reply_to));

    startTransition(async () => {
      const file = local.local?.file;
      let res: { data?: unknown; error?: string; code?: string; status?: number };
      if (file) {
        await renewChatSession();
        const { thumbnail, duration } = await apercuVideo(file);
        if (thumbnail) formData.append("thumbnail_b64", thumbnail);
        if (duration !== null) formData.append("file_duration", String(duration));
        res = await envoyerFichier(formData, (progress) => {
          setMessages((prev) => prev.map((m) => (m.id === local.id ? { ...m, local: { ...m.local!, progress } } : m)));
        });
      } else {
        res = await sendChatMessage(formData);
      }
      if (res.error) {
        /*
         * Trois issues :
         *  · conditions à accepter — la bulle attend l'accord, texte et pièce
         *    jointe compris, et repart dès « J'accepte » ;
         *  · autre refus 403 (« Ce message n'a pas pu être remis. ») — définitif,
         *    « Non remis » sans « Réessayer », la phrase du serveur une fois ;
         *  · le reste (réseau, serveur) — « Réessayer ».
         */
        const terms = res.code === TERMS_REQUIRED;
        const status = terms ? "awaiting_terms" : res.status === 403 ? "undelivered" : "failed";
        setMessages((prev) =>
          prev.map((m) => (m.id === local.id ? { ...local, local: { ...local.local!, status, progress: undefined } } : m)),
        );
        if (terms) {
          setTermsAccepted(false);
          setTermsOpen(true);
          return;
        }
        toast.error(res.error);
        return;
      }
      const saved = res.data as MessageRow;
      setMessages((prev) => {
        const already = prev.some((m) => m.id === saved.id);
        return already ? prev.filter((m) => m.id !== local.id) : prev.map((m) => (m.id === local.id ? saved : m));
      });
      if (local.local?.previewUrl) URL.revokeObjectURL(local.local.previewUrl);
    });
  }, []);

  const handleSend = (text: string, file: File | null) => {
    if (!selectedChat) return;
    if (typingIdleRef.current) clearTimeout(typingIdleRef.current);
    lastTypingSentRef.current = 0;
    presenceRef.current?.trigger("client-typing", { user_id: currentUserId, name: "", typing: false });

    const now = new Date().toISOString();
    const kind = file ? fileKind(file) : null;
    const local: MessageRow = {
      id: -Date.now(),
      chat: selectedChat.id,
      sender: { id: currentUserId, name: currentUserName || "Moi", avatar: currentUserAvatar, role: viewerRole },
      message_type: file ? "file" : "text",
      content: text,
      file_name: file?.name ?? null,
      file_size: file?.size ?? null,
      file_is_image: kind === "image",
      file_kind: kind,
      reply_to: replyingTo?.id ?? null,
      reply_preview: replyingTo
        ? {
            id: replyingTo.id,
            sender_name: replyingTo.sender.name,
            content: replyingTo.message_type === "file" ? `Pièce jointe : ${replyingTo.file_name ?? ""}` : replyingTo.content,
            message_type: replyingTo.message_type,
            is_deleted: replyingTo.is_deleted,
          }
        : null,
      reactions: [],
      is_deleted: false,
      sent_at: now,
      local: {
        status: termsAccepted ? "sending" : "awaiting_terms",
        file,
        previewUrl: kind === "image" && file ? URL.createObjectURL(file) : null,
        clientId: `web-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      },
    };
    setMessages((prev) => [...prev, local]);
    setReplyingTo(null);
    setUnreadMark({ fromId: null, count: 0 });
    patchChat(selectedChat.id, {
      last_message: {
        content: kind === "audio" ? "Note vocale" : file ? `Pièce jointe : ${file.name}` : text,
        sent_at: now,
        sender_name: currentUserName,
        sender_id: currentUserId,
        is_mine: true,
      },
      last_activity_at: now,
    });
    /* Pas encore d'accord aux conditions : rien ne part (ni texte ni fichier)
       avant « J'accepte ». La bulle attend dans le fil. */
    if (!termsAccepted) {
      setTermsOpen(true);
      return;
    }
    deliver(selectedChat.id, local);
  };

  const handleRetry = (m: MessageRow) => {
    if (!selectedChat) return;
    const again: MessageRow = { ...m, sent_at: new Date().toISOString(), local: { ...m.local!, status: "sending" } };
    setMessages((prev) => [...prev.filter((x) => x.id !== m.id), again]);
    deliver(selectedChat.id, again);
  };

  const handleEdit = async (m: MessageRow, text: string) => {
    if (text === m.content) return true;
    const res = await editMessage(m.id, text);
    if (res.error) {
      toast.error(res.error);
      return false;
    }
    const saved = res.data as MessageRow;
    setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, content: saved.content, edited_at: saved.edited_at } : x)));
    return true;
  };

  const handleReact = async (m: MessageRow, emoji: string) => {
    const mineAlready = m.reactions?.find((r) => r.emoji === emoji)?.reacted_by_me ?? false;
    setMessages((prev) =>
      prev.map((x) => (x.id === m.id ? { ...x, reactions: applyReaction(x.reactions, emoji, !mineAlready, true) } : x)),
    );
    const res = await toggleMessageReaction(m.id, emoji);
    if (res.error) {
      toast.error(res.error);
      setMessages((prev) =>
        prev.map((x) => (x.id === m.id ? { ...x, reactions: applyReaction(x.reactions, emoji, mineAlready, true) } : x)),
      );
    }
  };

  const handleDelete = (m: MessageRow) => {
    ask({
      title: "Supprimer ce message ?",
      description: "Les autres participants verront « Message supprimé » à sa place. La pièce jointe est effacée.",
      confirmLabel: "Supprimer",
      onConfirm: async () => {
        const res = await deleteMessage(m.id);
        if (res.error) toast.error(res.error);
        else
          setMessages((prev) =>
            prev.map((x) => (x.id === m.id ? { ...x, is_deleted: true, content: "Message supprimé", file_url: null } : x)),
          );
      },
    });
  };

  // ─── Signalements du salon (modérateurs) ──────────────────────────────
  const moderatedSalonId =
    selectedChat?.chat_type === "group" && selectedChat.can_moderate && !selectedChat.archived_at ? selectedChat.id : null;
  useEffect(() => {
    setChatReports(null);
    if (!moderatedSalonId) return;
    let active = true;
    void getChatReports(moderatedSalonId).then((res) => {
      /* Un refus (403) ou une panne : la section ne s'affiche pas, rien de plus. */
      if (active && res.data) setChatReports(res.data.results);
    });
    return () => {
      active = false;
    };
  }, [moderatedSalonId]);

  const handleResolveChatReport = (report: Report, action: SalonReportAction) => {
    if (!selectedChat) return;
    const chat = selectedChat;
    const author = report.reported_user?.name ?? "l'auteur";
    const n = report.reports_on_message;
    const closes =
      n > 1
        ? ` Les ${n} signalements de ce message sont clos ; les membres qui l'ont signalé sont prévenus qu'il a été examiné.`
        : " Le membre qui l'a signalé est prévenu qu'il a été examiné.";
    const config: Record<SalonReportAction, { title: string; effect: string; label: string; tone: "danger" | "warning" | "info"; done: string }> = {
      delete_message: {
        title: "Retirer ce message ?",
        effect: `« Message supprimé » remplace le texte pour tout le salon${
          report.message.has_file ? ", et la pièce jointe est effacée" : ""
        }. ${author} reste dans le salon.`,
        label: "Retirer le message",
        tone: "warning",
        done: "Message retiré.",
      },
      remove_from_chat: {
        title: `Retirer ${author} du salon ?`,
        effect: `Le message est retiré (« Message supprimé ») et ${author} sort de « ${chat.display_name} » : il n'en reçoit plus les messages. Un modérateur pourra l'y rajouter. Son compte reste actif.`,
        label: "Retirer du salon",
        tone: "danger",
        done: `${author} a été retiré du salon.`,
      },
      dismiss: {
        title: "Classer ce signalement ?",
        effect: `Le message reste visible et ${author} reste dans le salon.`,
        label: "Classer",
        tone: "info",
        done: "Signalement classé.",
      },
    };
    const c = config[action];
    ask({
      title: c.title,
      description: `${c.effect}${closes}`,
      confirmLabel: c.label,
      tone: c.tone,
      onConfirm: async () => {
        const res = await resolveChatReport(chat.id, report.id, action);
        if (res.error) return void toast.error(res.error);
        setChatReports((rows) => (rows ? rows.filter((r) => r.id !== report.id) : rows));
        toast.success(c.done);
        if (action !== "dismiss") {
          /* Le message retiré se recharge dans le fil ouvert. */
          setResyncTick((t) => t + 1);
          if (action === "remove_from_chat") {
            await reloadMembers(chat.id);
            patchChat(chat.id, (row) => ({ members_count: Math.max(0, (row.members_count ?? 1) - 1) }));
          }
        }
      },
    });
  };

  // ─── Conditions, signalement, blocage ─────────────────────────────────
  const onTermsAccepted = () => {
    setTermsOpen(false);
    setTermsAccepted(true);
    /* Toutes les bulles en attente du fil ouvert partent, dans l'ordre. */
    const waiting = messagesRef.current.filter((m) => m.local?.status === "awaiting_terms");
    for (const message of waiting) {
      const again: MessageRow = { ...message, sent_at: new Date().toISOString(), local: { ...message.local!, status: "sending" } };
      setMessages((prev) => [...prev.filter((x) => x.id !== message.id), again]);
      deliver(message.chat, again);
    }
    if (termsRetryCreateRef.current) {
      termsRetryCreateRef.current = false;
      /* L'état `termsAccepted` n'est pas encore à jour dans cette fermeture. */
      handleCreateChat(true);
    }
    toast.success("Merci. Vous pouvez écrire dans la messagerie.");
  };

  /* « Plus tard » : rien n'est perdu. Les bulles restent « En attente de
     votre accord » ; les toucher rouvre ce dialogue. */
  const onTermsLater = () => {
    setTermsOpen(false);
    termsRetryCreateRef.current = false;
  };

  /** Bloque sans demander (l'appelant a posé la question). Rend l'erreur du serveur, ou `null`. */
  const blockNow = async (user: { id: number; name: string }): Promise<string | null> => {
    const res = await blockUser(user.id);
    if (res.error) return res.error;
    setBlockedIds((prev) => new Set(prev).add(user.id));
    /* Dans un salon ou un canal, ses messages disparaissent tout de suite,
       comme ils disparaîtront au prochain chargement. Un tête-à-tête garde
       l'historique : c'est le compositeur qui se ferme. */
    if (selectedChat && selectedChat.chat_type !== "direct") {
      setMessages((prev) => prev.filter((m) => m.sender.id !== user.id || m.local));
    }
    return null;
  };

  const handleBlock = (user: { id: number; name: string }) => {
    ask({
      title: `Bloquer ${user.name} ?`,
      description: `${BLOCK_EFFECT} Vous pourrez le débloquer depuis votre profil.`,
      confirmLabel: "Bloquer",
      tone: "warning",
      onConfirm: async () => {
        const err = await blockNow(user);
        if (err) toast.error(err);
        else toast.success(`${user.name} est bloqué.`);
      },
    });
  };

  const handleUnblock = async (user: { id: number; name: string }) => {
    setInfoBusy(true);
    const res = await unblockUser(user.id);
    setInfoBusy(false);
    if (res.error) return void toast.error(res.error);
    setBlockedIds((prev) => {
      const next = new Set(prev);
      next.delete(user.id);
      return next;
    });
    /* Ses messages reviennent dans le fil ouvert. */
    setResyncTick((t) => t + 1);
    toast.success(`${user.name} est débloqué.`);
  };

  // ─── Conversation : sourdine, départ, ajout, auteurs ──────────────────
  const handleToggleMute = async () => {
    if (!selectedChat) return;
    setInfoBusy(true);
    const res = await toggleChatMute(selectedChat.id);
    setInfoBusy(false);
    if (res.error) return toast.error(res.error);
    const muted = Boolean((res.data as { is_muted?: boolean })?.is_muted);
    patchChat(selectedChat.id, { is_muted: muted });
    toast.success(muted ? "Conversation en sourdine." : "Notifications réactivées.");
  };

  const handleLeave = () => {
    if (!selectedChat) return;
    const chat = selectedChat;
    ask({
      title: `Quitter « ${chat.display_name} » ?`,
      description: "Vous ne recevrez plus ses messages. Pour y revenir, il faudra qu'un coordinateur vous y ajoute.",
      confirmLabel: "Quitter le salon",
      onConfirm: async () => {
        const res = await leaveChat(chat.id);
        if (res.error) return void toast.error(res.error);
        setChatList((rows) => rows.filter((c) => c.id !== chat.id));
        setSelectedId(null);
        setMobileView("list");
        toast.success("Vous avez quitté le salon.");
      },
    });
  };

  /* « Supprimer la discussion », comme WhatsApp : chez moi seulement. L'autre
     garde l'historique ; le prochain message fait revenir le fil, vide. */
  const handleClearChat = () => {
    if (!selectedChat) return;
    const chat = selectedChat;
    ask({
      title: `Supprimer la discussion avec ${chat.display_name} ?`,
      description:
        "Les messages disparaissent de votre côté seulement : votre interlocuteur les garde. Un nouveau message fera revenir la discussion, à partir de ce message.",
      confirmLabel: "Supprimer la discussion",
      onConfirm: async () => {
        const res = await clearChat(chat.id);
        if (res.error) return void toast.error(res.error);
        setChatList((rows) => rows.filter((c) => c.id !== chat.id));
        setSelectedId(null);
        setMobileView("list");
        toast.success("Discussion supprimée.");
      },
    });
  };

  const handleDeleteSalon = () => {
    if (!selectedChat) return;
    const chat = selectedChat;
    ask({
      title: `Supprimer « ${chat.display_name} » ?`,
      description:
        "Le salon, tous ses messages et les fichiers partagés seront effacés pour tous ses membres. Cette suppression est définitive.",
      confirmLabel: "Supprimer le salon",
      onConfirm: async () => {
        const res = await deleteChat(chat.id);
        if (res.error) return void toast.error(res.error);
        setChatList((rows) => rows.filter((c) => c.id !== chat.id));
        setArchivedChats((rows) => (rows ? rows.filter((c) => c.id !== chat.id) : rows));
        setSelectedId(null);
        setMobileView("list");
        toast.success("Salon supprimé.");
      },
    });
  };

  const reloadMembers = async (chatId: number) => {
    const mem = await getChatMembers(String(chatId));
    if (selectedIdRef.current === chatId) setMembers((mem.data as ChatMember[]) ?? []);
  };

  const handleAddMembers = async (ids: number[]) => {
    if (!selectedChat) return false;
    setInfoBusy(true);
    const res = await addChatMembers(selectedChat.id, ids);
    setInfoBusy(false);
    if (res.error) {
      toast.error(res.error);
      return false;
    }
    const { added = 0, refused = 0 } = (res.data as { added?: number; refused?: number }) ?? {};
    toast.success(added > 1 ? `${added} membres ajoutés.` : added === 1 ? "Membre ajouté." : "Personne n'a été ajouté.", {
      description: refused
        ? `${refused} personne${refused > 1 ? "s n'acceptent" : " n'accepte"} pas d'invitation dans un salon.`
        : undefined,
    });
    await reloadMembers(selectedChat.id);
    patchChat(selectedChat.id, (c) => ({ members_count: (c.members_count ?? 0) + added }));
    return true;
  };

  const handleRemoveMember = (member: ChatMember) => {
    if (!selectedChat) return;
    const chat = selectedChat;
    ask({
      title: `Retirer ${member.name} du salon ?`,
      description: `${member.name} ne recevra plus les messages de « ${chat.display_name} ». Un modérateur pourra l'y ajouter de nouveau.`,
      confirmLabel: "Retirer du salon",
      onConfirm: async () => {
        setInfoBusy(true);
        const res = await removeChatMember(chat.id, member.id);
        setInfoBusy(false);
        if (res.error) return void toast.error(res.error);
        toast.success(`${member.name} a été retiré du salon.`);
        await reloadMembers(chat.id);
        patchChat(chat.id, (c) => ({ members_count: Math.max(0, (c.members_count ?? 1) - 1) }));
      },
    });
  };

  const handleSetModerator = async (member: ChatMember, isModerator: boolean) => {
    if (!selectedChat) return;
    setInfoBusy(true);
    const res = await setChatModerator(selectedChat.id, member.id, isModerator);
    setInfoBusy(false);
    if (res.error) return void toast.error(res.error);
    toast.success(isModerator ? `${member.name} modère désormais le salon.` : `${member.name} ne modère plus le salon.`);
    await reloadMembers(selectedChat.id);
  };

  const handleSetAuthor = async (userId: number, canPost: boolean) => {
    if (!selectedChat) return false;
    setInfoBusy(true);
    const res = await setChannelAuthor(selectedChat.id, userId, canPost);
    setInfoBusy(false);
    if (res.error) {
      toast.error(res.error);
      return false;
    }
    toast.success(canPost ? "Auteur désigné." : "Auteur retiré.");
    if (userId === currentUserId) patchChat(selectedChat.id, { can_post: canPost });
    await reloadMembers(selectedChat.id);
    return true;
  };

  const handlePin = async (m: MessageRow | null) => {
    if (!selectedChat) return;
    const res = await pinMessage(selectedChat.id, m ? m.id : null);
    if (res.error) return void toast.error(res.error);
    const pinned = (res.data as { pinned_message?: ChatRow["pinned_message"] })?.pinned_message ?? null;
    patchChat(selectedChat.id, { pinned_message: pinned });
    toast.success(m ? "Message épinglé en tête du fil." : "Message désépinglé.");
  };

  const toggleArchived = async () => {
    if (archivedChats !== null) return setArchivedChats(null);
    const res = await getArchivedChats();
    setArchivedChats((res.data ?? []) as ChatRow[]);
  };

  /* Après création, réglage ou archivage : listes à jour, et le fil ouvert. */
  const afterChannelSaved = async (chatId: number) => {
    await reloadChats();
    if (archivedChats !== null) {
      const res = await getArchivedChats();
      setArchivedChats((res.data ?? []) as ChatRow[]);
    }
    setSelectedId(chatId);
    setPanel("chats");
    setResyncTick((t) => t + 1);
  };

  // ─── Volets secondaires ───────────────────────────────────────────────
  const handleSearchMembers = (q: string) => {
    setSearchTerm(q);
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    if (q.trim().length < 2) return setSearchResult([]);
    searchTimeoutRef.current = setTimeout(async () => {
      const res = await searchMembers(q);
      if (res.data) setSearchResult(res.data);
    }, 250);
  };

  const handleSendInvite = async (userId: number) => {
    const res = await createInvitation(userId);
    if (res.error) return toast.error(res.error);
    /* L'administration écrit directement : le serveur rend le fil, on l'ouvre. */
    const direct = (res.data as { direct?: boolean; chat?: ChatRow })?.direct ? (res.data as { chat: ChatRow }).chat : null;
    if (direct) {
      await reloadChats();
      openChat(direct);
      return;
    }
    toast.success("Demande envoyée.", { description: "La discussion s'ouvrira dès qu'elle sera acceptée." });
    loadInvitations();
  };

  const openChat = (chat: ChatRow) => {
    setSelectedId(chat.id);
    setPanel("chats");
    setMobileView("thread");
  };

  const handleRespondInvite = async (inviteId: number, accept: boolean) => {
    const res = await respondToInvitation(inviteId, accept);
    if (res.error) return toast.error(res.error);
    loadInvitations();
    const chatsRes = await getChats();
    if (chatsRes.data) setChatList(sortChats(chatsRes.data as ChatRow[]));
    const accepted = res.data as { chat?: ChatRow } | undefined;
    if (accept && accepted?.chat) openChat(accepted.chat);
  };

  const handlePrefChange = async (key: string, value: string | boolean) => {
    setPreferences((p) => ({ ...p, [key]: value }));
    const res = await updateMessagingPreferences({ [key]: value });
    if (res.error) {
      toast.error(res.error);
      loadPreferences();
    }
  };

  const handlePilotageChange = async (key: string, value: boolean) => {
    const updated = { ...pilotage, [key]: value };
    setPilotage(updated);
    const res = await updatePilotageConfig({ ...updated, daara: daaraId || null });
    if (res.error) {
      toast.error(res.error);
      loadPilotage();
    }
  };

  // ─── Création de salon ────────────────────────────────────────────────
  const inviteHandled = useRef(false);
  useEffect(() => {
    if (inviteHandled.current || !inviteUser || !canCreateSalon) return;
    inviteHandled.current = true;
    setInviteMode("manual");
    setManualPicked([inviteUser]);
    setNewOpen(true);
  }, [inviteUser, canCreateSalon]);

  const resetCreateForm = () => {
    setNewName("");
    setInviteMode("manual");
    setPresetDaaraId("");
    setManualPicked([]);
    setCreateError("");
    setTitleIds([]);
  };

  const handleCreateChat = (termsJustAccepted = false) => {
    setCreateError("");
    const name = newName.trim();
    if (!name) return setCreateError("Indiquez un nom pour le salon.");
    if (isAdmin && needsPresetDaara(inviteMode) && !presetDaaraId)
      return setCreateError("Sélectionnez le Daara cible pour ce mode d'invitation.");
    const parTitre = (inviteMode as string) === "by_title";
    if (parTitre && titleIds.length === 0) return setCreateError("Choisissez au moins un titre.");
    /* Créer un salon, c'est prendre la parole : l'accord d'abord. */
    if (!termsAccepted && !termsJustAccepted) {
      termsRetryCreateRef.current = true;
      setTermsOpen(true);
      return;
    }
    startTransition(async () => {
      const res = await createChat({
        name,
        invite_mode: parTitre ? "manual" : inviteMode,
        title_ids: parTitre ? titleIds : undefined,
        daara_id: daaraId || undefined,
        preset_daara_id: presetDaaraId ? Number(presetDaaraId) : undefined,
        manual_user_ids: inviteMode === "manual" && manualPicked.length ? manualPicked.map((u) => u.id) : undefined,
      });
      if (res.error) {
        if (res.code === TERMS_REQUIRED) {
          termsRetryCreateRef.current = true;
          setTermsAccepted(false);
          setTermsOpen(true);
          return;
        }
        return setCreateError(res.error);
      }
      setNewOpen(false);
      resetCreateForm();
      const chatsRes = await getChats();
      if (chatsRes.data) {
        const rows = sortChats(chatsRes.data as ChatRow[]);
        setChatList(rows);
        const created = (res as { data?: { id?: number } }).data;
        const target = rows.find((c) => c.id === created?.id) ?? rows.find((c) => c.display_name === name);
        if (target) openChat(target);
      }
      toast.success(`Salon « ${name} » créé.`);
    });
  };

  useEffect(() => {
    if ((inviteMode as string) === "by_title" && titleOptions.length === 0) {
      void getAudienceOptions().then((o) => setTitleOptions(o.titles));
    }
  }, [inviteMode, titleOptions.length]);

  // ─── Dérivés d'affichage ──────────────────────────────────────────────
  const pendingIncoming = invitations.filter((i) => i.status === "pending" && Number(i.recipient.id) === Number(currentUserId));
  const onlineIds = useMemo(() => new Set(Object.keys(onlineMembers).map(Number)), [onlineMembers]);
  const typingNames = Object.values(typingUsers).map((t) => t.name);
  const isGroup = selectedChat?.chat_type === "group";
  const isChannel = selectedChat?.chat_type === "channel";
  const peer = selectedChat?.chat_type === "direct" ? members.find((m) => m.id !== currentUserId) : null;
  /* Le serveur dit qui modère : admin, coordinateur du Daara, modérateurs du salon. */
  const canManage = Boolean(isGroup && selectedChat?.can_moderate);

  const subtitle = (() => {
    if (!selectedChat) return "";
    if (typingNames.length) return typingNames.length === 1 ? `${typingNames[0]} écrit…` : "plusieurs personnes écrivent…";
    if (isChannel) return selectedChat.description || "Canal du Kourel";
    if (isGroup) {
      const here = [...onlineIds].filter((id) => id !== currentUserId).length;
      const count = members.length || selectedChat.members_count || 0;
      return `${count} membre${count > 1 ? "s" : ""}${here ? ` · ${here} dans le salon` : ""}`;
    }
    if (peer && onlineIds.has(peer.id)) return "Dans la conversation";
    return [peer?.title, roleLabel(peer?.role), peer?.daara_name].filter(Boolean).join(" · ");
  })();
  const subtitleLive = typingNames.length > 0 || (!!peer && onlineIds.has(peer.id));

  const readOnlyNote = selectedChat?.archived_at
    ? "Ce fil est archivé : on peut le relire, plus y écrire."
    : isChannel && !selectedChat?.can_post
      ? selectedChat?.channel_kind === "jefs"
        ? "Dans ce canal, on réagit — on ne répond pas."
        : selectedChat?.channel_kind === "guide"
          ? "Seul Sangue Bi publie ici. Réagissez aux annonces."
          : "Seuls les auteurs du canal publient ici. Réagissez aux publications."
      : null;

  /* Épingler : l'administration ; dans un canal, ses auteurs ; dans un salon,
     ses modérateurs (`can_moderate`, calculé par le serveur — le créateur
     seul était retenu ici, les modérateurs nommés en étaient exclus). */
  const canPin = Boolean(
    selectedChat &&
      !selectedChat.archived_at &&
      selectedChat.chat_type !== "direct" &&
      (isAdmin || (isChannel && selectedChat.can_post) || (isGroup && selectedChat.can_moderate)),
  );
  /* Retirer le message d'un autre : l'administration, et les modérateurs
     d'un salon qui n'est pas archivé. */
  const canDeleteAny =
    isAdmin || Boolean(isGroup && selectedChat?.can_moderate && !selectedChat.archived_at);
  const HeaderIcon = selectedChat && (isChannel || isGroup) ? chatIcon(selectedChat) : null;
  /* Tête-à-tête avec un membre que j'ai bloqué : le compositeur se ferme. */
  const blockedPeerId =
    selectedChat?.chat_type === "direct" && selectedChat.peer_id && blockedIds.has(selectedChat.peer_id) ? selectedChat.peer_id : null;
  const reportingAuthor = reporting?.sender ?? null;

  const headerIcon = !selectedChat ? null : HeaderIcon ? (
    <HeaderIcon size={isGroup ? 22 : 20} className="text-[#7954D4]" aria-hidden />
  ) : (
    <span className="relative">
      <Avatar className="h-8 w-8">
        {selectedChat.avatar ? <AvatarImage src={selectedChat.avatar} alt="" /> : null}
        <AvatarFallback className="bg-[#7954D4] text-[11px] font-bold text-white">{initials(selectedChat.display_name)}</AvatarFallback>
      </Avatar>
      {peer && onlineIds.has(peer.id) && (
        <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-card bg-[#1F9D55]" aria-hidden />
      )}
    </span>
  );

  // ═══════════════════════════════════════════════════════════════
  //  RENDU
  // ═══════════════════════════════════════════════════════════════
  return (
    <div className="relative flex h-full min-h-0 w-full overflow-hidden">
      {/* ── Colonne des canaux ─────────────────────────────────────── */}
      <div className={`${mobileView === "thread" ? "hidden md:flex" : "flex"} w-full shrink-0 flex-col md:w-[300px]`}>
        <ChatSidebar
          chats={chatList}
          selectedId={selectedId}
          panel={panel}
          pendingInvites={pendingIncoming.length}
          canPilot={canCreateSalon}
          canCreateSalon={canCreateSalon}
          onlineIds={onlineIds}
          onSelect={openChat}
          onPanel={setPanel}
          onCreateSalon={() => {
            resetCreateForm();
            setNewOpen(true);
          }}
          canManageChannels={isAdmin}
          onCreateChannel={() => setChannelDialog("create")}
          archived={archivedChats}
          onToggleArchived={toggleArchived}
        >
          {panel === "search" && (
            <SearchPanel
              term={searchTerm}
              results={searchResult}
              chats={chatList}
              invitations={invitations}
              currentUserId={currentUserId}
              onSearch={handleSearchMembers}
              onInvite={handleSendInvite}
              onOpenChat={openChat}
            />
          )}
          {panel === "invites" && <InvitesPanel invitations={pendingIncoming} onRespond={handleRespondInvite} />}
          {panel === "pilotage" && pilotage && <PilotagePanel pilotage={pilotage} onChange={handlePilotageChange} />}
          {panel === "settings" && preferences && (
            <SettingsPanel preferences={preferences} pilotage={pilotage} isAdmin={isAdmin} onChange={handlePrefChange} />
          )}
        </ChatSidebar>
      </div>

      {/* ── Fil ──────────────────────────────────────────────────────── */}
      <main
        className={`${mobileView === "list" ? "hidden md:flex" : "flex"} min-h-0 min-w-0 flex-1 flex-col bg-card`}
        aria-label={selectedChat ? `Conversation : ${selectedChat.display_name}` : "Conversation"}
      >
        {!selectedChat ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <p className="text-xl font-extrabold">Vos échanges, au même endroit</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              Choisissez un canal, un salon ou une discussion à gauche, ou écrivez à un membre de votre Daara.
            </p>
            <button type="button" className="ax-btn ax-btn--primary" onClick={() => setPanel("search")}>
              <span className="ax-btn__label">Écrire à un membre</span>
            </button>
          </div>
        ) : (
          <>
            <header className="relative flex h-14 shrink-0 items-center gap-3 border-b px-3 sm:px-5">
              <button type="button" className="ax-btn ax-btn--ghost ax-btn--icon md:hidden" onClick={() => setMobileView("list")} aria-label="Revenir aux discussions">
                <ArrowLeft size={18} aria-hidden />
              </button>
              {headerIcon}
              <h1 className="truncate text-base font-extrabold">{selectedChat.display_name}</h1>
              {selectedChat.is_muted && <BellOff size={14} className="shrink-0 text-muted-foreground" aria-label="En sourdine" />}
              <span
                className={`hidden min-w-0 flex-1 truncate border-s ps-3 text-[13px] lg:block ${subtitleLive ? "font-medium text-[#4E2E9E]" : "text-muted-foreground"}`}
              >
                {subtitle}
              </span>
              <span className="flex-1 lg:hidden" />

              <div className="relative hidden sm:block">
                <label className="flex w-48 items-center gap-1.5 rounded-lg border bg-[#F7F7F5] px-2.5 py-1.5 focus-within:border-[color:var(--ax-accent)] dark:bg-muted xl:w-56">
                  <Search size={14} className="text-muted-foreground" aria-hidden />
                  <input
                    type="search"
                    value={threadQuery}
                    onChange={(e) => onThreadSearch(e.target.value)}
                    placeholder="Rechercher…"
                    aria-label="Rechercher dans la conversation"
                    className="w-full bg-transparent text-[13px] outline-none"
                  />
                  {threadQuery && (
                    <button type="button" onClick={() => onThreadSearch("")} aria-label="Effacer la recherche" className="text-muted-foreground">
                      <X size={13} aria-hidden />
                    </button>
                  )}
                </label>
                {threadResults && (
                  <div className="absolute right-0 top-10 z-30 max-h-96 w-80 overflow-y-auto rounded-xl border bg-card p-1 shadow-xl">
                    <p className="px-2.5 py-1.5 text-[11px] font-bold tracking-wider text-muted-foreground">
                      {threadResults.length ? `${threadResults.length} RÉSULTAT${threadResults.length > 1 ? "S" : ""}` : "AUCUN RÉSULTAT"}
                    </p>
                    {threadResults.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => {
                          setFocusId(null);
                          requestAnimationFrame(() => setFocusId(r.id));
                          setThreadResults(null);
                        }}
                        className="block w-full rounded-lg px-2.5 py-2 text-left hover:bg-muted"
                      >
                        <span className="flex items-center justify-between gap-2 text-xs">
                          <strong className="truncate">{r.sender.name}</strong>
                          <span className="shrink-0 text-muted-foreground">
                            {new Date(r.sent_at).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })} · {formatTime(r.sent_at)}
                          </span>
                        </span>
                        <span className="line-clamp-2 text-[13px] text-muted-foreground">{r.content}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                className={`ax-btn ax-btn--ghost ax-btn--icon relative ${showInfo ? "text-[#4E2E9E]" : ""}`}
                aria-pressed={showInfo}
                aria-label={
                  chatReports?.length
                    ? `Afficher les membres et les détails — ${chatReports.length} signalement${chatReports.length > 1 ? "s" : ""} à traiter`
                    : "Afficher les membres et les détails"
                }
                onClick={() => setShowInfo((s) => !s)}
              >
                <PanelRight size={18} aria-hidden />
                {chatReports && chatReports.length > 0 && (
                  <span
                    className="ax-badge ax-badge--warning ax-badge--sm pointer-events-none absolute -right-1 -top-1 tabular-nums"
                    aria-hidden
                  >
                    {chatReports.length}
                  </span>
                )}
              </button>
            </header>

            <MessageThread
              chat={selectedChat}
              messages={messages}
              currentUserId={currentUserId}
              canDeleteAny={canDeleteAny}
              typingNames={typingNames}
              loading={loadingThread}
              hasMore={hasMore}
              loadingOlder={loadingOlder}
              unreadFromId={unreadMark.fromId}
              unreadCount={unreadMark.count}
              onLoadOlder={loadOlder}
              onReply={setReplyingTo}
              onReact={handleReact}
              onDelete={handleDelete}
              onRetry={handleRetry}
              onEdit={handleEdit}
              focusId={focusId}
              canPin={canPin}
              onPin={handlePin}
              onReport={setReporting}
              onBlock={handleBlock}
              blockedIds={blockedIds}
              onOpenTerms={() => setTermsOpen(true)}
            />

            {blockedPeerId ? (
              <div className="flex shrink-0 flex-wrap items-center justify-center gap-3 border-t bg-card px-4 py-4 text-sm text-muted-foreground">
                <span className="inline-flex items-center gap-2">
                  <Ban size={15} aria-hidden />
                  Vous avez bloqué ce membre&nbsp;: ses messages sont masqués.
                </span>
                <button
                  type="button"
                  className="ax-btn ax-btn--outline ax-btn--sm"
                  disabled={infoBusy}
                  onClick={() => handleUnblock({ id: blockedPeerId, name: selectedChat.display_name })}
                >
                  <span className="ax-btn__label">Débloquer</span>
                </button>
              </div>
            ) : (
            <Composer
              placeholder={isChannel ? `Publier dans ${selectedChat.display_name}…` : isGroup ? `Écrire dans #${selectedChat.display_name}` : `Écrire à ${selectedChat.display_name}`}
              disabled={loadingThread}
              allowFiles={!pilotage || pilotage.allow_file_sharing !== false}
              replyingTo={replyingTo}
              onCancelReply={() => setReplyingTo(null)}
              members={isGroup ? members : []}
              currentUserId={currentUserId}
              draftKey={String(selectedChat.id)}
              onSend={handleSend}
              onTyping={pushTyping}
              readOnlyNote={readOnlyNote}
            />
            )}
          </>
        )}
      </main>

      {/* ── Membres et détails ─────────────────────────────────────────── */}
      {selectedChat && showInfo && (
        <div className="absolute inset-y-0 right-0 z-30 flex w-full shadow-2xl sm:w-[320px] xl:static xl:z-auto xl:w-auto xl:shadow-none">
          <ConversationInfo
            chat={selectedChat}
            members={members}
            onlineIds={onlineIds}
            currentUserId={currentUserId}
            canManage={canManage}
            isAdmin={isAdmin}
            busy={infoBusy}
            onClose={() => setShowInfo(false)}
            onToggleMute={handleToggleMute}
            onLeave={handleLeave}
            onDelete={handleDeleteSalon}
            onClear={handleClearChat}
            onAddMembers={handleAddMembers}
            onRemoveMember={handleRemoveMember}
            onSetModerator={handleSetModerator}
            onSetAuthor={handleSetAuthor}
            onOpenSettings={() => setChannelDialog("edit")}
            blockedIds={blockedIds}
            onBlock={handleBlock}
            onUnblock={handleUnblock}
            reports={chatReports}
            onResolveReport={handleResolveChatReport}
          />
        </div>
      )}

      {isAdmin && (
        <ChannelSettings
          open={channelDialog !== null}
          mode={channelDialog ?? "create"}
          chat={channelDialog === "edit" ? selectedChat : null}
          onClose={() => setChannelDialog(null)}
          onSaved={afterChannelSaved}
        />
      )}

      {/* ── Création de salon ───────────────────────────────────────── */}
      <Dialog
        open={newOpen}
        onOpenChange={(o) => {
          setNewOpen(o);
          if (!o) resetCreateForm();
        }}
      >
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold">Créer un salon</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-1">
            <div className="space-y-1.5">
              <label htmlFor="salon-name" className="ax-field__label">
                Nom du salon
              </label>
              <input id="salon-name" className="ax-input" placeholder="Ex. Coordination Magal" value={newName} onChange={(e) => setNewName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="invite-mode" className="ax-field__label">
                Qui y entre ?
              </label>
              <select id="invite-mode" className="ax-select" value={inviteMode} onChange={(e) => setInviteMode(e.target.value as ChatInviteMode)}>
                {modeOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            {isAdmin && needsPresetDaara(inviteMode) && daarasForSelect.length > 0 && (
              <div className="space-y-1.5">
                <label htmlFor="preset-daara" className="ax-field__label">
                  Daara cible
                </label>
                <select id="preset-daara" className="ax-select" value={presetDaaraId} onChange={(e) => setPresetDaaraId(e.target.value)}>
                  <option value="">Sélectionner un Daara</option>
                  {daarasForSelect.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name || `Daara #${d.id}`}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {(inviteMode as string) === "by_title" && (
              <fieldset className="space-y-1.5">
                <legend className="ax-field__label">Titres</legend>
                <div className="flex flex-wrap gap-1.5">
                  {titleOptions.length === 0 && <p className="text-xs text-muted-foreground">Chargement…</p>}
                  {titleOptions.map((t) => {
                    const on = titleIds.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setTitleIds((p) => (on ? p.filter((x) => x !== t.id) : [...p, t.id]))}
                        className={`rounded-full border px-2.5 py-1 text-xs font-medium ${on ? "border-[#4E2E9E] bg-[#EEE9FC] text-[#2F1966]" : "hover:bg-muted"}`}
                      >
                        {t.name}
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs text-muted-foreground">Qui reçoit le titre entre dans le salon, qui le perd en sort. Vous pouvez aussi ajouter quelqu&apos;un à la main.</p>
              </fieldset>
            )}
            {inviteMode === "manual" && (
              <div className="space-y-1.5">
                <span className="ax-field__label">Membres à inviter{manualPicked.length ? ` (${manualPicked.length})` : ""}</span>
                <MemberPicker selected={manualPicked} onChange={setManualPicked} heightClass="h-40" />
              </div>
            )}
            {createError && <p className="ax-field__message ax-field__message--error">{createError}</p>}
          </div>
          <DialogFooter className="gap-2 pt-2">
            <button type="button" className="ax-btn ax-btn--ghost" onClick={() => setNewOpen(false)}>
              <span className="ax-btn__label">Annuler</span>
            </button>
            <button type="button" className="ax-btn ax-btn--primary" disabled={isPending} onClick={() => handleCreateChat()}>
              <span className="ax-btn__label">Créer le salon</span>
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {reporting && reportingAuthor && (
        <ReportMessageDialog
          key={reporting.id}
          message={reporting}
          canBlockAuthor={isBlockable(reportingAuthor, currentUserId) && !blockedIds.has(reportingAuthor.id)}
          onClose={() => setReporting(null)}
          onBlockAuthor={blockNow}
        />
      )}
      <TermsDialog open={termsOpen} onLater={onTermsLater} onAccepted={onTermsAccepted} />
      {dialog}
    </div>
  );
}
