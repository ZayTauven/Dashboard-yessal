"use client";

/**
 * Signaler un message — puis, si on le souhaite, bloquer son auteur.
 *
 * Deux temps dans la même fenêtre. D'abord le motif (six, ceux du serveur) et
 * un commentaire facultatif. Ensuite la réponse du serveur, telle quelle, et la
 * question « Bloquer aussi … ? » : c'est au moment où l'on signale qu'on a
 * envie de ne plus voir quelqu'un. Jamais proposée pour un administrateur —
 * c'est lui qui traite les signalements — ni pour un membre déjà bloqué.
 *
 * Pas de `<form>` : une touche Entrée sur un bouton radio soumettrait le
 * signalement, qui part en courriel et en push chez les administrateurs.
 */
import { useState } from "react";
import { reportMessage } from "@/app/actions/moderation";
import { Modal } from "@/components/vireo/Modal";
import { BLOCK_EFFECT, REPORT_REASONS, type ReportReason } from "@/lib/moderation";
import type { MessageRow } from "./types";

const COMMENT_MAX = 500;

export function ReportMessageDialog({
  message,
  canBlockAuthor,
  onClose,
  onBlockAuthor,
}: {
  /** Le message à signaler. Monté avec `key={message.id}` : un état neuf par message. */
  message: MessageRow;
  /** Proposer « Bloquer aussi » après l'envoi. */
  canBlockAuthor: boolean;
  onClose: () => void;
  /** Bloque l'auteur ; rend le message d'erreur du serveur, ou `null`. */
  onBlockAuthor: (user: { id: number; name: string }) => Promise<string | null>;
}) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  /** La réponse du serveur, une fois le signalement parti. */
  const [sent, setSent] = useState<string | null>(null);
  const [blockError, setBlockError] = useState("");
  const [blocked, setBlocked] = useState(false);

  const author = message.sender;
  const firstName = author.name.trim().split(/\s+/)[0] || author.name;

  const submit = async () => {
    if (!reason) return setError("Choisissez un motif.");
    setBusy(true);
    setError("");
    const res = await reportMessage(message.id, reason, comment);
    setBusy(false);
    if (res.error) return setError(res.error);
    setSent(res.data?.detail || "Merci : votre signalement est transmis à l'administration.");
  };

  const block = async () => {
    if (busy) return;
    setBusy(true);
    setBlockError("");
    const err = await onBlockAuthor({ id: author.id, name: author.name });
    setBusy(false);
    if (err) return setBlockError(err);
    setBlocked(true);
  };

  const excerpt =
    message.message_type === "file" ? `Pièce jointe : ${message.file_name ?? "fichier"}` : message.content;

  if (sent) {
    /* Bouton principal « Terminer » : la tâche est faite. Bloquer reste un
       choix secondaire ; sa confirmation s'affiche ici même. */
    return (
      <Modal
        open
        onOpenChange={(o) => !o && !busy && onClose()}
        title="Signalement envoyé"
        description={sent}
        status="success"
        size="sm"
        footer={
          <div className="flex w-full flex-col items-end gap-2">
            <div className="flex flex-wrap justify-end gap-2">
              {canBlockAuthor && !blocked && (
                <button type="button" className="ax-btn ax-btn--outline" onClick={block} disabled={busy} aria-busy={busy}>
                  <span className="ax-btn__label">{busy ? "Un instant…" : `Bloquer ${firstName}`}</span>
                </button>
              )}
              <button type="button" className="ax-btn ax-btn--primary" onClick={onClose} disabled={busy}>
                <span className="ax-btn__label">Terminer</span>
              </button>
            </div>
            {blockError && (
              <p className="ax-field__message ax-field__message--error" role="alert">
                {blockError}
              </p>
            )}
          </div>
        }
      >
        {blocked ? (
          <p className="text-sm leading-relaxed" role="status">
            <span className="font-semibold">{author.name} est bloqué.</span>{" "}
            <span className="ax-text-muted">Vous pourrez le débloquer depuis votre profil.</span>
          </p>
        ) : canBlockAuthor ? (
          <div className="text-sm leading-relaxed">
            <p className="font-semibold">Bloquer aussi {author.name}&nbsp;?</p>
            <p className="ax-text-muted mt-1">{BLOCK_EFFECT}</p>
          </div>
        ) : null}
      </Modal>
    );
  }

  return (
    <Modal
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      title={`Signaler le message de ${author.name}`}
      description={
        "L'administration du Kourel l'examine sous 24 h. Votre nom n'est montré qu'à l'administration. L'auteur du message n'est pas prévenu."
      }
      footer={
        <>
          <button type="button" className="ax-btn ax-btn--ghost" onClick={onClose} disabled={busy}>
            <span className="ax-btn__label">Annuler</span>
          </button>
          <button type="button" className="ax-btn ax-btn--primary" onClick={submit} disabled={busy || !reason} aria-busy={busy}>
            <span className="ax-btn__label">{busy ? "Envoi…" : "Signaler"}</span>
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4 text-sm">
        {excerpt ? (
          <blockquote className="ax-text-muted line-clamp-3 border-s-2 ps-3 italic">{excerpt}</blockquote>
        ) : null}

        <fieldset className="ax-field">
          <legend className="ax-field__label">
            Motif
            <span className="ax-field__required" aria-hidden="true"> *</span>
          </legend>
          {REPORT_REASONS.map((r) => (
            <label key={r.value} className="ax-check">
              <input
                type="radio"
                name="report-reason"
                className="ax-radio"
                checked={reason === r.value}
                onChange={() => setReason(r.value)}
                disabled={busy}
              />
              <span>{r.label}</span>
            </label>
          ))}
        </fieldset>

        <div className="ax-field">
          <label className="ax-field__label" htmlFor="report-comment">
            Commentaire (facultatif)
          </label>
          <textarea
            id="report-comment"
            className="ax-textarea"
            rows={3}
            maxLength={COMMENT_MAX}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Ce qui vous a choqué, si vous voulez le préciser."
            disabled={busy}
          />
        </div>

        {error && (
          <p className="ax-field__message ax-field__message--error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
