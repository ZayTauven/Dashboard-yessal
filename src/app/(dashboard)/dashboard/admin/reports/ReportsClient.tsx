"use client";

/*
 * ═══════════════════════════════════════════════════════════════════════════
 * Liste des signalements
 * ═══════════════════════════════════════════════════════════════════════════
 * Deux onglets : « À traiter » (le plus ancien en tête, tel que le serveur le
 * trie : c'est lui qui approche des 24 h) et « Traités ». Une ligne dit ce
 * qu'il faut pour décider d'ouvrir : le motif, l'extrait, qui l'a écrit, où,
 * qui l'a signalé, depuis quand, et combien de membres l'ont signalé.
 *
 * Le texte affiché est celui du message AU MOMENT du signalement : l'auteur a
 * pu le modifier ou le supprimer depuis.
 */

import { useMemo, useState } from "react";
import Link from "next/link";
import { CheckCircle2, ChevronRight, Flag, Inbox } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { Avatar } from "@/components/vireo/Avatar";
import { DataTable, type Column } from "@/components/vireo/DataTable";
import {
  formatDakar,
  formatRelative,
  handledByLabel,
  reasonLabel,
  REPORT_STATUS_TONE,
  reportPlace,
  type Report,
} from "@/lib/moderation";

type Tab = "open" | "handled";

const DELETED_AUTHOR = "Compte supprimé";

function excerptOf(r: Report): string {
  const text = r.content?.trim();
  if (text) return text;
  return r.message.has_file ? "Pièce jointe" : "Message sans texte";
}

export function ReportsClient({
  open,
  openCount,
  handled,
}: {
  open: Report[];
  openCount: number;
  handled: Report[];
}) {
  const [tab, setTab] = useState<Tab>("open");
  /* Une seule horloge pour toute la liste : les « il y a… » restent cohérents. */
  const [now] = useState(() => Date.now());

  const columns = useMemo<Column<Report>[]>(() => {
    const base: Column<Report>[] = [
      {
        key: "message",
        header: "Message",
        cell: (r) => (
          <span className="flex min-w-0 flex-col gap-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="ax-badge ax-badge--neutral ax-badge--sm">{reasonLabel(r.reason, r.reason_label)}</span>
              {r.reports_on_message > 1 && (
                <span className="ax-text-muted text-xs tabular">
                  {r.reports_on_message} signalements
                </span>
              )}
            </span>
            <span className="ax-text-strong line-clamp-2 text-sm break-words">{excerptOf(r)}</span>
            {/* Sur téléphone, les colonnes suivantes disparaissent : l'essentiel vient ici. */}
            <span className="ax-text-muted text-xs md:hidden">
              {r.reported_user?.name ?? DELETED_AUTHOR} · {reportPlace(r.chat)}
            </span>
          </span>
        ),
      },
      {
        key: "author",
        header: "Auteur",
        hideBelow: "md",
        cell: (r) => (
          <span className="flex min-w-0 items-center gap-2">
            <Avatar src={r.reported_user?.avatar} name={r.reported_user?.name} size="xs" />
            <span className={r.reported_user ? "text-sm" : "ax-text-muted text-sm"}>
              {r.reported_user?.name ?? DELETED_AUTHOR}
            </span>
          </span>
        ),
      },
      {
        key: "place",
        header: "Où",
        hideBelow: "lg",
        cell: (r) => <span className="text-sm">{reportPlace(r.chat)}</span>,
      },
      {
        key: "reporter",
        header: "Signalé par",
        hideBelow: "lg",
        cell: (r) => <span className="text-sm">{r.reporter?.name ?? "—"}</span>,
      },
      {
        key: "when",
        header: "Quand",
        width: "8rem",
        cell: (r) => (
          <span className="flex flex-col whitespace-nowrap" title={`${formatDakar(r.created_at)}, heure de Dakar`}>
            <span className="text-sm" suppressHydrationWarning>
              {formatRelative(r.created_at, now)}
            </span>
          </span>
        ),
      },
    ];

    if (tab === "handled") {
      base.push({
        key: "decision",
        header: "Décision",
        hideBelow: "sm",
        cell: (r) => (
          <span className="flex flex-col gap-0.5">
            <span className={`ax-badge ax-badge--${REPORT_STATUS_TONE[r.status]} ax-badge--sm`}>
              {r.action_label || r.status_label}
            </span>
            {r.handled_by && <span className="ax-text-muted text-xs">{handledByLabel(r.handled_by)}</span>}
          </span>
        ),
      });
    }

    base.push({
      key: "open",
      header: "Ouvrir",
      headerHidden: true,
      width: "1px",
      cell: (r) => (
        <Link
          href={`/dashboard/admin/reports/${r.id}`}
          className="ax-btn ax-btn--ghost ax-btn--sm ax-btn--icon"
          aria-label={`Ouvrir le signalement du message de ${r.reported_user?.name ?? DELETED_AUTHOR}`}
        >
          <ChevronRight className="ax-btn__icon" aria-hidden="true" />
        </Link>
      ),
    });
    return base;
  }, [tab, now]);

  const rows = tab === "open" ? open : handled;

  return (
    <div className="flex flex-col gap-4">
      <div className="ax-tabs">
        <div className="ax-tabs__list" role="tablist" aria-label="Signalements">
          <button
            type="button"
            role="tab"
            className="ax-tabs__tab"
            aria-selected={tab === "open"}
            onClick={() => setTab("open")}
          >
            <Flag className="ax-tabs__icon" size={15} aria-hidden="true" />
            À traiter
            <span className="ax-tabs__badge ax-badge ax-badge--count ax-badge--sm">{openCount}</span>
          </button>
          <button
            type="button"
            role="tab"
            className="ax-tabs__tab"
            aria-selected={tab === "handled"}
            onClick={() => setTab("handled")}
          >
            <CheckCircle2 className="ax-tabs__icon" size={15} aria-hidden="true" />
            Traités
          </button>
        </div>
      </div>

      <div className="ax-card">
        <DataTable
          rows={rows}
          columns={columns}
          getRowKey={(r) => r.id}
          rowHref={(r) => `/dashboard/admin/reports/${r.id}`}
          compact
          caption={tab === "open" ? "Signalements à traiter" : "Signalements traités"}
          empty={
            <div className="ax-card__body">
              <EmptyState
                icon={tab === "open" ? CheckCircle2 : Inbox}
                tone={tab === "open" ? "success" : "neutral"}
                title={tab === "open" ? "Aucun signalement à traiter." : "Aucun signalement traité pour l'instant."}
                description={
                  tab === "open"
                    ? "Quand un membre signale un message, il apparaît ici, et chaque administrateur est prévenu."
                    : "Les signalements classés ou suivis d'une décision s'affichent ici."
                }
              />
            </div>
          }
        />
      </div>

      <p className="ax-text-muted text-xs">
        Heures de Dakar au survol. Le texte affiché est celui du message au moment du signalement.
      </p>
    </div>
  );
}
