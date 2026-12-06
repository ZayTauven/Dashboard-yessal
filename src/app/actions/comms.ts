"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { stripEmptyFiles } from "@/lib/form-data";
import { messageForErrors, type JsonPayload } from "@/lib/api-result";

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000";

async function getAuthHeader(): Promise<HeadersInit | undefined> {
  const cookiesList = await cookies();
  const token = cookiesList.get("session-yessal")?.value;
  return token ? { Authorization: `Bearer ${token}` } : undefined;
}

/** Le `code` machine d'une erreur DRF (`terms_required`…), s'il y en a un. */
function errorCode(body: unknown): string | undefined {
  if (!body || typeof body !== "object") return undefined;
  const code = (body as { code?: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

export async function getChats() {
  try {
    const res = await fetch(`${BACKEND_URL}/api/comms/`, {
      cache: 'no-store',
      headers: await getAuthHeader(),
    });

    if (!res.ok) {
      return { error: "Erreur lors de la récupération des discussions.", data: [] };
    }
    
    const raw = await res.json();
    const data = Array.isArray(raw) ? raw : raw?.results ?? [];
    return { data };
  } catch (err) {
    console.error(err);
    return { error: "Erreur de connexion au serveur backend.", data: [] };
  }
}

/**
 * Ne fait rien, et c'est son rôle : une action serveur passe par le middleware,
 * qui renouvelle le jeton d'accès. `/api/chat/upload` n'y passe pas : sans cet
 * appel préalable, une fenêtre ouverte depuis plus d'une heure verrait sa vidéo
 * refusée à la fin d'un long envoi.
 */
export async function renewChatSession() {
  return true;
}

export async function sendChatMessage(formData: FormData) {
  /* Garde-fou de frontiere, PAS un correctif : aucun appelant actuel n'envoie
     de fichier vide — tous construisent leur FormData a la main, sous garde
     (`if (file) …`). Le filtre est ici pour le jour ou ce formulaire passera
     en soumission native (`<form action={…}>`), ou le navigateur inclut TOUS
     les champs, y compris un champ fichier non rempli. C'est ce qui rendait
     impossible la creation d'un article sans banniere — voir lib/form-data.ts. */
  const body = stripEmptyFiles(formData);

  try {
    const res = await fetch(`${BACKEND_URL}/api/comms/messages/`, {
      method: "POST",
      headers: {
        ...(await getAuthHeader() as Record<string, string>),
      },
      body,
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      /* `code` : `terms_required` quand les conditions d'utilisation n'ont pas
         été acceptées — l'écran les propose, puis renvoie le message. */
      /* `status` : un 403 autre que les conditions est un refus définitif
         (« Ce message n'a pas pu être remis. ») — pas de « Réessayer ». */
      return {
        error: messageForErrors(err, "Impossible d'envoyer le message."),
        code: errorCode(err),
        status: res.status,
      };
    }

    /* Pas de `revalidatePath` : l'écran tient son état côté client, et
       revalider relançait TOUT le rendu serveur de la page — annuaire et
       Daaras compris — à chaque message envoyé. */
    return { success: true, data: await res.json() };
  } catch (err) {
    console.error(err);
    return { error: "Erreur de connexion au serveur backend." };
  }
}

export async function deleteMessage(messageId: number) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/comms/messages/${messageId}/`, {
      method: "DELETE",
      headers: await getAuthHeader(),
    });
    if (!res.ok) {
      return { error: "Impossible de supprimer le message." };
    }
    return { success: true };
  } catch (err) {
    console.error(err);
    return { error: "Erreur de connexion au serveur backend." };
  }
}

export async function toggleMessageReaction(messageId: number, emoji: string) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/comms/messages/${messageId}/react/`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(await getAuthHeader() as Record<string, string>),
      },
      body: JSON.stringify({ emoji }),
    });
    if (!res.ok) {
      return { error: "Impossible d'ajouter la réaction." };
    }
    return { success: true, data: await res.json() };
  } catch (err) {
    console.error(err);
    return { error: "Erreur de connexion au serveur backend." };
  }
}

export async function markChatAsRead(chatId: string) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/comms/${chatId}/read/`, {
      method: "POST",
      headers: await getAuthHeader(),
    });
    if (!res.ok) {
      return { error: "Erreur lors du marquage comme lu." };
    }
    return { success: true };
  } catch (err) {
    console.error(err);
    return { error: "Erreur de connexion." };
  }
}

export async function getChatMembers(chatId: string) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/comms/${chatId}/members/`, {
      cache: "no-store",
      headers: await getAuthHeader(),
    });
    if (!res.ok) {
      return { error: "Impossible de charger les membres.", data: [] };
    }
    return { data: await res.json() };
  } catch (err) {
    console.error(err);
    return { error: "Erreur de connexion.", data: [] };
  }
}

