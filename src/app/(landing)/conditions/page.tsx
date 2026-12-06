import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";

export const metadata: Metadata = {
  title: "Conditions d’utilisation",
  description:
    "Les règles de la messagerie Yessal Gui : ce qui n’y a pas sa place, comment signaler, bloquer, et ce que fait l’administration.",
};

/*
 * ═══════════════════════════════════════════════════════════════════════════
 * Conditions d'utilisation — page publique (lot stores S3, 2026-12-05)
 * ═══════════════════════════════════════════════════════════════════════════
 * Apple (App Review 1.2) exige, pour une app où les membres publient, des
 * conditions acceptées qui disent clairement que les contenus abusifs et les
 * membres abusifs ne sont pas tolérés. Elles sont acceptées à l'inscription,
 * ou avant le premier message (`POST /api/profile/accept-terms/`).
 *
 * ⚠ PROPOSITION À VALIDER PAR LE KOUREL (question Q5 du cadrage
 * `CONFORMITE_STORES_2026-12-05.md`). Ni nom d'entité juridique, ni adresse
 * e-mail : ils ne sont pas confirmés (Q2). Les ajouter quand ils le seront,
 * et changer MISE_A_JOUR.
 *
 * Le texte suit ce que fait le code (`comms/moderation.py`). Si la règle
 * change, cette page change avec elle.
 */
const MISE_A_JOUR = "5 décembre 2026";

export default function ConditionsPage() {
  return (
    <div className="mx-auto w-full max-w-2xl px-5 py-10 sm:py-14">
      <header className="mb-8">
        <BrandMark href="/" size="md" />
        <h1 className="mt-6 text-3xl font-semibold tracking-tight">
          Conditions d’utilisation
        </h1>
        <p className="ax-text-muted mt-2 text-sm">
          Dernière mise à jour&nbsp;: {MISE_A_JOUR}
        </p>
      </header>

      <article className="ax-prose">
        <p>
          Yessal Gui est l’espace numérique du Kourel&nbsp;: les membres y
          suivent les Ndiguels, enregistrent leurs Jëfs et se parlent dans la
          messagerie. En créant un compte, ou en acceptant ces conditions dans
          l’application, vous vous engagez à les respecter.
        </p>

        <h2>Ce qui n’a pas sa place ici</h2>
        <p>
          La messagerie réunit des membres d’un même Kourel. Le respect y est
          la règle, et la tolérance est nulle pour&nbsp;:
        </p>
        <ul>
          <li>les insultes, le harcèlement et les moqueries visant une personne&nbsp;;</li>
          <li>
            les propos haineux, en raison de l’origine, de la religion, de la
            confrérie, du sexe, d’un handicap ou de tout autre motif&nbsp;;
          </li>
          <li>les menaces, l’appel à la violence et l’intimidation&nbsp;;</li>
          <li>les contenus sexuels ou pornographiques&nbsp;;</li>
          <li>
            les arnaques, les fausses collectes, les demandes d’argent hors des
            moyens prévus par l’application, et le spam&nbsp;;
          </li>
          <li>
            la publication des informations personnelles d’autrui (numéro,
            adresse, photo) sans son accord&nbsp;;
          </li>
          <li>tout contenu illégal au Sénégal ou dans votre pays de résidence.</li>
        </ul>
        <p>
          Ces règles valent pour les messages, les photos, les vidéos, les
          notes vocales, les fichiers et les noms de salons.
        </p>

        <h2>Signaler un message</h2>
        <p>
          Dans l’application comme sur le site, chaque message peut être
          signalé&nbsp;: choisissez un motif, ajoutez si vous le souhaitez un
          commentaire. L’auteur du message n’est pas informé de votre
          signalement, et votre nom n’est montré qu’à l’administration.
        </p>

        <h2>Bloquer un membre</h2>
        <p>
          Vous pouvez bloquer un membre à tout moment, sans avoir à vous
          justifier. Vous ne voyez plus ses messages, ni en discussion directe
          ni dans les salons, il ne peut plus vous écrire en discussion
          directe, et vous ne recevez plus aucune notification de sa part. Il
          ne reçoit aucune notification de ce blocage. Dans un salon que vous
          partagez, il peut encore lire vos messages&nbsp;: si son comportement
          y pose problème, signalez-le. Vous le débloquez quand vous voulez,
          depuis vos réglages.
        </p>

        <h2>Ce que fait l’administration</h2>
        <p>
          Chaque signalement est transmis à l’administration du Kourel, qui
          s’engage à l’examiner <strong>sous 24&nbsp;heures</strong>. Elle lit
          le message signalé et les messages qui l’entourent, puis
          décide&nbsp;: classer le signalement, retirer le message, retirer son
          auteur du salon, ou suspendre son compte. Le membre qui a signalé
          est prévenu que son signalement a été examiné.
        </p>
        <p>
          Dans un salon, ses modérateurs reçoivent aussi le signalement et
          peuvent le traiter&nbsp;: classer, retirer le message ou retirer son
          auteur du salon. Ils ne voient pas qui a signalé. Suspendre un
          compte reste une décision de l’administration, comme tout ce qui
          touche aux discussions directes et aux messages d’un
          administrateur.
        </p>
        <p>
          Un compte suspendu ne peut plus se connecter. En cas de manquement
          grave ou répété, l’administration peut refuser une nouvelle
          inscription.
        </p>

        <h2>Votre compte</h2>
        <p>
          Vous êtes responsable de ce que vous publiez et de la confidentialité
          de votre mot de passe. Vous pouvez supprimer votre compte à tout
          moment&nbsp;: la marche à suivre est sur la page{" "}
          <Link href="/suppression-compte" className="ax-link">
            Supprimer son compte
          </Link>
          . Pour les données que nous enregistrons et ceux qui les voient,
          lisez la{" "}
          <Link href="/confidentialite" className="ax-link">
            politique de confidentialité
          </Link>
          .
        </p>

        <h2>Les Jëfs</h2>
        <p>
          Un Jëf est une contribution volontaire au Kourel. Il se règle par les
          moyens proposés dans l’application (Wave, Orange Money, carte
          bancaire, virement ou espèces remises à un collecteur du Kourel).
          Personne ne doit vous demander d’argent par la messagerie&nbsp;: si
          cela arrive, signalez le message.
        </p>

        <h2>Évolution de ces conditions</h2>
        <p>
          Si ces conditions changent, la date en haut de cette page change
          aussi, et l’application peut vous demander de les accepter à
          nouveau.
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
