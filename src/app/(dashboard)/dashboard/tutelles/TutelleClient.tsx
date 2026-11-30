"use client";

/*
 * ═══════════════════════════════════════════════════════════════════════════
 * Mes tutelles
 * ═══════════════════════════════════════════════════════════════════════════
 * Une liste de PROCHES, pas un jeu de données : trois à dix personnes qu'on
 * reconnaît au visage. Le patron retenu est donc `apps/Contacts` de Vireo — une
 * liste à avatars — et non le tableau, qui reste pour les écrans où l'on
 * compare des valeurs.
 *
 * Trois corrections de fond :
 *
 *   · Après l'ajout d'un proche, la modale se fermait sans `router.refresh()` :
 *     le nouveau nom n'apparaissait qu'après un rechargement manuel de la
 *     page. On croyait l'enregistrement perdu.
 *
 *   · La colonne « Statut » affichait `<Badge variant="active">Actif</Badge>`
 *     en dur, sur chaque ligne. Le modèle `accounts.Tutelle` n'a aucun champ
 *     de statut : ce badge ne décrivait rien. Il laisse la place au téléphone
 *     et à la date d'enregistrement, qui arrivent déjà du sérialiseur et
 *     n'étaient affichés nulle part.
 *
 *   · La modale était une `<div fixed inset-0>` sans piège de focus.
 *
 * ── Le rattachement au compte du proche (2026-11-30) ────────────────────────
 * Les deux côtés vivent ici, et c'est ici qu'ouvrent les notifications :
 *   · le TUTEUR demande, sur une fiche, le rattachement au compte qui porte tel
 *     numéro — exact, sans recherche par nom ; il annule ou retire le lien ;
 *   · le PROCHE voit « Ceux qui vous portent » : il accepte, refuse, ou se
 *     détache. Accepter fait apparaître tous les Jëfs faits en son nom, ceux
 *     d'avant le lien compris : rien n'est copié, l'historique se calcule.
 *
 * ── Corriger et retirer une fiche (2026-11-30) ──────────────────────────────
 * Le mobile le permettait, pas le web. Corriger ne touche pas le registre (le
 * nom est figé sur chaque Jëf) ; retirer ARCHIVE la fiche côté Django — les
 * Jëfs faits en son nom restent, et un lien déjà accepté aussi.
 */

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { HeartHandshake, Link2, Pencil, Phone, Plus, UserMinus } from "lucide-react";
import {
  accepterRattachement,
  addTutelle,
  annulerRattachement,
  delierTutelle,
  detacherTutelle,
  rattacherTutelle,
  refuserRattachement,
  retirerTutelle,
  updateTutelle,
  type TutellePortee,
} from "@/app/actions/tutelles";
import { EmptyState } from "@/components/ui/empty-state";
import { Avatar } from "@/components/vireo/Avatar";
import { useConfirm } from "@/components/vireo/ConfirmDialog";
import { Menu } from "@/components/vireo/Menu";
import { Modal } from "@/components/vireo/Modal";

export interface Tutelle {
  id: number;
  first_name: string;
  last_name: string;
  relation: string;
  linked_user?: number | string | null;
  avatar_url?: string | null;
  phone?: string | null;
  /** `pending` tant que le proche n'a pas répondu, `linked` une fois accepté. */
  link_status?: "none" | "pending" | "linked";
  /** Le numéro que le tuteur a saisi — jamais le nom du compte visé. */
  pending_phone?: string | null;
  created_at?: string | null;
}

type Resultat = { success?: true; error?: string };

