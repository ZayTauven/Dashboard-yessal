import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";

export const metadata: Metadata = {
  title: "Supprimer son compte",
  description:
    "Comment supprimer votre compte Yessal Gui, depuis l’application ou le site, et ce que la suppression efface.",
};

/*
 * ═══════════════════════════════════════════════════════════════════════════
 * Suppression du compte — page publique
 * ═══════════════════════════════════════════════════════════════════════════
 * Google Play exige une page WEB, lisible sans compte ni application, qui
 * explique comment demander la suppression d'un compte et ce qu'elle efface.
 * Son adresse est déclarée dans la fiche Play : elle ne doit pas changer.
 *
 * Elle sert aussi de point d'arrivée après une suppression faite sur le site
 * (`deleteMyAccount` redirige vers `?fait=1`) : la session vient d'être
 * effacée, c'est donc forcément une page hors session.
 *
 * Le texte suit ce que fait le backend (`POST /api/profile/delete/`) : une
 * anonymisation, pas une suppression de lignes. Si la règle change, cette page
 * change avec elle, et la politique de confidentialité aussi.
 *
 * ⚠ AUCUNE adresse e-mail, pour la même raison que sur /confidentialite : le
 * contact officiel n'est pas confirmé. À ajouter quand il le sera.
 */
const MISE_A_JOUR = "5 décembre 2026";

export default async function SuppressionComptePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { fait } = await searchParams;
  const supprime = fait === "1";

  return (
    <div className="mx-auto w-full max-w-2xl px-5 py-10 sm:py-14">
      <header className="mb-8">
        <BrandMark href="/" size="md" />
        <h1 className="mt-6 text-3xl font-semibold tracking-tight">
          Supprimer son compte Yessal Gui
        </h1>
        <p className="ax-text-muted mt-2 text-sm">
          Dernière mise à jour&nbsp;: {MISE_A_JOUR}
        </p>
      </header>

      {supprime && (
        <div className="ax-alert ax-alert--success mb-8" role="status">
          <CheckCircle2 className="ax-alert__icon" aria-hidden="true" />
          <div className="ax-alert__content">
            <p className="ax-alert__title">Votre compte a été supprimé.</p>
            <p className="ax-alert__message">
              Vous avez été déconnecté de cet appareil, et vos autres sessions
              sont fermées.
            </p>
          </div>
        </div>
      )}

      <article className="ax-prose">
        <p>
          Vous pouvez supprimer vous-même votre compte Yessal Gui, à tout
          moment, depuis l’application mobile ou depuis le site. La suppression
          est immédiate et définitive.
        </p>

        <h2>Depuis l’application Yessal Gui</h2>
        <ol>
          <li>Ouvrez l’application et connectez-vous.</li>
          <li>
            Allez dans <strong>Profil</strong>, puis{" "}
            <strong>Réglages</strong>.
          </li>
          <li>
            Touchez <strong>Supprimer mon compte</strong>, lisez ce qui sera
            effacé, puis confirmez avec votre mot de passe.
          </li>
        </ol>

        <h2>Depuis le site</h2>
        <ol>
          <li>
            <Link href="/login" className="ax-link">
              Connectez-vous
            </Link>{" "}
            au site Yessal Gui.
          </li>
          <li>
            Ouvrez <strong>Mon profil</strong>&nbsp;: la section{" "}
            <strong>Supprimer mon compte</strong> se trouve en bas de la page.
          </li>
          <li>
            Lisez ce qui sera effacé, puis confirmez avec votre mot de passe.
          </li>
        </ol>
        <p>
          Mot de passe oublié&nbsp;?{" "}
          <Link href="/forgot-password" className="ax-link">
            Choisissez-en un nouveau
          </Link>
          , ou adressez-vous au coordinateur de votre Daara ou à un
          administrateur.
        </p>
        <p>
          Votre compte n’est pas encore validé, ou il est bloqué&nbsp;? Vous ne
          pouvez pas vous connecter&nbsp;: demandez la suppression au
          coordinateur de votre Daara ou à un administrateur, qui l’exécute
          depuis l’administration.
        </p>
        <p>
          La suppression est refusée dans deux cas, le temps de les
          régler&nbsp;: vous êtes collecteur et vous détenez des espèces que
          vous n’avez pas encore remises (faites d’abord votre remise)&nbsp;;
          vous êtes le dernier administrateur du Kourel (nommez-en d’abord un
          autre). L’écran en donne alors la raison.
        </p>

        <h2>Ce qui est effacé</h2>
        <ul>
          <li>
            votre prénom, votre nom, votre numéro de téléphone, votre adresse
            e-mail et votre photo&nbsp;;
          </li>
          <li>
            votre profil&nbsp;: date de naissance, genre, pays de résidence,
            ville, adresse, situation matrimoniale et groupe sanguin&nbsp;;
          </li>
          <li>vos pièces d’identité, photos et numéros compris&nbsp;;</li>
          <li>les proches que vous aviez enregistrés sous votre tutelle&nbsp;;</li>
          <li>
            votre nom sur les annonces de vos Jëfs dans les canaux, dans les
            notifications des autres membres et dans les messages automatiques
            des discussions («&nbsp;… a rejoint le salon&nbsp;»).
          </li>
        </ul>
        <p>
          Vos demandes de collecte en espèces encore ouvertes sont annulées, et
          le collecteur qui devait passer est prévenu.
        </p>
        <p>
          Vous ne pouvez plus vous connecter, ni sur l’application ni sur le
          site, et le compte ne peut pas être rétabli.
        </p>

        <h2>Ce qui reste</h2>
        <ul>
          <li>
            <strong>Vos Jëfs</strong> — Ndiguel, montant, date et moyen de
            paiement — restent au registre du Kourel, attribués à
            «&nbsp;Membre supprimé&nbsp;», avec le Daara, le titre et le pays
            que vous aviez ce jour-là, pour que les totaux par Daara restent
            justes. Ils font partie des comptes du Kourel&nbsp;; votre nom n’y
            figure plus.
          </li>
          <li>
            <strong>Les messages, photos, vidéos et fichiers</strong> que vous
            avez envoyés dans les discussions restent visibles de leurs
            participants, sous «&nbsp;Membre supprimé&nbsp;».
          </li>
          <li>
            <strong>Si vous étiez collecteur ou administrateur</strong>, votre
            nom reste sur les bordereaux de remise d’espèces que vous avez
            signés&nbsp;: ce sont des pièces comptables du Kourel.
          </li>
          <li>
            <strong>Le journal des actions</strong>, consultable par
            l’administration seule, garde la trace des opérations faites sur
            votre compte, dont sa suppression.
          </li>
          <li>
            <strong>Vos paiements en ligne</strong> restent enregistrés chez
            Bictorys, le prestataire de paiement, qui les conserve selon ses
            propres obligations.
          </li>
          <li>
            <strong>Les sauvegardes</strong> de la base de données peuvent
            contenir vos anciennes informations jusqu’à leur remplacement par
            des sauvegardes plus récentes.
          </li>
        </ul>

        <p>
          Pour le détail des données que Yessal Gui enregistre et de qui les
          voit, lisez la{" "}
          <Link href="/confidentialite" className="ax-link">
            politique de confidentialité
          </Link>
          .
        </p>
      </article>

      <p className="mt-10">
        <Link href="/" className="ax-link text-sm">
          <ArrowLeft size={13} className="inline" aria-hidden="true" /> Retour à
          l’accueil
        </Link>
      </p>
    </div>
  );
}
