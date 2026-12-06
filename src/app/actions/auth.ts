"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  messageForErrors,
  messageForStatus,
  type ApiResult,
} from "@/lib/api-result";
import { clientIpHeaders } from "@/lib/client-ip";

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000";

const ACCESS_COOKIE = "session-yessal";
const REFRESH_COOKIE = "refresh-yessal";

/** Attributs communs aux deux cookies de session. */
const SESSION_COOKIE = {
  httpOnly: true,
  path: "/",
  maxAge: 60 * 60,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
};

function extractApiError(payload: unknown, fallback: string) {
  if (!payload || typeof payload !== "object") return fallback;

  if ("detail" in payload && typeof payload.detail === "string") {
    return payload.detail;
  }

  for (const value of Object.values(payload)) {
    if (typeof value === "string") return value;
    if (
      Array.isArray(value) &&
      value.length > 0 &&
      typeof value[0] === "string"
    ) {
      return value[0];
    }
  }

  return fallback;
}

export async function loginAction(formData: FormData) {
  const identifier = formData.get("identifier");
  const password = formData.get("password");

  if (!identifier || !password) {
    return { error: "Veuillez remplir tous les champs." };
  }

  try {
    const response = await fetch(`${BACKEND_URL}/api/auth/login/`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(await clientIpHeaders()),
      },
      body: JSON.stringify({ identifier, password }),
    });

    const data = await response.json();

    if (!response.ok) {
      return { error: messageForErrors(data, "Identifiants invalides.") };
    }

    const cookiesList = await cookies();
    cookiesList.set({ ...SESSION_COOKIE, name: ACCESS_COOKIE, value: data.access });

    /*
     * Le backend renvoie DEUX jetons : `access`, valable une heure, et
     * `refresh`, valable un jour. Seul le premier était conservé — le second
     * était lu, puis abandonné. Au bout d'une heure, la session mourait sans
     * recours, alors que `/api/auth/refresh/` existait précisément pour la
     * prolonger. C'est l'intergiciel qui s'en sert (voir middleware.ts).
     */
    if (typeof data.refresh === "string") {
      cookiesList.set({
        ...SESSION_COOKIE,
        name: REFRESH_COOKIE,
        value: data.refresh,
        maxAge: 60 * 60 * 24,
      });
    }

    return { success: true };
  } catch (error) {
    console.error("Login Error:", error);
    return { error: "Erreur de connexion au serveur." };
  }
}

export async function logoutAction() {
  const cookiesList = await cookies();
  cookiesList.delete(ACCESS_COOKIE);
  // Sans cette ligne, le jeton de rafraîchissement survivait à la déconnexion
  // et l'intergiciel refabriquait une session au premier /dashboard.
  cookiesList.delete(REFRESH_COOKIE);
  return { success: true };
}

export async function registerAction(formData: FormData) {
  const data = Object.fromEntries(formData);
  const email = String(data.email || "").trim();
  const phone = String(data.phone || "").trim();
  if (!email && !phone) {
    return {
      error: "Un email ou un numéro de téléphone est obligatoire.",
    };
  }

  /* Case « J'accepte les conditions d'utilisation » : une case cochée arrive
     en `"on"`, une case vide n'arrive pas. Le serveur attend un booléen. */
  if (formData.get("accept_terms") !== "on") {
    return { error: "Acceptez les conditions d'utilisation pour envoyer votre demande." };
  }

  data.email = email;
  data.phone = phone;
  const payload: Record<string, unknown> = { ...data, accept_terms: true };
  try {
    const res = await fetch(`${BACKEND_URL}/api/auth/register/`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(await clientIpHeaders()) },
      body: JSON.stringify(payload),
    });
    const result = await res.json();
    if (!res.ok) {
      return {
        error: extractApiError(result, "Échec de l'inscription."),
      };
    }
    return { success: true };
  } catch (err) {
    console.error(err);
    return { error: "Erreur réseau." };
  }
}

