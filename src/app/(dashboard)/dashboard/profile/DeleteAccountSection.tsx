"use client";

/*
 * ═══════════════════════════════════════════════════════════════════════════
 * Supprimer mon compte
 * ═══════════════════════════════════════════════════════════════════════════
 * Exigé par l'App Store et Google Play. La section reste sobre — une carte en
 * bas du profil, sans bandeau rouge : la suppression est un droit, pas un
 * danger à signaler à chaque visite. La gravité est dite DANS le dialogue, au
 * moment où elle compte.
 *
 * L'aperçu (`GET /api/profile/delete/`) est chargé à l'ouverture et non avec
 * la page : il doit être frais au moment de décider, et un profil consulté
 * cent fois n'a pas à interroger cent fois ce point d'entrée.
 *
 * Le dialogue n'est pas <ConfirmDialog> : celui-ci n'a pas de corps, et il faut
 * ici dire ce qui part, ce qui reste, et demander le mot de passe. On s'appuie
 * sur <Modal>, comme lui, pour le piège de focus et la fermeture par Échap.
 */

import { useState, useTransition } from "react";
import { Eye, EyeOff, UserX } from "lucide-react";
import {
  deleteMyAccount,
  getDeletionPreview,
  type DeletionPreview,
} from "@/app/actions/auth";
import { CardHeader } from "@/components/vireo/CardHeader";
import { Modal } from "@/components/vireo/Modal";
import { formatFCFA, formatNumber } from "@/lib/format";
import { roleLabel } from "@/lib/roles";

const FORM_ID = "delete-account";

type PreviewState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; preview: DeletionPreview };

