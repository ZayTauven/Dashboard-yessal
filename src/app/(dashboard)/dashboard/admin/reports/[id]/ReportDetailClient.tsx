"use client";

/*
 * ═══════════════════════════════════════════════════════════════════════════
 * Détail d'un signalement, et la décision
 * ═══════════════════════════════════════════════════════════════════════════
 * À gauche, ce qu'il faut lire pour juger : le texte signalé tel qu'il était
 * au moment du signalement, puis les messages qui l'entourent (trois avant,
 * trois après), le signalé surligné. À droite, la décision, l'auteur et qui a
 * signalé.
 *
 * Chaque geste passe par une confirmation qui dit son effet EXACT, tel que
 * `comms/moderation.py` (`traiter`) l'exécute : un retrait remplace le texte
 * par « Message supprimé » et efface la pièce jointe ; une suspension
 * déconnecte l'auteur de tous ses appareils ; toute décision clôt aussi les
 * autres signalements ouverts du même message.
 *
 * Les gestes impossibles ne s'affichent pas : « Retirer du salon » hors d'un
 * salon, « Suspendre » pour un administrateur ou un compte déjà bloqué.
 */

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Ban } from "lucide-react";
import { resolveReport } from "@/app/actions/moderation";
import { Avatar } from "@/components/vireo/Avatar";
import { CardHeader } from "@/components/vireo/CardHeader";
import { useConfirm } from "@/components/vireo/ConfirmDialog";
import { StatusBadge } from "@/components/vireo/StatusBadge";
import {
  formatDakar,
  handledByLabel,
  reasonLabel,
  REPORT_STATUS_TONE,
  reportPlace,
  type ReportAction,
  type ReportDetail,
  type UserBrief,
} from "@/lib/moderation";
import { roleLabel } from "@/lib/roles";

const NOTE_MAX = 500;

function PersonLine({ user, fallback }: { user: UserBrief | null; fallback: string }) {
  if (!user) {
    return <p className="ax-text-muted text-sm">{fallback}</p>;
  }
  const meta = [user.title, user.role ? roleLabel(user.role) : null, user.daara_name].filter(Boolean).join(" · ");
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Avatar src={user.avatar} name={user.name} size="md" />
      <div className="min-w-0">
        <Link href={`/dashboard/users/${user.id}`} className="ax-link block truncate font-medium">
          {user.name}
        </Link>
        {meta && <p className="ax-text-muted truncate text-xs">{meta}</p>}
      </div>
    </div>
  );
}