export async function forgotPasswordAction(email: string) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/auth/forgot-password/`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(await clientIpHeaders()) },
      body: JSON.stringify({ email }),
    });
    const result = await res.json();
    if (!res.ok) return { error: messageForErrors(result, "Échec de la demande.") };
    return { success: true, message: result.detail };
  } catch (err) {
    console.error(err);
    return { error: "Erreur réseau." };
  }
}

/**
 * Second temps du parcours « mot de passe oublié » : échange le lien reçu
 * par courriel contre un nouveau mot de passe.
 *
 * `uid` et `token` sont relayés tels quels — le front ne les interprète pas,
 * seul le backend sait si le jeton est encore valide. Un jeton Django est
 * dérivé du mot de passe actuel : il devient caduc dès qu'il a servi, sans
 * qu'aucun état ne soit stocké.
 *
 * Aucun cookie n'est posé ici, volontairement : réinitialiser son mot de passe
 * ferme TOUTES les sessions du compte, et connecter automatiquement celle-ci
 * irait contre le but — on réinitialise souvent parce qu'on soupçonne un accès
 * non désiré.
 */
export async function resetPasswordAction(
  uid: string,
  token: string,
  newPassword: string,
) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/auth/reset-password/`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(await clientIpHeaders()) },
      body: JSON.stringify({ uid, token, new_password: newPassword }),
    });

    const result = await res.json().catch(() => null);

    if (!res.ok) {
      return {
        error: extractApiError(
          result,
          "Ce lien n'est plus valable. Refaites une demande.",
        ),
      };
    }

    return { success: true, message: result?.detail };
  } catch (err) {
    console.error("resetPasswordAction:", err);
    return { error: "Erreur de connexion au serveur." };
  }
}

/*
 * ═══════════════════════════════════════════════════════════════════════════
 * Changement de mot de passe par l'intéressé
 * ═══════════════════════════════════════════════════════════════════════════
 * Les comptes créés par un tiers — inscription rapide d'un collecteur, import
 * Excel — reçoivent un mot de passe qu'ils n'ont pas choisi, et que d'autres
 * connaissent. Le backend lève alors `must_change_password`, et l'interface le
 * signale à chaque écran jusqu'à ce que ce soit fait.
 *
 * Encore fallait-il pouvoir le faire : aucun endpoint ne le permettait, et
 * `ProfileUpdateSerializer` ne porte pas le champ. Seul « mot de passe oublié »
 * existait, ce qui suppose une adresse e-mail — précisément ce qui manque à
 * une partie des membres inscrits sur le terrain.
 */
export async function changePasswordAction(
  currentPassword: string,
  newPassword: string,
) {
  try {
    const cookiesList = await cookies();
    const token = cookiesList.get("session-yessal")?.value;

    if (!token) return { error: "Session expirée. Reconnectez-vous." };

    const res = await fetch(`${BACKEND_URL}/api/auth/change-password/`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        current_password: currentPassword,
        new_password: newPassword,
      }),
    });

    const result = await res.json().catch(() => null);

    if (!res.ok) {
      return {
        error: extractApiError(result, "Impossible de modifier le mot de passe."),
      };
    }

    /*
     * Changer son mot de passe ferme TOUTES les sessions du compte — c'est le
     * but : on le change souvent parce qu'on le croit connu d'un autre. Sans ce
     * qui suit, la session d'où part la demande tomberait avec les autres, et
     * l'écran suivant renverrait vers la page de connexion.
     *
     * Le backend réémet donc un jeton sur la nouvelle génération, qu'on pose
     * ici à la place de l'ancien. L'intéressé reste connecté sur cet appareil,
     * et nulle part ailleurs.
     */
    if (typeof result?.access === "string") {
      cookiesList.set({ ...SESSION_COOKIE, name: ACCESS_COOKIE, value: result.access });
    }
    if (typeof result?.refresh === "string") {
      cookiesList.set({
        ...SESSION_COOKIE,
        name: REFRESH_COOKIE,
        value: result.refresh,
        maxAge: 60 * 60 * 24,
      });
    } else {
      // Le changement de mot de passe invalide la génération de jetons : un
      // ancien jeton de rafraîchissement ferait révoquer la session neuve au
      // premier renouvellement.
      cookiesList.delete(REFRESH_COOKIE);
    }

    return { success: true };
  } catch (err) {
    console.error(err);
    return { error: "Erreur réseau." };
  }
}

/*
 * ═══════════════════════════════════════════════════════════════════════════
 * Suppression du compte par l'intéressé
 * ═══════════════════════════════════════════════════════════════════════════
 * Exigée par l'App Store et Google Play. Côté serveur, c'est une
 * ANONYMISATION : nom, téléphone, e-mail, photo, profil, pièces d'identité et
 * proches enregistrés sont effacés ; les Jëfs restent au registre du Kourel,
 * attribués à « Membre supprimé ». Irréversible.
 *
 * Le front ne décide de rien : `can_delete` et `blocking_reason` viennent du
 * backend, qui seul sait si une remise d'espèces en cours, par exemple,
 * interdit de partir maintenant.
 */