export function DeleteAccountSection() {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<PreviewState>({ kind: "loading" });
  const [error, setError] = useState("");
  const [show, setShow] = useState(false);
  const [, startLoading] = useTransition();
  const [isDeleting, startDeleting] = useTransition();

  const loadPreview = () => {
    setState({ kind: "loading" });
    startLoading(async () => {
      const res = await getDeletionPreview();
      setState(
        res.data
          ? { kind: "ready", preview: res.data }
          : { kind: "error", message: res.error ?? "Impossible de préparer la suppression." },
      );
    });
  };

  const openDialog = () => {
    setError("");
    setShow(false);
    setOpen(true);
    loadPreview();
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError("");
    const password = String(new FormData(e.currentTarget).get("password") ?? "");

    startDeleting(async () => {
      /* En cas de succès, l'action redirige et ne revient pas. */
      const res = await deleteMyAccount(password);
      if (res?.error) setError(res.error);
    });
  };

  const canSubmit = state.kind === "ready" && state.preview.can_delete;

  return (
    <section className="ax-card">
      <CardHeader
        icon={UserX}
        tone="c3"
        as="h3"
        title="Supprimer mon compte"
        subtitle="Vos données personnelles sont effacées ; vos Jëfs restent au registre du Kourel."
      />
      <div className="ax-card__body flex flex-wrap items-center justify-between gap-4">
        <p className="ax-text-muted max-w-prose text-sm leading-relaxed">
          La suppression est définitive&nbsp;: vous ne pourrez plus vous connecter,
          ni ici ni dans l&apos;application mobile.
        </p>
        <button type="button" className="ax-btn ax-btn--outline" onClick={openDialog}>
          <span className="ax-btn__label">Supprimer mon compte…</span>
        </button>
      </div>

      <Modal
        open={open}
        onOpenChange={(o) => !isDeleting && setOpen(o)}
        title="Supprimer mon compte"
        description="Cette suppression ne peut pas être annulée."
        status="danger"
        footer={
          <>
            <button
              type="button"
              className="ax-btn ax-btn--ghost"
              onClick={() => setOpen(false)}
              disabled={isDeleting}
            >
              <span className="ax-btn__label">{canSubmit ? "Annuler" : "Fermer"}</span>
            </button>
            {canSubmit && (
              <button
                type="submit"
                form={FORM_ID}
                className="ax-btn ax-btn--danger"
                disabled={isDeleting}
                aria-busy={isDeleting}
              >
                <span className="ax-btn__label">
                  {isDeleting ? "Suppression…" : "Supprimer définitivement"}
                </span>
              </button>
            )}
          </>
        }
      >
        {state.kind === "loading" ? (
          <p className="ax-text-muted text-sm" role="status">
            Chargement de ce que la suppression emporte…
          </p>
        ) : state.kind === "error" ? (
          <div className="flex flex-col items-start gap-3">
            <p className="ax-field__message ax-field__message--error" role="alert">
              {state.message}
            </p>
            <button type="button" className="ax-btn ax-btn--outline ax-btn--sm" onClick={loadPreview}>
              <span className="ax-btn__label">Réessayer</span>
            </button>
          </div>
        ) : !state.preview.can_delete ? (
          <div className="ax-alert ax-alert--warning ax-alert--inline" role="status">
            <div className="ax-alert__content">
              <p className="ax-alert__title">La suppression n&apos;est pas possible pour l&apos;instant</p>
              <p className="ax-alert__message">
                {state.preview.blocking_reason ??
                  "Le serveur refuse la suppression sans en donner la raison. Adressez-vous à un administrateur."}
              </p>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-5 text-sm leading-relaxed">
            <Consequences preview={state.preview} />

            <form id={FORM_ID} onSubmit={handleSubmit} className="flex flex-col gap-2">
              <div className="ax-field">
                <label className="ax-field__label" htmlFor={`${FORM_ID}-password`}>
                  Votre mot de passe, pour confirmer
                  <span className="ax-field__required" aria-hidden="true"> *</span>
                </label>
                <div className="ax-field__control">
                  <input
                    id={`${FORM_ID}-password`}
                    name="password"
                    type={show ? "text" : "password"}
                    autoComplete="current-password"
                    className="ax-input ax-input--with-trailing"
                    required
                    disabled={isDeleting}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? `${FORM_ID}-error` : undefined}
                  />
                  <button
                    type="button"
                    className="ax-field__affix ax-field__affix--trailing ax-field__affix--button"
                    aria-label={show ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                    onClick={() => setShow(!show)}
                  >
                    {show ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                  </button>
                </div>
              </div>

              {error && (
                <p
                  id={`${FORM_ID}-error`}
                  className="ax-field__message ax-field__message--error"
                  role="alert"
                >
                  {error}
                </p>
              )}
            </form>
          </div>
        )}
      </Modal>
    </section>
  );
}

/** Ce qui part, ce qui reste — chiffré à partir de l'aperçu du backend. */
function Consequences({ preview }: { preview: DeletionPreview }) {
  const { jefs_count, jefs_total, roles_lost, tutelles_count, cash_requests_count, deposits_signed_count } =
    preview;

  return (
    <>
      <div>
        <p className="ax-text-strong font-medium">Ce qui sera effacé</p>
        <ul className="mt-1 list-disc ps-5">
          <li>votre nom, votre téléphone, votre adresse e-mail et votre photo&nbsp;;</li>
          <li>votre profil&nbsp;: date de naissance, adresse, situation, groupe sanguin…&nbsp;;</li>
          <li>vos pièces d&apos;identité&nbsp;;</li>
          <li>
            {tutelles_count > 0
              ? `les ${formatNumber(tutelles_count)} proche${tutelles_count > 1 ? "s" : ""} enregistré${tutelles_count > 1 ? "s" : ""} sous votre tutelle ;`
              : "les proches enregistrés sous votre tutelle, s’il y en a ;"}
          </li>
          <li>
            votre nom sur les annonces de vos Jëfs et dans les notifications
            des autres membres.
          </li>
        </ul>
        {cash_requests_count > 0 && (
          <p className="mt-2">
            {cash_requests_count > 1
              ? `Vos ${formatNumber(cash_requests_count)} demandes de collecte en espèces encore ouvertes seront annulées`
              : "Votre demande de collecte en espèces encore ouverte sera annulée"}
            .
          </p>
        )}
      </div>

      <div>
        <p className="ax-text-strong font-medium">Ce qui reste</p>
        <ul className="mt-1 list-disc ps-5">
          <li>
            {jefs_count === 1 ? (
              <>
                votre Jëf de <span className="tabular-nums">{formatFCFA(jefs_total)}</span> reste
                au registre du Kourel, attribué à «&nbsp;Membre supprimé&nbsp;»&nbsp;;
              </>
            ) : jefs_count > 1 ? (
              <>
                vos {formatNumber(jefs_count)} Jëfs, pour un total de{" "}
                <span className="tabular-nums">{formatFCFA(jefs_total)}</span>, restent au
                registre du Kourel, attribués à «&nbsp;Membre supprimé&nbsp;»&nbsp;;
              </>
            ) : (
              "vous n’avez enregistré aucun Jëf : rien ne reste au registre à votre place ;"
            )}
          </li>
          <li>
            vos messages, photos et fichiers dans les discussions restent, sous
            «&nbsp;Membre supprimé&nbsp;»{deposits_signed_count > 0 ? " ;" : "."}
          </li>
          {deposits_signed_count > 0 && (
            <li>
              {deposits_signed_count > 1
                ? `votre nom reste sur les ${formatNumber(deposits_signed_count)} bordereaux de remise que vous avez signés`
                : "votre nom reste sur le bordereau de remise que vous avez signé"}
              , pièces comptables du Kourel.
            </li>
          )}
        </ul>
      </div>

      {roles_lost.length > 0 && (
        <p>
          Vous perdez aussi{" "}
          {roles_lost.length > 1 ? "vos rôles" : "votre rôle"}
          &nbsp;: {roles_lost.map(roleLabel).join(", ")}.
        </p>
      )}

      <p className="ax-text-muted">
        Vous ne pourrez plus vous connecter, et le compte ne pourra pas être
        rétabli.
      </p>
    </>
  );
}