export function ReportDetailClient({ initial }: { initial: ReportDetail }) {
  const router = useRouter();
  const { ask, dialog } = useConfirm();
  const [report, setReport] = useState<ReportDetail>(initial);
  const [note, setNote] = useState("");

  const author = report.reported_user;
  const authorName = author?.name ?? "l'auteur";
  const isOpen = report.status === "open";
  const isSalon = report.chat.chat_type === "group";
  const salonName = report.chat.name?.trim() || "ce salon";
  const canSuspend = Boolean(author) && author?.role !== "admin" && report.reported_user_status !== "blocked";
  const others = report.reports_on_message - 1;
  const closesOthers =
    others > 0
      ? ` ${others > 1 ? `Les ${others} autres signalements` : "L'autre signalement"} de ce message ${others > 1 ? "sont clos" : "est clos"} avec celui-ci.`
      : "";
  const thanks = " Les membres qui l'ont signalé sont prévenus que l'administration l'a examiné, sans le détail de la décision.";

  const ACTIONS: {
    action: ReportAction;
    label: string;
    hint: string;
    show: boolean;
    title: string;
    effect: string;
    tone: "danger" | "warning" | "info";
    danger?: boolean;
  }[] = [
    {
      action: "dismiss",
      label: "Classer sans suite",
      hint: "Le message reste visible.",
      show: true,
      title: "Classer ce signalement sans suite ?",
      effect: `Le message reste visible et ${authorName} garde tous ses accès.`,
      tone: "info",
    },
    {
      action: "delete_message",
      label: "Retirer le message",
      hint: "« Message supprimé » le remplace pour tous.",
      show: !report.message.is_deleted,
      title: "Retirer ce message ?",
      effect: `Le texte est remplacé par « Message supprimé » pour tous les participants${
        report.message.has_file ? " et la pièce jointe est effacée" : ""
      }. ${authorName} garde son accès à la messagerie.`,
      tone: "warning",
    },
    {
      action: "remove_from_chat",
      label: "Retirer l'auteur du salon",
      hint: "Le message est retiré aussi\u00a0; il ne reçoit plus les messages du salon.",
      show: isSalon && Boolean(author),
      title: `Retirer ${authorName} du salon « ${salonName} » ?`,
      effect: `Le message est retiré (« Message supprimé ») et ${authorName} sort du salon : il n'en reçoit plus les messages. Un modérateur pourra l'y rajouter. Son compte reste actif.`,
      tone: "danger",
      danger: true,
    },
    {
      action: "suspend_user",
      label: "Suspendre le compte",
      hint: "Le message est retiré aussi\u00a0; déconnecté partout, il ne peut plus se connecter.",
      show: canSuspend,
      title: `Suspendre le compte de ${authorName} ?`,
      effect: `Le message est retiré et le compte passe à « Bloqué » : ${authorName} est déconnecté de tous ses appareils et ne peut plus se connecter, ni ici ni dans l'application. Pour lever la suspension, débloquez-le depuis sa fiche.`,
      tone: "danger",
      danger: true,
    },
  ];

  const decide = (a: (typeof ACTIONS)[number]) => {
    ask({
      title: a.title,
      description: `${a.effect}${closesOthers}${thanks}`,
      confirmLabel: a.label,
      tone: a.tone,
      onConfirm: async () => {
        const res = await resolveReport(report.id, a.action, note);
        if (res.error || !res.data) {
          toast.error(res.error ?? "Impossible de traiter ce signalement.");
          return;
        }
        setReport(res.data);
        setNote("");
        toast.success(res.data.action_label || res.data.status_label || "Signalement traité.");
        router.refresh();
      },
    });
  };

  const snapshot = report.content?.trim();

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      {/* ── À lire ── */}
      <div className="flex min-w-0 flex-col gap-6">
        <section className="ax-card">
          <CardHeader
            title="Message signalé"
            subtitle={`${reasonLabel(report.reason, report.reason_label)} · ${reportPlace(report.chat)} · écrit le ${formatDakar(report.message.sent_at)}`}
            trailing={
              <span className={`ax-badge ax-badge--${REPORT_STATUS_TONE[report.status]}`}>{report.status_label}</span>
            }
          />
          <div className="ax-card__body flex flex-col gap-4">
            <blockquote className="rounded-lg border-s-4 border-[color:var(--ax-warning-500)] bg-[var(--ax-surface-subtle)] px-4 py-3 text-[15px] leading-relaxed whitespace-pre-wrap break-words">
              {snapshot || <span className="ax-text-muted italic">Message sans texte</span>}
            </blockquote>
            <ul className="ax-text-muted flex flex-col gap-1 text-xs">
              <li>Texte tel qu&apos;il était au moment du signalement.</li>
              {report.message.has_file && <li>Le message portait une pièce jointe.</li>}
              {report.message.is_deleted && <li>Ce message a été retiré depuis.</li>}
              {report.reports_on_message > 1 && (
                <li>Signalé par {report.reports_on_message} membres.</li>
              )}
            </ul>

            <div>
              <p className="ax-text-muted text-xs">Commentaire de {report.reporter?.name ?? "la personne qui a signalé"}</p>
              <p className="text-sm whitespace-pre-wrap break-words">
                {report.comment?.trim() ? `« ${report.comment.trim()} »` : <span className="ax-text-muted">Aucun commentaire.</span>}
              </p>
            </div>
          </div>
        </section>

        <section className="ax-card">
          <CardHeader title="Contexte" subtitle="Les messages autour, dans l'ordre. Le message signalé est surligné." />
          <div className="ax-card__body">
            {report.context.length === 0 ? (
              <p className="ax-text-muted text-sm">Le contexte n&apos;est plus disponible.</p>
            ) : (
              <ol className="flex flex-col gap-1">
                {report.context.map((m) => (
                  <li
                    key={m.id}
                    className={`rounded-lg px-3 py-2 ${m.is_reported ? "bg-[var(--ax-accent-wash)]" : ""}`}
                    aria-current={m.is_reported ? "true" : undefined}
                  >
                    <p className="flex flex-wrap items-baseline gap-x-2 text-xs">
                      <span className="ax-text-strong font-semibold">{m.sender_name}</span>
                      <span className="ax-text-muted tabular">{formatDakar(m.sent_at)}</span>
                      {m.is_reported && <span className="ax-badge ax-badge--warning ax-badge--sm">Signalé</span>}
                    </p>
                    {m.is_deleted ? (
                      <p className="ax-text-muted inline-flex items-center gap-1.5 text-sm italic">
                        <Ban size={13} aria-hidden="true" /> Message supprimé
                      </p>
                    ) : m.message_type === "system" ? (
                      <p className="ax-text-muted text-sm italic">{m.content}</p>
                    ) : (
                      <p className="text-sm whitespace-pre-wrap break-words">
                        {m.content || <span className="ax-text-muted italic">Pièce jointe</span>}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </section>
      </div>

      {/* ── Décider ── */}
      <div className="flex min-w-0 flex-col gap-6">
        <section className="ax-card">
          <CardHeader title="Décision" subtitle={isOpen ? "À prendre sous 24 h." : undefined} />
          <div className="ax-card__body flex flex-col gap-4">
            {isOpen ? (
              <>
                <div className="ax-field">
                  <label className="ax-field__label" htmlFor="report-note">
                    Note (facultative)
                  </label>
                  <textarea
                    id="report-note"
                    className="ax-textarea"
                    rows={3}
                    maxLength={NOTE_MAX}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Pour l'équipe : ce qui a motivé la décision."
                  />
                  <p className="ax-field__hint">Visible des administrateurs seulement.</p>
                </div>

                <ul className="flex flex-col gap-3">
                  {ACTIONS.filter((a) => a.show).map((a) => (
                    <li key={a.action} className="flex flex-col gap-1">
                      <button
                        type="button"
                        className={`ax-btn ax-btn--block ${a.danger ? "ax-btn--ghost-danger" : "ax-btn--outline"}`}
                        onClick={() => decide(a)}
                      >
                        <span className="ax-btn__label">{a.label}</span>
                      </button>
                      <span className="ax-text-muted text-xs">{a.hint}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <dl className="flex flex-col gap-3 text-sm">
                <div>
                  <dt className="ax-text-muted text-xs">Statut</dt>
                  <dd>
                    <span className={`ax-badge ax-badge--${REPORT_STATUS_TONE[report.status]}`}>{report.status_label}</span>
                  </dd>
                </div>
                {report.action_label && (
                  <div>
                    <dt className="ax-text-muted text-xs">Action</dt>
                    <dd className="ax-text-strong">{report.action_label}</dd>
                  </div>
                )}
                <div>
                  <dt className="ax-text-muted text-xs">Décidé</dt>
                  <dd>{handledByLabel(report.handled_by)}</dd>
                </div>
                {report.handled_at && (
                  <div>
                    <dt className="ax-text-muted text-xs">Le</dt>
                    <dd>{formatDakar(report.handled_at)}, heure de Dakar</dd>
                  </div>
                )}
                {report.resolution_note?.trim() && (
                  <div>
                    <dt className="ax-text-muted text-xs">Note</dt>
                    <dd className="whitespace-pre-wrap break-words">{report.resolution_note}</dd>
                  </div>
                )}
              </dl>
            )}
          </div>
        </section>

        <section className="ax-card">
          <CardHeader title="Auteur du message" as="h3" />
          <div className="ax-card__body flex flex-col gap-3">
            <PersonLine user={author} fallback="Compte supprimé" />
            {author && report.reported_user_status && (
              <p className="flex items-center gap-2 text-sm">
                <span className="ax-text-muted text-xs">Compte</span>
                <StatusBadge domain="user" value={report.reported_user_status} size="sm" />
              </p>
            )}
          </div>
        </section>

        <section className="ax-card">
          <CardHeader title="Signalé par" as="h3" subtitle={`le ${formatDakar(report.created_at)}, heure de Dakar`} />
          <div className="ax-card__body">
            <PersonLine user={report.reporter} fallback="Compte supprimé" />
          </div>
        </section>
      </div>

      {dialog}
    </div>
  );
}
