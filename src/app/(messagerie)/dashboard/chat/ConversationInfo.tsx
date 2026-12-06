"use client";

/**
 * Le panneau de droite : qui est là, et les gestes sur la conversation.
 *
 * Comme sur la maquette validée le 2026-10-29, les membres sont rangés par
 * TITRE (AMIR, DIEUWRIGNE…) — la manière dont le Kourel se reconnaît — avec
 * la coordination en tête. Dans un canal, on ne liste pas tout le Kourel : on
 * montre ses auteurs, et l'administrateur les désigne d'ici.
 *
 * Dans un salon, ses modérateurs (le créateur d'office) ajoutent, retirent et
 * nomment d'autres modérateurs — `chat.can_moderate` dit si l'on en est.
 */
import { useMemo, useState } from "react";
import { Ban, Bell, BellOff, LogOut, PenLine, Settings2, Shield, ShieldCheck, Trash2, UserMinus, UserPlus, X } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { chatIcon } from "./ChannelIcons";
import { initials, roleLabel } from "./format";
import { MemberPicker } from "./MemberPicker";
import {
  BLOCK_EFFECT,
  formatDakar,
  isBlockable,
  reasonLabel,
  type Report,
  type SalonReportAction,
} from "@/lib/moderation";
import type { ChatMember, ChatRow, DirectorySearchUser } from "./types";

const STAFF = new Set(["admin", "chef_daara"]);

