"use server";

/*
 * ═══════════════════════════════════════════════════════════════════════════
 * Signaler, bloquer, conditions d'utilisation, traitement des signalements
 * ═══════════════════════════════════════════════════════════════════════════
 * Formes et libellés : `lib/moderation.ts`. Les messages d'erreur du serveur
 * sont rendus TELS QUELS (`messageForErrors`) : « Ce signalement a déjà été
 * traité. », « On ne bloque pas l'administration du Kourel… » disent mieux que
 * nous ce qui s'est passé.
 */

import { cookies } from "next/headers";
import { messageForErrors, messageForStatus, type ApiResult } from "@/lib/api-result";
import type {
  BlockedUser,
  Report,
  ReportAction,
  ReportDetail,
  ReportList,
  ReportReason,
  SalonReportAction,
  UserBrief,
} from "@/lib/moderation";

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000";

async function getAuthHeader(): Promise<Record<string, string>> {
  const token = (await cookies()).get("session-yessal")?.value;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** Appel JSON commun : `status` conservé, message du serveur relayé. */
async function call<T>(
  path: string,
  fallback: string,
  init: { method?: "GET" | "POST" | "DELETE"; body?: Record<string, unknown> } = {},
): Promise<ApiResult<T>> {
  try {
    const res = await fetch(`${BACKEND_URL}/api/${path}`, {
      method: init.method ?? "GET",
      cache: "no-store",
      headers: {
        ...(await getAuthHeader()),
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        error: messageForErrors(body, messageForStatus(res.status, fallback)),
        status: res.status,
        unauthorized: res.status === 401,
      };
    }
    return { data: body as T, status: res.status };
  } catch (err) {
    console.error(`moderation ${path}:`, err);
    return { error: messageForStatus(0, fallback), status: 0 };
  }
}

// ── Administration ─────────────────────────────────────────────────────────

export async function getReports(status: "open" | "handled" | "all" = "open") {
  return call<ReportList>(`comms/reports/?status=${status}`, "Impossible de charger les signalements.");
}

export async function getReport(id: number) {
  return call<ReportDetail>(`comms/reports/${id}/`, "Impossible de charger ce signalement.");
}

export async function resolveReport(id: number, action: ReportAction, note?: string) {
  const body: Record<string, unknown> = { action };
  if (note?.trim()) body.note = note.trim();
  return call<ReportDetail>(`comms/reports/${id}/resolve/`, "Impossible de traiter ce signalement.", {
    method: "POST",
    body,
  });
}

/** Le seul compteur des signalements à traiter, pour la pastille du menu. */
export async function getOpenReportsCount(): Promise<number> {
  const res = await getReports("open");
  return res.data?.open_count ?? 0;
}

// ── Modérateurs d'un salon (Q4, 2026-12-06) ────────────────────────────────
/*
 * Les signalements ouverts du salon, un par message, sans le nom de qui a
 * signalé. Ni les messages du modérateur lui-même, ni ceux d'un
 * administrateur : le serveur les écarte. 403 pour qui ne modère pas.
 */

export async function getChatReports(chatId: number) {
  return call<ReportList>(`comms/${chatId}/reports/`, "Impossible de charger les signalements du salon.");
}

export async function resolveChatReport(chatId: number, reportId: number, action: SalonReportAction, note?: string) {
  const body: Record<string, unknown> = { action };
  if (note?.trim()) body.note = note.trim();
  return call<Report>(`comms/${chatId}/reports/${reportId}/resolve/`, "Impossible de traiter ce signalement.", {
    method: "POST",
    body,
  });
}

// ── Membre ─────────────────────────────────────────────────────────────────

export async function reportMessage(messageId: number, reason: ReportReason, comment?: string) {
  const body: Record<string, unknown> = { reason };
  if (comment?.trim()) body.comment = comment.trim();
  return call<{ id: number; detail: string }>(
    `comms/messages/${messageId}/report/`,
    "Impossible d'envoyer le signalement.",
    { method: "POST", body },
  );
}

export async function getBlocks() {
  const res = await call<BlockedUser[] | { results?: BlockedUser[] }>(
    "comms/blocks/",
    "Impossible de charger les membres bloqués.",
  );
  if (!res.data) return { ...res, data: undefined } as ApiResult<BlockedUser[]>;
  const rows = Array.isArray(res.data) ? res.data : res.data.results ?? [];
  return { ...res, data: rows } as ApiResult<BlockedUser[]>;
}

export async function blockUser(userId: number) {
  return call<{ detail: string; user: UserBrief }>("comms/blocks/", "Impossible de bloquer ce membre.", {
    method: "POST",
    body: { user: userId },
  });
}

export async function unblockUser(userId: number) {
  return call<{ detail?: string }>(`comms/blocks/${userId}/`, "Impossible de débloquer ce membre.", {
    method: "DELETE",
  });
}

export async function acceptTerms() {
  return call<{ terms_accepted_at: string }>("profile/accept-terms/", "Impossible d'enregistrer votre accord.", {
    method: "POST",
  });
}