/** `pour: "salon"` : la préférence consultée est celle des invitations aux salons. */
export async function searchMembers(query: string, pour?: "salon") {
  try {
    const suite = pour ? `&pour=${pour}` : "";
    const res = await fetch(`${BACKEND_URL}/api/comms/search-members/?q=${encodeURIComponent(query)}${suite}`, {
      cache: "no-store",
      headers: await getAuthHeader(),
    });
    if (!res.ok) {
      return { error: "Erreur lors de la recherche.", data: [] };
    }
    return { data: await res.json() };
  } catch (err) {
    console.error(err);
    return { error: "Erreur de connexion.", data: [] };
  }
}

export async function getInvitations() {
  try {
    const res = await fetch(`${BACKEND_URL}/api/comms/invitations/`, {
      cache: "no-store",
      headers: await getAuthHeader(),
    });
    if (!res.ok) {
      return { error: "Erreur lors du chargement des invitations.", data: [] };
    }
    const raw = await res.json();
    return { data: Array.isArray(raw) ? raw : raw?.results ?? [] };
  } catch (err) {
    console.error(err);
    return { error: "Erreur de connexion.", data: [] };
  }
}

export async function createInvitation(recipientId: number) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/comms/invitations/`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(await getAuthHeader() as Record<string, string>),
      },
      body: JSON.stringify({ recipient: recipientId }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return { error: messageForErrors(err, "Impossible d'envoyer l'invitation.") };
    }
    return { success: true, data: await res.json() };
  } catch (err) {
    console.error(err);
    return { error: "Erreur de connexion." };
  }
}

export async function respondToInvitation(invitationId: number, accept: boolean) {
  try {
    const endpoint = accept ? 'accept' : 'decline';
    const res = await fetch(`${BACKEND_URL}/api/comms/invitations/${invitationId}/${endpoint}/`, {
      method: "POST",
      headers: await getAuthHeader(),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return { error: messageForErrors(err, "Action impossible.") };
    }
    revalidatePath("/dashboard/chat");
    return { success: true, data: await res.json() };
  } catch (err) {
    console.error(err);
    return { error: "Erreur de connexion." };
  }
}

export async function getMessagingPreferences() {
  try {
    const res = await fetch(`${BACKEND_URL}/api/comms/preferences/`, {
      cache: "no-store",
      headers: await getAuthHeader(),
    });
    if (!res.ok) {
      return { error: "Impossible de charger les préférences.", data: null };
    }
    return { data: await res.json() };
  } catch (err) {
    console.error(err);
    return { error: "Erreur de connexion.", data: null };
  }
}

export async function updateMessagingPreferences(payload: JsonPayload) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/comms/preferences/`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...(await getAuthHeader() as Record<string, string>),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return { error: messageForErrors(err, "Impossible de sauvegarder les préférences.") };
    }
    return { success: true, data: await res.json() };
  } catch (err) {
    console.error(err);
    return { error: "Erreur de connexion." };
  }
}

export async function getPilotageConfig(daaraId?: number) {
  try {
    const url = daaraId 
      ? `${BACKEND_URL}/api/comms/pilotage/?daara_id=${daaraId}` 
      : `${BACKEND_URL}/api/comms/pilotage/`;
    const res = await fetch(url, {
      cache: "no-store",
      headers: await getAuthHeader(),
    });
    if (!res.ok) {
      return { error: "Impossible de charger le pilotage.", data: null };
    }
    return { data: await res.json() };
  } catch (err) {
    console.error(err);
    return { error: "Erreur de connexion.", data: null };
  }
}

export async function updatePilotageConfig(payload: JsonPayload) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/comms/pilotage/`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...(await getAuthHeader() as Record<string, string>),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return { error: messageForErrors(err, "Action impossible.") };
    }
    return { success: true, data: await res.json() };
  } catch (err) {
    console.error(err);
    return { error: "Erreur de connexion." };
  }
}

export async function getPusherAuthSignature(channelName: string, socketId: string) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/comms/pusher/auth/`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(await getAuthHeader() as Record<string, string>),
      },
      body: JSON.stringify({ channel_name: channelName, socket_id: socketId }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return { error: messageForErrors(err, "Authentification Pusher impossible.") };
    }
    return await res.json();
  } catch (err) {
    console.error(err);
    return { error: "Erreur de connexion au serveur d'authentification." };
  }
}

export type ChatInviteMode =
  | "manual"
  | "daara_all"
  | "daara_members"
  | "daara_collectors"
  | "daara_chefs"
  | "global_chefs"
  | "global_collectors";

