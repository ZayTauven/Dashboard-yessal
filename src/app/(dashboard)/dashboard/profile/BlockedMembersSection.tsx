"use client";

/*
 * ═══════════════════════════════════════════════════════════════════════════
 * Membres bloqués
 * ═══════════════════════════════════════════════════════════════════════════
 * Le blocage se décide dans la messagerie ; c'est ici qu'on le retrouve et
 * qu'on le lève. Débloquer ne demande pas de confirmation : le geste se
 * refait en un clic, depuis la messagerie.
 *
 * Chargé au montage, pas avec la page : le profil se lit souvent, cette
 * liste rarement, et son absence ne doit pas faire tomber l'écran.
 */

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { getBlocks, unblockUser } from "@/app/actions/moderation";
import { Avatar } from "@/components/vireo/Avatar";
import { CardHeader } from "@/components/vireo/CardHeader";
import { BLOCK_EFFECT_PLURAL, formatDakar, type BlockedUser } from "@/lib/moderation";
import { roleLabel } from "@/lib/roles";

type State = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; rows: BlockedUser[] };

export function BlockedMembersSection() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [busyId, setBusyId] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void getBlocks().then((res) => {
      if (!active) return;
      setState(
        res.data
          ? { kind: "ready", rows: res.data }
          : { kind: "error", message: res.error ?? "Impossible de charger les membres bloqués." },
      );
    });
    return () => {
      active = false;
    };
  }, [attempt]);

  const unblock = async (b: BlockedUser) => {
    setBusyId(b.user.id);
    const res = await unblockUser(b.user.id);
    setBusyId(null);
    if (res.error) return void toast.error(res.error);
    setState((s) => (s.kind === "ready" ? { kind: "ready", rows: s.rows.filter((r) => r.user.id !== b.user.id) } : s));
    toast.success(`${b.user.name} est débloqué.`);
  };

  return (
    <section className="ax-card">
      <CardHeader
        as="h3"
        title="Membres bloqués"
        subtitle={BLOCK_EFFECT_PLURAL}
      />
      <div className="ax-card__body">
        {state.kind === "loading" ? (
          <p className="ax-text-muted text-sm" role="status">
            Chargement…
          </p>
        ) : state.kind === "error" ? (
          <div className="flex flex-col items-start gap-3">
            <p className="ax-field__message ax-field__message--error" role="alert">
              {state.message}
            </p>
            <button
              type="button"
              className="ax-btn ax-btn--outline ax-btn--sm"
              onClick={() => {
                setState({ kind: "loading" });
                setAttempt((n) => n + 1);
              }}
            >
              <span className="ax-btn__label">Réessayer</span>
            </button>
          </div>
        ) : state.rows.length === 0 ? (
          <p className="ax-text-muted text-sm">Vous n&apos;avez bloqué personne.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-[var(--ax-border)]">
            {state.rows.map((b) => {
              const meta = [b.user.role ? roleLabel(b.user.role) : null, b.user.daara_name].filter(Boolean).join(" · ");
              return (
                <li key={b.user.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <Avatar src={b.user.avatar} name={b.user.name} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{b.user.name}</p>
                    <p className="ax-text-muted truncate text-xs">
                      {[meta, b.created_at ? `bloqué le ${formatDakar(b.created_at)}` : null].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="ax-btn ax-btn--outline ax-btn--sm"
                    onClick={() => unblock(b)}
                    disabled={busyId === b.user.id}
                    aria-busy={busyId === b.user.id}
                  >
                    <span className="ax-btn__label">{busyId === b.user.id ? "Un instant…" : "Débloquer"}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
