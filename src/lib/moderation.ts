/*
 * ═══════════════════════════════════════════════════════════════════════════
 * Signaler, bloquer, conditions d'utilisation — module NEUTRE, sans directive
 * ═══════════════════════════════════════════════════════════════════════════
 * Exigés par l'App Store (règle 1.2) et Google Play pour toute messagerie :
 * signaler un message, bloquer un membre, accepter des conditions avant de
 * prendre la parole, et une administration qui traite sous 24 h.
 *
 * Les formes et les libellés vivent ici, hors du fichier d'actions serveur :
 * un module `"use server"` n'exporte que des fonctions asynchrones.
 *
 * Les règles d'exclusion (`isReportable`) recopient celles du serveur
 * (`comms/moderation.py`, `signaler`) : on ne propose pas un geste que le
 * serveur refusera. Le serveur reste juge.
 */

/** Forme courte d'un membre, telle que `comms` la sérialise. */
export interface UserBrief {
  id: number;
  name: string;
  avatar?: string | null;
  daara_name?: string | null;
  role?: string | null;
  title?: string | null;
}

export type ReportStatus = "open" | "dismissed" | "actioned";
export type ReportAction = "dismiss" | "delete_message" | "remove_from_chat" | "suspend_user";
/** Ce qu'un modérateur de salon peut décider : la suspension reste à l'administration. */
export type SalonReportAction = Exclude<ReportAction, "suspend_user">;
export type ReportReason = "harcelement" | "haine" | "violence" | "sexuel" | "arnaque" | "autre";

export interface Report {
  id: number;
  status: ReportStatus;
  status_label: string;
  reason: ReportReason;
  reason_label: string;
  comment: string;
  /** Le texte du message AU MOMENT du signalement : l'auteur a pu le modifier depuis. */
  content: string;
  message: {
    id: number;
    message_type: string;
    is_deleted: boolean;
    has_file: boolean;
    sent_at: string;
  };
  chat: { id: number; chat_type: "direct" | "group" | "channel"; name: string | null };
  /** `null` pour un modérateur de salon : seul l'administrateur voit qui a signalé. */
  reporter: UserBrief | null;
  reported_user: UserBrief | null;
  /** `accounts.User.Status` de l'auteur : `blocked` = déjà suspendu. */
  reported_user_status: string | null;
  /** Combien de membres ont signalé ce même message. */
  reports_on_message: number;
  action: string | null;
  action_label: string | null;
  resolution_note: string;
  handled_by: UserBrief | null;
  handled_at: string | null;
  created_at: string;
}

export interface ReportContextMessage {
  id: number;
  sender_name: string;
  content: string;
  message_type: string;
  is_deleted: boolean;
  sent_at: string;
  /** Le message signalé lui-même. */
  is_reported: boolean;
}

export interface ReportDetail extends Report {
  context: ReportContextMessage[];
}

export interface ReportList {
  open_count: number;
  results: Report[];
}

export interface BlockedUser {
  user: UserBrief;
  created_at: string;
}

/** Motifs, dans l'ordre du serveur (`MessageReport.Reason`). */
export const REPORT_REASONS: { value: ReportReason; label: string }[] = [
  { value: "harcelement", label: "Harcèlement ou insultes" },
  { value: "haine", label: "Propos haineux" },
  { value: "violence", label: "Menaces ou violence" },
  { value: "sexuel", label: "Contenu sexuel" },
  /* « Arnaque ou publicité » et non « spam » : le mot doit se comprendre de
     tous. Le libellé du serveur (`reason_label`) est remplacé à l'affichage. */
  { value: "arnaque", label: "Arnaque ou publicité" },
  { value: "autre", label: "Autre raison" },
];

/** Le libellé d'un motif, le nôtre d'abord (voir « arnaque »), celui du serveur sinon. */
export function reasonLabel(reason: string, serverLabel?: string | null): string {
  return REPORT_REASONS.find((r) => r.value === reason)?.label ?? serverLabel ?? reason;
}

/*
 * Ce que fait un blocage — UNE phrase, la même partout (confirmation,
 * signalement, panneau d'infos, profil). Elle suit `comms/moderation.py` :
 * l'autre n'est pas prévenu, mais il lit encore mes messages dans les salons.
 */
export const BLOCK_EFFECT =
  "Vous ne verrez plus ses messages, ni en privé ni dans les salons, et il ne pourra plus vous écrire en privé. Il ne reçoit aucune notification de ce blocage. Dans les salons, il peut encore lire vos messages.";

export const BLOCK_EFFECT_PLURAL =
  "Vous ne verrez plus leurs messages, ni en privé ni dans les salons, et ils ne pourront plus vous écrire en privé. Ils ne reçoivent aucune notification de ce blocage. Dans les salons, ils peuvent encore lire vos messages.";

/** Le code que porte un 403 quand les conditions n'ont pas été acceptées. */
export const TERMS_REQUIRED = "terms_required";

/**
 * Un message que je peux signaler : pas le mien, pas un message de
 * l'application (système, carte de Jëf), pas déjà retiré, pas en cours d'envoi.
 */
export function isReportable(
  m: { sender: { id: number }; message_type: string; is_deleted: boolean; local?: unknown },
  currentUserId: number,
): boolean {
  return (
    m.sender.id !== currentUserId &&
    m.message_type !== "system" &&
    m.message_type !== "card" &&
    !m.is_deleted &&
    !m.local
  );
}

// ── Présentation (écrans d'administration) ─────────────────────────────────

/** Couleur du statut : à traiter attend, traité est fait, classé est neutre. */
export const REPORT_STATUS_TONE: Record<ReportStatus, "warning" | "success" | "neutral"> = {
  open: "warning",
  actioned: "success",
  dismissed: "neutral",
};

/** Où le message a été écrit : « Discussion directe », ou le nom du salon ou du canal. */
export function reportPlace(chat: Report["chat"]): string {
  if (chat.chat_type === "direct") return "Discussion directe";
  const name = chat.name?.trim() || (chat.chat_type === "channel" ? "Canal" : "Salon");
  return chat.chat_type === "channel" ? `Canal « ${name} »` : `Salon « ${name} »`;
}

/* Heure de Dakar, explicitement : deux administrateurs (dont la diaspora)
   doivent lire la même heure pour le même signalement. */
const dakarFmt = new Intl.DateTimeFormat("fr-SN", {
  timeZone: "Africa/Dakar",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** « 5 déc. 2026, 14:32 » — heure de Dakar. */
export function formatDakar(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : dakarFmt.format(d);
}

const rtf = new Intl.RelativeTimeFormat("fr", { numeric: "auto" });
const UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ["year", 31_536_000_000],
  ["month", 2_592_000_000],
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
];

/** « il y a 3 heures », « à l'instant ». */
export function formatRelative(iso: string | null | undefined, now: number): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const diff = d.getTime() - now;
  for (const [unit, ms] of UNITS) {
    if (Math.abs(diff) >= ms) return rtf.format(Math.round(diff / ms), unit);
  }
  return "à l'instant";
}

/**
 * « par Awa Diop », ou « par Awa Diop (modérateur du salon) » quand la
 * décision vient d'un modérateur et non de l'administration (Q4, 2026-12-06).
 */
export function handledByLabel(user: UserBrief | null): string {
  if (!user) return "par un compte supprimé";
  return user.role === "admin" ? `par ${user.name}` : `par ${user.name} (modérateur du salon)`;
}

/** On ne bloque jamais l'administration : c'est elle qui traite les signalements. */
export function isBlockable(user: { id: number; role?: string | null }, currentUserId: number): boolean {
  return user.id !== currentUserId && user.role !== "admin";
}