export async function createChat(payload: {
  name: string;
  daara_id?: number | null;
  invite_mode?: ChatInviteMode;
  preset_daara_id?: number | null;
  manual_user_ids?: number[];
  campaign_id?: number | null;
  /** Un salon par titre : ses membres suivent le titre (administration seulement). */
  title_ids?: number[];
}) {
  const trimmed = payload.name.trim();
  if (!trimmed) {
    return { error: "Indiquez un nom pour le salon." };
  }
  try {
    const body: Record<string, unknown> = {
      name: trimmed,
      invite_mode: payload.invite_mode ?? "manual",
    };
    if (payload.daara_id != null) body.daara_id = payload.daara_id;
    if (payload.preset_daara_id != null)
      body.preset_daara_id = payload.preset_daara_id;
    if (payload.manual_user_ids?.length)
      body.manual_user_ids = payload.manual_user_ids;
    if (payload.campaign_id != null) body.campaign_id = payload.campaign_id;
    if (payload.title_ids?.length) body.title_ids = payload.title_ids;

    const res = await fetch(`${BACKEND_URL}/api/comms/`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(await getAuthHeader() as Record<string, string>),
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return {
        error:
          messageForErrors(err, "Impossible de créer le salon."),
        code: errorCode(err),
      };
    }
    revalidatePath("/dashboard/chat");
    return { success: true, data: await res.json() };
  } catch (err) {
    console.error(err);
    return { error: "Erreur de connexion au serveur backend." };
  }
}

/**
 * Une page du fil, en remontant : les `limit` derniers messages, ou ceux qui
 * précèdent `before`. L'écran ne charge plus tout l'historique d'un salon de
 * Daara à l'ouverture.
 */
export async function getMessagesPage(chatId: number, before?: number, limit = 40) {
  const params = new URLSearchParams({ chat: String(chatId), limit: String(limit) });
  if (before) params.set("before", String(before));
  try {
    const res = await fetch(`${BACKEND_URL}/api/comms/messages/?${params}`, {
      cache: "no-store",
      headers: await getAuthHeader(),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return { error: messageForErrors(err, "Impossible de charger les messages."), data: [], hasMore: false };
    }
    const raw = await res.json();
    return { data: raw.results ?? [], hasMore: Boolean(raw.has_more) };
  } catch (err) {
    console.error(err);
    return { error: "Erreur de connexion.", data: [], hasMore: false };
  }
}

async function postChatAction(path: string, payload: JsonPayload | null, fallback: string) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/comms/${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(await getAuthHeader() as Record<string, string>),
      },
      body: payload ? JSON.stringify(payload) : undefined,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { error: messageForErrors(body, fallback) };
    return { success: true, data: body };
  } catch (err) {
    console.error(err);
    return { error: "Erreur de connexion au serveur backend." };
  }
}

export async function toggleChatMute(chatId: number) {
  return postChatAction(`${chatId}/mute/`, null, "Impossible de changer la sourdine.");
}

export async function leaveChat(chatId: number) {
  return postChatAction(`${chatId}/leave/`, null, "Impossible de quitter le salon.");
}

/** « Supprimer la discussion » d'un tête-à-tête, chez moi seulement (comme WhatsApp). */
export async function clearChat(chatId: number) {
  return postChatAction(`${chatId}/clear/`, null, "Impossible de supprimer la discussion.");
}

/** Supprimer un salon, messages et fichiers compris — l'administration seulement. */
export async function deleteChat(chatId: number) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/comms/${chatId}/`, {
      method: "DELETE",
      headers: await getAuthHeader(),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      return { error: messageForErrors(body, "Impossible de supprimer le salon.") };
    }
    return { success: true };
  } catch (err) {
    console.error(err);
    return { error: "Erreur de connexion au serveur backend." };
  }
}

export async function addChatMembers(chatId: number, userIds: number[]) {
  return postChatAction(`${chatId}/add-members/`, { user_ids: userIds }, "Impossible d'ajouter ces membres.");
}

export async function removeChatMember(chatId: number, userId: number) {
  return postChatAction(`${chatId}/remove-member/`, { user_id: userId }, "Impossible de retirer ce membre.");
}

export async function setChatModerator(chatId: number, userId: number, isModerator: boolean) {
  return postChatAction(
    `${chatId}/moderators/`,
    { user_id: userId, is_moderator: isModerator },
    "Impossible de changer la modération.",
  );
}

/** Corriger son propre message texte. */
export async function editMessage(messageId: number, content: string) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/comms/messages/${messageId}/`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...(await getAuthHeader() as Record<string, string>) },
      body: JSON.stringify({ content }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { error: messageForErrors(body, "Impossible de modifier le message.") };
    return { success: true, data: body };
  } catch (err) {
    console.error(err);
    return { error: "Erreur de connexion au serveur backend." };
  }
}

