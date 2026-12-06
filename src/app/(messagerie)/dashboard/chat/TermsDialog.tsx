"use client";

/**
 * Les conditions d'utilisation, au moment de prendre la parole.
 *
 * Le serveur refuse le premier message (403 `terms_required`) tant qu'elles ne
 * sont pas acceptées. Plutôt qu'une erreur, on les montre — l'essentiel en
 * quatre phrases, le texte complet à un clic — et « J'accepte » renvoie
 * aussitôt ce qui était parti : la bulle est restée dans le fil, texte et pièce
 * jointe compris. « Plus tard » ferme sans rien perdre ; la bulle garde son
 * « Réessayer ».
 */
import { useState } from "react";
import Link from "next/link";
import { acceptTerms } from "@/app/actions/moderation";
import { Modal } from "@/components/vireo/Modal";

export function TermsDialog({
  open,
  onLater,
  onAccepted,
}: {
  open: boolean;
  onLater: () => void;
  onAccepted: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const accept = async () => {
    setBusy(true);
    setError("");
    const res = await acceptTerms();
    setBusy(false);
    if (res.error) return setError(res.error);
    onAccepted();
  };

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && !busy && onLater()}
      title="Conditions d'utilisation"
      description="Avant votre premier message, voici les règles de la messagerie du Kourel."
      footer={
        <>
          <button type="button" className="ax-btn ax-btn--ghost" onClick={onLater} disabled={busy}>
            <span className="ax-btn__label">Plus tard</span>
          </button>
          <button type="button" className="ax-btn ax-btn--primary" onClick={accept} disabled={busy} aria-busy={busy}>
            <span className="ax-btn__label">{busy ? "Un instant…" : "J'accepte"}</span>
          </button>
        </>
      }
    >
      <ul className="flex list-disc flex-col gap-2 ps-5 text-sm leading-relaxed">
        <li>On s&apos;adresse à chacun avec respect, comme au sein du Daara.</li>
        <li>
          Tolérance zéro pour les insultes, les propos haineux, les menaces, les contenus sexuels et les arnaques.
        </li>
        <li>Chacun peut signaler un message et bloquer un membre, depuis la messagerie.</li>
        <li>L&apos;administration examine chaque signalement sous 24&nbsp;h et peut retirer un message ou suspendre un compte.</li>
      </ul>
      <p className="mt-4 text-sm">
        <Link href="/conditions" target="_blank" rel="noopener" className="ax-link">
          Lire les conditions complètes
        </Link>
      </p>
      {error && (
        <p className="ax-field__message ax-field__message--error mt-3" role="alert">
          {error}
        </p>
      )}
    </Modal>
  );
}