export function ConversationInfo({
  chat,
  members,
  onlineIds,
  currentUserId,
  canManage,
  isAdmin,
  busy,
  onClose,
  onToggleMute,
  onLeave,
  onDelete,
  onClear,
  onAddMembers,
  onRemoveMember,
  onSetModerator,
  onSetAuthor,
  onOpenSettings,
  blockedIds,
  onBlock,
  onUnblock,
  reports = null,
  onResolveReport,
}: {
  chat: ChatRow;
  members: ChatMember[];
  onlineIds: Set<number>;
  currentUserId: number;
  /** Modérer ce salon : ajouter, retirer, nommer. */
  canManage: boolean;
  isAdmin: boolean;
  busy: boolean;
  onClose: () => void;
  onToggleMute: () => void;
  onLeave: () => void;
  /** Supprimer le salon — l'administration. */
  onDelete: () => void;
  /** « Supprimer la discussion » d'un tête-à-tête, chez moi seulement. */
  onClear: () => void;
  onAddMembers: (ids: number[]) => Promise<boolean>;
  onRemoveMember: (member: ChatMember) => void;
  onSetModerator: (member: ChatMember, isModerator: boolean) => void;
  onSetAuthor: (userId: number, canPost: boolean) => Promise<boolean>;
  /** Les réglages du canal ou du salon par titre — administration. */
  onOpenSettings: () => void;
  /** Les membres que j'ai bloqués. */
  blockedIds: Set<number>;
  onBlock: (user: { id: number; name: string }) => void;
  onUnblock: (user: { id: number; name: string }) => void;
  /** Signalements ouverts du salon (modérateurs) ; `null` : pas modérateur, ou pas encore chargés. */
  reports?: Report[] | null;
  onResolveReport?: (report: Report, action: SalonReportAction) => void;
}) {
  const [picking, setPicking] = useState<"members" | "author" | null>(null);
  const [picked, setPicked] = useState<DirectorySearchUser[]>([]);
  const isGroup = chat.chat_type === "group";
  const isChannel = chat.chat_type === "channel";
  const isJefs = isChannel && chat.channel_kind === "jefs";
  /* Tout canal qui n'est pas celui des Jëfs a des auteurs désignés. */
  const hasAuthors = isChannel && !isJefs;
  const isTitleSalon = isGroup && !!chat.audience && Object.values(chat.audience).some((v) => v && v.length);
  const ChatIcon = chatIcon(chat);

  /* Coordination d'abord, puis un groupe par titre, puis les membres sans titre. */
  const sections = useMemo(() => {
    const byKey = new Map<string, ChatMember[]>();
    for (const m of members) {
      const key = STAFF.has(m.role ?? "") ? "0|Coordination" : m.title ? `1|${m.title.toUpperCase()}` : "2|Membres";
      byKey.set(key, [...(byKey.get(key) ?? []), m]);
    }
    return [...byKey.entries()]
      .sort(([a], [b]) => a.localeCompare(b, "fr"))
      .map(([key, list]) => ({
        label: key.split("|")[1],
        list: list.sort((a, b) => Number(onlineIds.has(b.id)) - Number(onlineIds.has(a.id)) || a.name.localeCompare(b.name, "fr")),
      }));
  }, [members, onlineIds]);

  const memberIds = useMemo(() => new Set(members.map((m) => m.id)), [members]);
  const other = chat.chat_type === "direct" ? members.find((m) => m.id !== currentUserId) : null;

  /* Mêmes règles que `remove_member` côté serveur. */
  const canRemove = (m: ChatMember) =>
    canManage &&
    m.id !== currentUserId &&
    !(isTitleSalon && m.par_audience) &&
    (isAdmin || (!m.is_moderator && m.role !== "admin"));

  /* « Retirer l'auteur du salon » : pas pour un modérateur du salon ni pour
     qui y est par son titre — le serveur le refuserait (400). */
  const canRemoveAuthor = (r: Report) => {
    if (!r.reported_user) return false;
    const m = members.find((x) => x.id === r.reported_user?.id);
    /* Déjà sorti du salon : rien à retirer. */
    if (!m) return false;
    return !m.is_moderator && !(isTitleSalon && m.par_audience);
  };

  const closePicker = () => {
    setPicking(null);
    setPicked([]);
  };

  return (
    <aside className="flex h-full w-full flex-col border-l bg-[#FBFAF8] dark:bg-card xl:w-[280px]" aria-label="Informations sur la conversation">
      <div className="flex items-center justify-between px-4 py-3">
        <h3 className="text-sm font-bold">{isChannel ? "À propos du canal" : isGroup ? "Membres du salon" : "Détails"}</h3>
        <button type="button" onClick={onClose} className="ax-btn ax-btn--ghost ax-btn--icon ax-btn--sm" aria-label="Fermer le panneau">
          <X size={16} aria-hidden />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {/* En tête du panneau : un signalement attend une décision des
            modérateurs (Q4 du Kourel, 2026-12-06). Le nom de qui a signalé
            n'est jamais montré ici. */}
        {isGroup && canManage && reports && (
          <section id="signalements" className="border-b px-3 pb-3" aria-labelledby="signalements-titre">
            <h4 id="signalements-titre" className="flex items-center gap-2 px-2 pb-2 text-[11px] font-bold tracking-wider text-muted-foreground">
              SIGNALEMENTS À TRAITER
              {reports.length > 0 && (
                <span className="ax-badge ax-badge--warning ax-badge--sm tabular-nums">{reports.length}</span>
              )}
            </h4>
            {reports.length === 0 ? (
              <p className="px-2 text-xs text-muted-foreground">Aucun signalement à traiter.</p>
            ) : (
              <ul className="space-y-2">
                {reports.map((r) => {
                  const n = r.reports_on_message;
                  const excerpt = r.content?.trim() || (r.message.has_file ? "Pièce jointe" : "Message sans texte");
                  return (
                    <li key={r.id} className="rounded-lg border bg-card px-3 py-2.5">
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                        <span className="ax-badge ax-badge--neutral ax-badge--sm">{reasonLabel(r.reason, r.reason_label)}</span>
                        <span>{formatDakar(r.created_at)}</span>
                      </p>
                      <p className="mt-1.5 line-clamp-3 text-sm break-words">{excerpt}</p>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {r.reported_user?.name ?? "Compte supprimé"} · signalé par {n} membre{n > 1 ? "s" : ""}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {!r.message.is_deleted && (
                          <button
                            type="button"
                            className="ax-btn ax-btn--outline ax-btn--sm"
                            disabled={busy}
                            onClick={() => onResolveReport?.(r, "delete_message")}
                          >
                            <span className="ax-btn__label">Retirer le message</span>
                          </button>
                        )}
                        {canRemoveAuthor(r) && (
                          <button
                            type="button"
                            className="ax-btn ax-btn--ghost-danger ax-btn--sm"
                            disabled={busy}
                            onClick={() => onResolveReport?.(r, "remove_from_chat")}
                          >
                            <span className="ax-btn__label">Retirer l&apos;auteur du salon</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="ax-btn ax-btn--ghost ax-btn--sm"
                          disabled={busy}
                          onClick={() => onResolveReport?.(r, "dismiss")}
                        >
                          <span className="ax-btn__label">Classer</span>
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="px-2 pt-2 text-[11px] text-muted-foreground">
              Les signalements graves (suspension de compte) restent à l&apos;administration.
            </p>
          </section>
        )}

        <div className="flex flex-col items-center gap-2 px-4 pb-4 pt-2 text-center">
          <Avatar className="h-16 w-16">
            {chat.avatar ? <AvatarImage src={chat.avatar} alt="" /> : null}
            <AvatarFallback className={isChannel || isGroup ? "bg-[#EEE9FC] text-[#4E2E9E]" : "bg-[#7954D4] text-xl font-bold text-white"}>
              {isChannel || isGroup ? <ChatIcon size={26} aria-hidden /> : initials(chat.display_name)}
            </AvatarFallback>
          </Avatar>
          <p className="text-base font-bold">{chat.display_name}</p>
          <p className="text-xs text-muted-foreground">
            {isChannel
              ? chat.description || "Canal du Kourel"
              : isGroup
                ? `Salon · ${members.length || chat.members_count || 0} membre${(members.length || chat.members_count || 0) > 1 ? "s" : ""}`
                : [other?.title, roleLabel(other?.role), other?.daara_name].filter(Boolean).join(" · ") || "Discussion privée"}
          </p>

          <div className="mt-1 flex flex-wrap justify-center gap-2">
            <button type="button" className="ax-btn ax-btn--outline ax-btn--sm" onClick={onToggleMute} disabled={busy}>
              {chat.is_muted ? <Bell size={14} aria-hidden /> : <BellOff size={14} aria-hidden />}
              <span className="ax-btn__label">{chat.is_muted ? "Réactiver" : "Sourdine"}</span>
            </button>
            {isGroup && canManage && (
              <button type="button" className="ax-btn ax-btn--outline ax-btn--sm" onClick={() => setPicking("members")}>
                <UserPlus size={14} aria-hidden />
                <span className="ax-btn__label">Ajouter</span>
              </button>
            )}
            {isAdmin && (isChannel || isTitleSalon) && (
              <button type="button" className="ax-btn ax-btn--outline ax-btn--sm" onClick={onOpenSettings}>
                <Settings2 size={14} aria-hidden />
                <span className="ax-btn__label">Réglages</span>
              </button>
            )}
            {hasAuthors && isAdmin && (
              <button type="button" className="ax-btn ax-btn--outline ax-btn--sm" onClick={() => setPicking("author")}>
                <PenLine size={14} aria-hidden />
                <span className="ax-btn__label">Désigner un auteur</span>
              </button>
            )}
          </div>
          {chat.is_muted && <p className="text-[11px] text-muted-foreground">Aucune notification pour ce fil.</p>}
          {chat.archived_at && (
            <p className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">Archivé — lecture seule</p>
          )}
          {isTitleSalon && <p className="text-[11px] text-muted-foreground">Ses membres suivent le titre : qui le reçoit y entre, qui le perd en sort.</p>}
        </div>

        {isChannel ? (
          <div className="border-t px-3 py-3">
            <p className="px-2 pb-2 text-[11px] font-bold tracking-wider text-muted-foreground">
              {hasAuthors ? `AUTEURS — ${members.length}` : "QUI PUBLIE ICI"}
            </p>
            {hasAuthors ? (
              <ul className="space-y-0.5">
                {members.map((m) => (
                  <li key={m.id} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5">
                    <Avatar className="h-8 w-8">
                      {m.avatar ? <AvatarImage src={m.avatar} alt="" /> : null}
                      <AvatarFallback className="bg-[#2F1966] text-[10px] font-bold text-white">{initials(m.name)}</AvatarFallback>
                    </Avatar>
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{m.name}</span>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => onSetAuthor(m.id, false)}
                        className="rounded p-1 text-muted-foreground hover:text-[color:var(--ax-viz-red)]"
                        aria-label={`Retirer ${m.name} des auteurs`}
                      >
                        <UserMinus size={15} aria-hidden />
                      </button>
                    )}
                  </li>
                ))}
                {members.length === 0 && <li className="px-2 text-xs text-muted-foreground">Aucun auteur désigné pour l&apos;instant.</li>}
              </ul>
            ) : (
              <p className="px-2 text-xs leading-relaxed text-muted-foreground">
                {`Personne : chaque Jëf confirmé y apparaît de lui-même. ${
                  !chat.show_names
                    ? "Les donateurs n’y sont pas nommés."
                    : chat.show_amounts
                      ? "Le donateur y est nommé, avec son montant — sauf s’il a choisi de rester anonyme."
                      : "Le donateur y est nommé, sans son montant — sauf s’il a choisi de rester anonyme."
                }`}
              </p>
            )}
            <p className="px-2 pt-3 text-[11px] text-muted-foreground">
              {chat.audience && Object.values(chat.audience).some((v) => v && v.length)
                ? `Audience ciblée · ${chat.members_count ?? 0} abonné${(chat.members_count ?? 0) > 1 ? "s" : ""}.`
                : "Tout le Kourel est abonné à ce canal."}
              {chat.push_enabled === false ? " Pas de notification sur les téléphones." : ""}
            </p>
          </div>
        ) : (
          <div className="border-t px-3 py-3">
            {sections.map((s) => (
              <section key={s.label} className="mb-3">
                <p className="px-2 pb-1 text-[11px] font-bold tracking-wider text-muted-foreground">
                  {s.label.toUpperCase()} — {s.list.length}
                </p>
                <ul className="space-y-0.5">
                  {s.list.map((m) => (
                    <li key={m.id} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5">
                      <span className="relative">
                        <Avatar className="h-8 w-8">
                          {m.avatar ? <AvatarImage src={m.avatar} alt="" /> : null}
                          <AvatarFallback className="bg-[#7954D4] text-[10px] font-bold text-white">{initials(m.name)}</AvatarFallback>
                        </Avatar>
                        {onlineIds.has(m.id) && (
                          <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#FBFAF8] bg-[#1F9D55] dark:border-card" aria-label="Dans la conversation" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate text-sm ${onlineIds.has(m.id) ? "font-semibold" : "text-muted-foreground"}`}>
                          {m.name}
                          {m.id === currentUserId ? " (vous)" : ""}
                        </span>
                        <span className="block truncate text-[11px] text-muted-foreground">
                          {[blockedIds.has(m.id) ? "Bloqué par vous" : null, isGroup && m.is_moderator ? "Modérateur" : null, roleLabel(m.role), m.daara_name]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                      {isGroup && canManage && m.id !== currentUserId && (
                        <button
                          type="button"
                          onClick={() => onSetModerator(m, !m.is_moderator)}
                          disabled={busy}
                          className={`rounded p-1 ${m.is_moderator ? "text-[#4E2E9E]" : "text-muted-foreground hover:text-[#4E2E9E]"}`}
                          aria-label={m.is_moderator ? `Décharger ${m.name} de la modération` : `Nommer ${m.name} modérateur`}
                          title={m.is_moderator ? "Décharger de la modération" : "Nommer modérateur"}
                        >
                          {m.is_moderator ? <ShieldCheck size={15} aria-hidden /> : <Shield size={15} aria-hidden />}
                        </button>
                      )}
                      {isGroup && isBlockable(m, currentUserId) && (
                        <button
                          type="button"
                          onClick={() => (blockedIds.has(m.id) ? onUnblock(m) : onBlock(m))}
                          disabled={busy}
                          className={`rounded p-1 ${blockedIds.has(m.id) ? "text-foreground" : "text-muted-foreground hover:text-foreground"}`}
                          aria-pressed={blockedIds.has(m.id)}
                          aria-label={blockedIds.has(m.id) ? `Débloquer ${m.name}` : `Bloquer ${m.name}`}
                          title={blockedIds.has(m.id) ? "Débloquer" : "Bloquer"}
                        >
                          <Ban size={15} aria-hidden />
                        </button>
                      )}
                      {isGroup && canRemove(m) && (
                        <button
                          type="button"
                          onClick={() => onRemoveMember(m)}
                          disabled={busy}
                          className="rounded p-1 text-muted-foreground hover:text-[color:var(--ax-viz-red)]"
                          aria-label={`Retirer ${m.name} du salon`}
                          title="Retirer du salon"
                        >
                          <UserMinus size={15} aria-hidden />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}

        {chat.chat_type === "direct" && other && isBlockable(other, currentUserId) && (
          <div className="border-t px-4 py-4">
            {blockedIds.has(other.id) ? (
              <button type="button" className="ax-btn ax-btn--outline ax-btn--sm w-full" onClick={() => onUnblock(other)} disabled={busy}>
                <Ban size={14} aria-hidden />
                <span className="ax-btn__label">Débloquer {other.name}</span>
              </button>
            ) : (
              <button type="button" className="ax-btn ax-btn--outline ax-btn--sm w-full" onClick={() => onBlock(other)} disabled={busy}>
                <Ban size={14} aria-hidden />
                <span className="ax-btn__label">Bloquer {other.name}</span>
              </button>
            )}
            <p className="ax-text-subtle mt-2 text-center text-[11px]">
              {blockedIds.has(other.id)
                ? "Ses messages sont masqués."
                : BLOCK_EFFECT}
            </p>
          </div>
        )}

        {chat.chat_type === "direct" && (
          <div className="border-t px-4 py-4">
            <button type="button" className="ax-btn ax-btn--ghost-danger ax-btn--sm w-full" onClick={onClear} disabled={busy}>
              <Trash2 size={14} aria-hidden />
              <span className="ax-btn__label">Supprimer la discussion</span>
            </button>
            <p className="ax-text-subtle mt-2 text-center text-[11px]">
              {"Chez vous seulement : votre interlocuteur garde les messages."}
            </p>
          </div>
        )}

        {/* L'administration supprime le salon au lieu de le quitter : c'est
            elle qui retrouve les salons que tous leurs membres ont quittés. */}
        {isGroup && (
          <div className="border-t px-4 py-4">
            {isAdmin ? (
              <button type="button" className="ax-btn ax-btn--ghost-danger ax-btn--sm w-full" onClick={onDelete} disabled={busy}>
                <Trash2 size={14} aria-hidden />
                <span className="ax-btn__label">Supprimer le salon</span>
              </button>
            ) : (
              <button type="button" className="ax-btn ax-btn--ghost-danger ax-btn--sm w-full" onClick={onLeave} disabled={busy}>
                <LogOut size={14} aria-hidden />
                <span className="ax-btn__label">Quitter le salon</span>
              </button>
            )}
          </div>
        )}
      </div>

      <Dialog open={!!picking} onOpenChange={(o) => !o && closePicker()}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>{picking === "author" ? "Désigner un auteur du canal" : `Ajouter au salon « ${chat.display_name} »`}</DialogTitle>
          </DialogHeader>
          {picking === "author" && (
            <p className="text-xs text-muted-foreground">
              Un auteur publie dans « {chat.display_name} »
              {chat.push_enabled === false ? "." : " ; chaque publication est envoyée en notification à ses abonnés."}
            </p>
          )}
          <MemberPicker
            selected={picked}
            onChange={setPicked}
            excludeIds={memberIds}
            single={picking === "author"}
            heightClass="h-64"
          />
          <DialogFooter className="gap-2">
            <button type="button" className="ax-btn ax-btn--ghost" onClick={closePicker}>
              <span className="ax-btn__label">Annuler</span>
            </button>
            <button
              type="button"
              className="ax-btn ax-btn--primary"
              disabled={picked.length === 0 || busy}
              onClick={async () => {
                const ok =
                  picking === "author" ? await onSetAuthor(picked[0].id, true) : await onAddMembers(picked.map((u) => u.id));
                if (ok) closePicker();
              }}
            >
              <span className="ax-btn__label">{picking === "author" ? "Désigner" : `Ajouter${picked.length ? ` (${picked.length})` : ""}`}</span>
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </aside>
  );
}