const dateFmt = new Intl.DateTimeFormat("fr-SN", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

const fullName = (t: { first_name?: string; last_name?: string }) =>
  `${t.first_name ?? ""} ${t.last_name ?? ""}`.trim();

export function TutelleClient({
  initialTutelles,
  portent = [],
}: {
  initialTutelles: Tutelle[];
  /** Les fiches d'AUTRES membres qui me visent : demandes et liens acceptés. */
  portent?: TutellePortee[];
}) {
  const router = useRouter();
  const { ask, dialog } = useConfirm();
  const [isOpen, setIsOpen] = useState(false);
  /* La fiche qu'on corrige — `null` : la même modale sert à l'ajout. */
  const [editing, setEditing] = useState<Tutelle | null>(null);
  const [isPending, startTransition] = useTransition();
  const [errorMsg, setErrorMsg] = useState("");

  const ouvrirAjout = () => {
    setEditing(null);
    setErrorMsg("");
    setIsOpen(true);
  };

  const ouvrirCorrection = (t: Tutelle) => {
    setEditing(t);
    setErrorMsg("");
    setIsOpen(true);
  };

  /* La fiche dont on demande le rattachement — `null` : modale fermée. */
  const [linking, setLinking] = useState<Tutelle | null>(null);
  const [linkError, setLinkError] = useState("");
  /* Contrôlé : une action de formulaire réinitialise les champs libres, et
     le numéro mal saisi disparaissait avec le message qui le corrige. */
  const [linkPhone, setLinkPhone] = useState("");
  /* Le geste en cours (`accepter-12`…) : un seul bouton patiente à la fois. */
  const [busy, setBusy] = useState<string | null>(null);

  /** Un geste réseau : bouton occupé, toast d'issue, page rafraîchie. */
  const run = async (cle: string, action: () => Promise<Resultat>, succes: string) => {
    setBusy(cle);
    try {
      const res = await action();
      if (res.error) {
        toast.error(res.error);
        /* Lève pour que la confirmation reste ouverte et réessayable. */
        throw new Error(res.error);
      }
      toast.success(succes);
      router.refresh();
    } finally {
      setBusy(null);
    }
  };

  /* `ask` attend une promesse qui RÉSOUT pour se fermer : l'échec est déjà
     annoncé en toast, on ne le relaie pas plus haut. */
  const confirmer = (cle: string, action: () => Promise<Resultat>, succes: string) => () =>
    run(cle, action, succes).catch(() => undefined);

  const handleLink = () => {
    if (!linking) return;
    const phone = linkPhone;
    setLinkError("");
    startTransition(async () => {
      const res = await rattacherTutelle(linking.id, phone);
      if (res.error) {
        setLinkError(res.error);
        return;
      }
      toast.success("Demande envoyée. Elle attend l'accord de votre proche.");
      setLinking(null);
      router.refresh();
    });
  };

  /* Trié par ordre d'enregistrement décroissant : le proche qu'on vient
     d'ajouter se voit en tête, ce qui confirme l'enregistrement. */
  const tutelles = useMemo(
    () =>
      [...initialTutelles].sort((a, b) =>
        (b.created_at ?? "").localeCompare(a.created_at ?? ""),
      ),
    [initialTutelles],
  );

  const handleSave = (formData: FormData) => {
    setErrorMsg("");
    const fiche = editing;
    startTransition(async () => {
      const res = fiche ? await updateTutelle(fiche.id, formData) : await addTutelle(formData);
      if (res.error) {
        setErrorMsg(res.error);
        return;
      }
      if (fiche) toast.success("Fiche corrigée.");
      setIsOpen(false);
      /* Sans ce rafraîchissement, la liste rendue côté serveur reste celle
         d'avant l'ajout. */
      router.refresh();
    });
  };

  return (
    <>
      {portent.length > 0 && (
        <div className="ax-card">
          <div className="ax-card__header">
            <div className="ax-card__titles">
              <h2 className="ax-card__title">Ceux qui vous portent</h2>
              <p className="ax-card__subtitle">
                Des membres qui font des Jëfs en votre nom.
              </p>
            </div>
          </div>
          <ul className="ax-list ax-list--comfortable">
            {portent.map((p) => (
              <li key={p.id} className="ax-list__row">
                <Avatar
                  className="ax-list__leading"
                  src={p.tutor_avatar_url}
                  name={p.tutor_name}
                  size="md"
                />
                <span className="ax-list__content">
                  <span className="ax-list__title">{p.tutor_name}</span>
                  <span className="ax-list__meta">
                    vous porte sous le nom de {fullName(p)}
                    {p.relation ? ` (${p.relation})` : ""}
                  </span>
                  {p.link_status === "pending" && (
                    <span className="ax-text-subtle text-xs">
                      En acceptant, vous verrez les Jëfs faits en votre nom — ceux
                      d&apos;avant compris — et cette personne verra votre numéro
                      et votre photo.
                    </span>
                  )}
                </span>
                <span className="ax-list__trailing ax-cluster gap-2">
                  {p.link_status === "pending" ? (
                    <>
                      <button
                        type="button"
                        className="ax-btn ax-btn--ghost ax-btn--sm"
                        disabled={busy !== null}
                        onClick={() =>
                          ask({
                            title: "Refuser la demande ?",
                            description:
                              "La personne qui vous porte en sera informée. Elle pourra toujours contribuer en votre nom, sans que vous le voyiez ici.",
                            confirmLabel: "Refuser",
                            onConfirm: confirmer(
                              `refuser-${p.id}`,
                              () => refuserRattachement(p.id),
                              "Demande refusée.",
                            ),
                          })
                        }
                      >
                        <span className="ax-btn__label">Refuser</span>
                      </button>
                      <button
                        type="button"
                        className="ax-btn ax-btn--primary ax-btn--sm"
                        disabled={busy !== null}
                        aria-busy={busy === `accepter-${p.id}`}
                        onClick={() =>
                          run(
                            `accepter-${p.id}`,
                            () => accepterRattachement(p.id),
                            "Rattachement accepté : les Jëfs faits en votre nom sont dans votre historique.",
                          ).catch(() => undefined)
                        }
                      >
                        <span className="ax-btn__label">
                          {busy === `accepter-${p.id}` ? "Un instant…" : "Accepter"}
                        </span>
                      </button>
                    </>
                  ) : (
                    <>
                      <span className="ax-badge ax-badge--info ax-badge--sm">
                        <Link2 className="ax-badge__icon" aria-hidden="true" />
                        Lié
                      </span>
                      <button
                        type="button"
                        className="ax-btn ax-btn--ghost ax-btn--sm"
                        disabled={busy !== null}
                        onClick={() =>
                          ask({
                            title: `Vous détacher de ${p.tutor_name} ?`,
                            description:
                              "Vous ne verrez plus les Jëfs faits en votre nom. Ils restent au registre.",
                            confirmLabel: "Me détacher",
                            onConfirm: confirmer(
                              `detacher-${p.id}`,
                              () => detacherTutelle(p.id),
                              "Votre compte est détaché.",
                            ),
                          })
                        }
                      >
                        <span className="ax-btn__label">Me détacher</span>
                      </button>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="ax-card">
        <div className="ax-card__header">
          <div className="ax-card__titles">
            <h2 className="ax-card__title">Proches sous tutelle</h2>
            <p className="ax-card__subtitle">
              Vous pouvez faire un Jëf en leur nom.
            </p>
          </div>
          <button
            type="button"
            className="ax-btn ax-btn--primary"
            onClick={ouvrirAjout}
          >
            <Plus className="ax-btn__icon" size={16} aria-hidden="true" />
            <span className="ax-btn__label">Ajouter un proche</span>
          </button>
        </div>

        {tutelles.length === 0 ? (
          <div className="ax-card__body">
            <EmptyState
              icon={HeartHandshake}
              title="Aucun proche enregistré"
              description="Ajoutez un membre de votre famille pour prendre en charge ses participations et ses dons."
              action={
                <button
                  type="button"
                  className="ax-btn ax-btn--primary"
                  onClick={ouvrirAjout}
                >
                  <Plus className="ax-btn__icon" size={16} aria-hidden="true" />
                  <span className="ax-btn__label">Ajouter un proche</span>
                </button>
              }
            />
          </div>
        ) : (
          <ul className="ax-list ax-list--comfortable">
            {tutelles.map((t) => (
              <li key={t.id} className="ax-list__row">
                <Avatar
                  className="ax-list__leading"
                  src={t.avatar_url}
                  name={fullName(t)}
                  size="md"
                />

                <span className="ax-list__content">
                  <span className="ax-list__title">{fullName(t)}</span>
                  <span className="ax-list__meta ax-cluster gap-3">
                    <span className="capitalize">{t.relation}</span>
                    {t.phone && (
                      <span className="ax-cluster gap-1">
                        <Phone size={12} aria-hidden="true" />
                        <span className="font-mono tabular">{t.phone}</span>
                      </span>
                    )}
                  </span>
                </span>

                <span className="ax-list__trailing flex-col items-end gap-1">
                  {t.link_status === "linked" || (!t.link_status && t.linked_user) ? (
                    <span className="ax-cluster gap-2">
                      <span className="ax-badge ax-badge--info ax-badge--sm">
                        <Link2 className="ax-badge__icon" aria-hidden="true" />
                        Compte lié
                      </span>
                      <button
                        type="button"
                        className="ax-btn ax-btn--link ax-btn--sm"
                        disabled={busy !== null}
                        onClick={() =>
                          ask({
                            title: `Retirer le lien avec le compte de ${fullName(t)} ?`,
                            description:
                              "Ce proche ne verra plus les Jëfs faits en son nom. Ces Jëfs restent à votre registre, à son nom.",
                            confirmLabel: "Retirer le lien",
                            onConfirm: confirmer(
                              `delier-${t.id}`,
                              () => delierTutelle(t.id),
                              "Le lien est retiré.",
                            ),
                          })
                        }
                      >
                        <span className="ax-btn__label">Retirer le lien</span>
                      </button>
                    </span>
                  ) : t.link_status === "pending" ? (
                    <span className="ax-cluster gap-2">
                      <span className="ax-badge ax-badge--warning ax-badge--sm">
                        En attente · {t.pending_phone}
                      </span>
                      <button
                        type="button"
                        className="ax-btn ax-btn--link ax-btn--sm"
                        disabled={busy !== null}
                        onClick={() =>
                          run(
                            `annuler-${t.id}`,
                            () => annulerRattachement(t.id),
                            "Demande annulée.",
                          ).catch(() => undefined)
                        }
                      >
                        <span className="ax-btn__label">Annuler</span>
                      </button>
                    </span>
                  ) : (
                    <span className="ax-cluster gap-2">
                      <span className="ax-badge ax-badge--neutral ax-badge--sm">
                        Sans compte
                      </span>
                      <button
                        type="button"
                        className="ax-btn ax-btn--link ax-btn--sm"
                        onClick={() => {
                          setLinkError("");
                          setLinkPhone("");
                          setLinking(t);
                        }}
                      >
                        <span className="ax-btn__label">Rattacher à son compte</span>
                      </button>
                    </span>
                  )}
                  {t.created_at && (
                    <span className="ax-text-subtle text-xs">
                      Depuis le {dateFmt.format(new Date(t.created_at))}
                    </span>
                  )}
                </span>

                {/* Toujours visible : le survol n'existe pas au doigt. */}
                <Menu
                  label={`Actions pour ${fullName(t)}`}
                  items={[
                    {
                      label: "Corriger la fiche",
                      icon: Pencil,
                      onSelect: () => ouvrirCorrection(t),
                    },
                    {
                      label: "Retirer ce proche",
                      icon: UserMinus,
                      danger: true,
                      separatorBefore: true,
                      disabled: busy !== null,
                      onSelect: () =>
                        ask({
                          title: `Retirer ${fullName(t)} ?`,
                          description:
                            t.link_status === "linked"
                              ? "Vous ne pourrez plus contribuer en son nom. Les Jëfs déjà faits restent à votre registre, à son nom, et ce proche les voit toujours."
                              : "Vous ne pourrez plus contribuer en son nom. Les Jëfs déjà faits pour cette personne restent à votre registre.",
                          confirmLabel: "Retirer",
                          onConfirm: confirmer(
                            `retirer-${t.id}`,
                            () => retirerTutelle(t.id),
                            `${fullName(t)} est retiré de vos tutelles.`,
                          ),
                        }),
                    },
                  ]}
                />
              </li>
            ))}
          </ul>
        )}
      </div>

      <Modal
        open={isOpen}
        onOpenChange={setIsOpen}
        title={editing ? `Corriger la fiche de ${fullName(editing)}` : "Nouveau proche"}
        description={
          editing
            ? "Les Jëfs déjà faits gardent le nom inscrit au moment du paiement."
            : "Vous pourrez ensuite payer des Jëfs en son nom."
        }
        size="sm"
      >
        {/* `key` : passer d'une fiche à l'autre remonte le formulaire avec ses
            valeurs de départ, sans effet qui recopie un état dans un autre. */}
        <form key={editing?.id ?? "nouveau"} action={handleSave} className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="ax-field">
              <label className="ax-field__label" htmlFor="firstName">
                Prénom
                <span className="ax-field__required" aria-hidden="true"> *</span>
              </label>
              <input
                id="firstName"
                name="firstName"
                className="ax-input"
                defaultValue={editing?.first_name ?? ""}
                required
              />
            </div>
            <div className="ax-field">
              <label className="ax-field__label" htmlFor="lastName">
                Nom
                <span className="ax-field__required" aria-hidden="true"> *</span>
              </label>
              <input
                id="lastName"
                name="lastName"
                className="ax-input"
                defaultValue={editing?.last_name ?? ""}
                required
              />
            </div>
          </div>

          <div className="ax-field">
            <label className="ax-field__label" htmlFor="relation">
              Lien de parenté
              <span className="ax-field__required" aria-hidden="true"> *</span>
            </label>
            <input
              id="relation"
              name="relation"
              className="ax-input"
              placeholder="Fils, Fille, Épouse…"
              defaultValue={editing?.relation ?? ""}
              required
            />
          </div>

          {errorMsg && (
            <p className="ax-field__message ax-field__message--error">
              {errorMsg}
            </p>
          )}

          <button
            type="submit"
            className="ax-btn ax-btn--primary ax-btn--block"
            disabled={isPending}
          >
            <span className="ax-btn__label">
              {isPending ? "Enregistrement…" : editing ? "Enregistrer la correction" : "Enregistrer"}
            </span>
          </button>
        </form>
      </Modal>

      {/* Un numéro, rien d'autre : pas d'annuaire, pas de recherche par nom.
          L'erreur du serveur (« aucun membre actif n'utilise ce numéro »…)
          s'affiche sous le champ, là où on corrige. */}
      <Modal
        open={linking !== null}
        onOpenChange={(o) => {
          if (!o) setLinking(null);
        }}
        title={linking ? `Rattacher ${fullName(linking)} à son compte` : "Rattacher"}
        description="Saisissez le numéro avec lequel ce proche se connecte à Yessal Gui. Ce proche recevra une demande à accepter."
        size="sm"
      >
        <form action={handleLink} className="flex flex-col gap-4">
          <div className="ax-field">
            <label className="ax-field__label" htmlFor="phone">
              Numéro de téléphone
              <span className="ax-field__required" aria-hidden="true"> *</span>
            </label>
            <input
              id="phone"
              name="phone"
              type="tel"
              autoComplete="tel"
              className="ax-input"
              placeholder="77 000 00 00 ou +33 6 12 34 56 78"
              required
              value={linkPhone}
              onChange={(e) => {
                setLinkPhone(e.target.value);
                setLinkError("");
              }}
              aria-invalid={linkError ? true : undefined}
              aria-describedby={linkError ? "phone-error" : undefined}
            />
          </div>

          {linkError && (
            <p id="phone-error" className="ax-field__message ax-field__message--error">
              {linkError}
            </p>
          )}

          <button
            type="submit"
            className="ax-btn ax-btn--primary ax-btn--block"
            disabled={isPending}
          >
            <span className="ax-btn__label">
              {isPending ? "Envoi…" : "Envoyer la demande"}
            </span>
          </button>
        </form>
      </Modal>

      {dialog}
    </>
  );
}
