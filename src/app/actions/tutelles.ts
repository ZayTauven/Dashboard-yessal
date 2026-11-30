"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { messageForErrors } from "@/lib/api-result";

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000";

async function getAuthHeader(): Promise<Record<string, string>> {
  const cookiesList = await cookies();
  const token = cookiesList.get("session-yessal")?.value;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function getTutelles() {
  try {
    const res = await fetch(`${BACKEND_URL}/api/tutelles/`, {
      cache: "no-store",
      headers: {
        ...(await getAuthHeader()),
      },
    });

    if (!res.ok) {
      return {
        error: "Erreur lors de la récupération des tutelles.",
        data: [],
      };
    }

    const data = await res.json();
    return { data };
  } catch (err) {
    console.error(err);
    return { error: "Erreur de connexion au serveur.", data: [] };
  }
}

export async function addTutelle(formData: FormData) {
  const firstName = formData.get("firstName");
  const lastName = formData.get("lastName");
  const relation = formData.get("relation");

  if (!firstName || !lastName || !relation) {
    return { error: "Veuillez remplir tous les champs." };
  }

  try {
    const res = await fetch(`${BACKEND_URL}/api/tutelles/`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(await getAuthHeader()),
      },
      body: JSON.stringify({
        first_name: firstName,
        last_name: lastName,
        relation: relation,
      }),
    });

    if (!res.ok) {
      const data = await res.json();
      return { error: messageForErrors(data, "Erreur lors de l'ajout de la tutelle.") };
    }

    revalidatePath("/dashboard/tutelles");
    return { success: true };
  } catch (err) {
    console.error(err);
    return { error: "Erreur de connexion au serveur." };
  }
}

/* ═══════════════════════════════════════════════════════════════════════════
 * Le rattachement d'une fiche au compte du proche
 * ═══════════════════════════════════════════════════════════════════════════
 * Le tuteur demande par le numéro EXACT ; le proche accepte ou refuse ; chacun
 * peut défaire le lien. Chaque geste renvoie `{ error }` ou `{ success }` et
 * rafraîchit la page : les deux côtés vivent sur « Mes tutelles ».
 */

export interface TutellePortee {
  id: number;
  first_name: string;
  last_name: string;
  relation: string;
  tutor_name: string;
  tutor_avatar_url: string | null;
  link_status: "pending" | "linked";
  link_requested_at: string | null;
  archived: boolean;
}

/** Les fiches d'autres membres qui me visent : demandes et liens acceptés. */
export async function getTutellesQuiMePortent(): Promise<{ data: TutellePortee[]; error?: string }> {
  try {
    const res = await fetch(`${BACKEND_URL}/api/tutelles/me-portent/`, {
      cache: "no-store",
      headers: { ...(await getAuthHeader()) },
    });
    if (!res.ok) return { data: [], error: "Les demandes de rattachement n'ont pas pu être chargées." };
    return { data: (await res.json()) as TutellePortee[] };
  } catch (err) {
    console.error(err);
    return { data: [], error: "Erreur de connexion au serveur." };
  }
}

async function gesteTutelle(
  id: number,
  geste: string,
  repli: string,
  body: Record<string, unknown> = {},
): Promise<{ success?: true; error?: string }> {
  if (!Number.isInteger(id) || id <= 0) return { error: repli };
  try {
    const res = await fetch(`${BACKEND_URL}/api/tutelles/${id}/${geste}/`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(await getAuthHeader()) },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      return { error: messageForErrors(data, repli) };
    }
    revalidatePath("/dashboard/tutelles");
    return { success: true };
  } catch (err) {
    console.error(err);
    return { error: "Erreur de connexion au serveur." };
  }
}

export async function rattacherTutelle(id: number, phone: string) {
  if (!phone.trim()) return { error: "Saisissez le numéro de téléphone du proche." };
  return gesteTutelle(id, "rattacher", "La demande n'a pas pu être envoyée.", { phone });
}

export async function annulerRattachement(id: number) {
  return gesteTutelle(id, "annuler-rattachement", "La demande n'a pas pu être annulée.");
}

export async function delierTutelle(id: number) {
  return gesteTutelle(id, "delier", "Le lien n'a pas pu être retiré.");
}

export async function accepterRattachement(id: number) {
  return gesteTutelle(id, "accepter", "La demande n'a pas pu être acceptée.");
}

export async function refuserRattachement(id: number) {
  return gesteTutelle(id, "refuser", "La demande n'a pas pu être refusée.");
}

export async function detacherTutelle(id: number) {
  return gesteTutelle(id, "detacher", "Votre compte n'a pas pu être détaché.");
}