/** Ce que la suppression emporterait, tel que le backend le calcule. */
export interface DeletionPreview {
  can_delete: boolean;
  blocking_reason: string | null;
  jefs_count: number;
  /** Entier, en francs CFA. */
  jefs_total: number;
  roles_lost: string[];
  tutelles_count: number;
  /** Demandes de collecte en espèces encore ouvertes : annulées par la suppression. */
  cash_requests_count: number;
  /** Bordereaux de remise signés (apportés ou comptés) : le nom y reste. */
  deposits_signed_count: number;
}

/*
 * Lecture prudente : le point d'entrée est neuf, et un champ absent ne doit
 * pas faire afficher « undefined Jëfs ». Un `can_delete` manquant vaut NON —
 * mieux vaut un formulaire caché à tort qu'une suppression autorisée à tort.
 */
function toDeletionPreview(body: unknown): DeletionPreview | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const int = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : 0;

  return {
    can_delete: b.can_delete === true,
    blocking_reason:
      typeof b.blocking_reason === "string" && b.blocking_reason.trim()
        ? b.blocking_reason
        : null,
    jefs_count: int(b.jefs_count),
    jefs_total: int(b.jefs_total),
    roles_lost: Array.isArray(b.roles_lost)
      ? b.roles_lost.filter((r): r is string => typeof r === "string")
      : [],
    tutelles_count: int(b.tutelles_count),
    cash_requests_count: int(b.cash_requests_count),
    deposits_signed_count: int(b.deposits_signed_count),
  };
}

export async function getDeletionPreview(): Promise<ApiResult<DeletionPreview>> {
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!token) {
    return { error: messageForStatus(401, ""), status: 401, unauthorized: true };
  }

  try {
    const res = await fetch(`${BACKEND_URL}/api/profile/delete/`, {
      cache: "no-store",
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await res.json().catch(() => null);

    if (!res.ok) {
      return {
        error: messageForErrors(
          body,
          messageForStatus(res.status, "Impossible de préparer la suppression."),
        ),
        status: res.status,
        unauthorized: res.status === 401,
      };
    }

    const data = toDeletionPreview(body);
    if (!data) {
      return { error: "Réponse du serveur illisible.", status: res.status };
    }
    return { data, status: res.status };
  } catch (err) {
    console.error("getDeletionPreview:", err);
    return { error: messageForStatus(0, ""), status: 0 };
  }
}

/**
 * Supprime le compte connecté. Ne revient qu'en cas d'échec : après un succès,
 * la session est effacée et la navigation part vers `/suppression-compte`.
 *
 * Le message d'erreur du serveur est rendu TEL QUEL (« Mot de passe
 * incorrect. », ou la raison d'un refus 409) — il est dans `error`, que
 * `messageForErrors` sait lire.
 */
export async function deleteMyAccount(
  password: string,
): Promise<{ error: string }> {
  if (!password) return { error: "Mot de passe requis." };

  const cookiesList = await cookies();
  const token = cookiesList.get(ACCESS_COOKIE)?.value;
  if (!token) return { error: messageForStatus(401, "") };

  try {
    const res = await fetch(`${BACKEND_URL}/api/profile/delete/`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...(await clientIpHeaders()),
      },
      body: JSON.stringify({ password }),
    });

    if (!res.ok) {
      const body = await res.json().catch(() => null);
      return {
        error: messageForErrors(
          body,
          messageForStatus(res.status, "La suppression n'a pas pu aboutir."),
        ),
      };
    }
  } catch (err) {
    console.error("deleteMyAccount:", err);
    return { error: messageForStatus(0, "") };
  }

  /*
   * Le backend a révoqué tous les jetons : on retire les cookies comme le fait
   * la déconnexion. Sans cela, l'intergiciel tenterait de rafraîchir une
   * session morte à la prochaine visite du tableau de bord.
   *
   * `redirect` hors du `try` : il lève une exception que le `catch` avalerait.
   */
  cookiesList.delete(ACCESS_COOKIE);
  cookiesList.delete(REFRESH_COOKIE);
  redirect("/suppression-compte?fait=1");
}