/** Les messages d'une conversation qui contiennent `q`. */
export async function searchMessages(chatId: number, q: string) {
  const params = new URLSearchParams({ chat: String(chatId), q });
  try {
    const res = await fetch(`${BACKEND_URL}/api/comms/messages/?${params}`, {
      cache: "no-store",
      headers: await getAuthHeader(),
    });
    if (!res.ok) return { error: "Recherche impossible.", data: [] };
    const raw = await res.json();
    return { data: Array.isArray(raw) ? raw : raw.results ?? [] };
  } catch (err) {
    console.error(err);
    return { error: "Erreur de connexion.", data: [] };
  }
}

/** Désigner (ou retirer) un auteur d'un canal — administrateurs seulement. */
export async function setChannelAuthor(chatId: number, userId: number, canPost: boolean) {
  return postChatAction(`${chatId}/authors/`, { user_id: userId, can_post: canPost }, "Impossible de changer les auteurs du canal.");
}

/** Le total des non-lus (hors sourdine), pour la pastille du menu. */
export async function getUnreadSummary(): Promise<{ total?: number; chats?: number; error?: string }> {
  try {
    const res = await fetch(`${BACKEND_URL}/api/comms/unread/`, { cache: "no-store", headers: await getAuthHeader() });
    if (!res.ok) return { error: "Compteur indisponible." };
    return await res.json();
  } catch {
    return { error: "Erreur de connexion." };
  }
}

// ── Gestion des canaux par l'administration (2026-10-30) ───────────────────

export type ChannelSettingsPayload = {
  name?: string;
  description?: string;
  icon?: string;
  push_enabled?: boolean;
  show_names?: boolean;
  show_amounts?: boolean;
  /** `null` : tout le Kourel. */
  audience?: { titles?: number[]; ldds?: number[]; daaras?: number[]; roles?: string[] } | null;
};

/** Créer un canal du Kourel, pour tous ou pour une audience ciblée. */
export async function createChannel(payload: ChannelSettingsPayload) {
  return postChatAction("channels/", payload, "Impossible de créer le canal.");
}

/** Réglages d'un canal (ou d'un salon par titre). */
export async function updateChatSettings(chatId: number, payload: ChannelSettingsPayload) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/comms/${chatId}/settings/`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...(await getAuthHeader() as Record<string, string>) },
      body: JSON.stringify(payload),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { error: messageForErrors(body, "Impossible d'enregistrer les réglages.") };
    return { success: true, data: body };
  } catch (err) {
    console.error(err);
    return { error: "Erreur de connexion au serveur backend." };
  }
}

/** Archiver ou réactiver un fil. Historique conservé. */
export async function archiveChat(chatId: number, archived: boolean) {
  return postChatAction(`${chatId}/archive/`, { archived }, archived ? "Impossible d'archiver." : "Impossible de réactiver.");
}

/** Épingler un message en tête du fil, ou désépingler (`null`). */
export async function pinMessage(chatId: number, messageId: number | null) {
  return postChatAction(`${chatId}/pin/`, { message_id: messageId }, "Impossible d'épingler ce message.");
}

/** Les fils archivés — l'administration seulement. */
export async function getArchivedChats() {
  try {
    const res = await fetch(`${BACKEND_URL}/api/comms/?archives=1`, { cache: "no-store", headers: await getAuthHeader() });
    if (!res.ok) return { error: "Archives indisponibles.", data: [] };
    const raw = await res.json();
    const rows: { archived_at?: string | null }[] = Array.isArray(raw) ? raw : raw?.results ?? [];
    return { data: rows.filter((c) => c.archived_at) };
  } catch {
    return { error: "Erreur de connexion.", data: [] };
  }
}

export type AudienceOptions = {
  titles: { id: number; name: string }[];
  ldds: { id: number; name: string }[];
  daaras: { id: number; name: string; ldd?: number | null }[];
};

/** Les listes des sélecteurs d'audience : titres, LDD, Daaras. */
export async function getAudienceOptions(): Promise<AudienceOptions> {
  const headers = await getAuthHeader();
  const lire = async (path: string) => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/${path}`, { cache: "no-store", headers });
      if (!res.ok) return [];
      const raw = await res.json();
      return (Array.isArray(raw) ? raw : raw?.results ?? []) as { id: number; name: string; ldd?: number | null }[];
    } catch {
      return [];
    }
  };
  const [titles, ldds, daaras] = await Promise.all([lire("titles/"), lire("ldd/?page_size=1000"), lire("daara/?page_size=1000")]);
  const tri = <T extends { name: string }>(l: T[]) => [...l].sort((a, b) => a.name.localeCompare(b.name, "fr"));
  return {
    titles: tri(titles.map(({ id, name }) => ({ id, name }))),
    ldds: tri(ldds.map(({ id, name }) => ({ id, name }))),
    daaras: tri(daaras.map(({ id, name, ldd }) => ({ id, name, ldd: ldd ?? null }))),
  };
}
