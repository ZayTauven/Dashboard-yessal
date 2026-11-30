/**
 * Où ouvrir une notification.
 *
 * Django range dans `Notification.url` un chemin du tableau de bord
 * (`/dashboard/tutelles`, `/dashboard/donations/42`…). Le mobile le suivait
 * depuis longtemps ; le web l'ignorait, et une demande de rattachement ne
 * menait nulle part.
 *
 * Seul un chemin INTERNE est suivi : il commence par une barre oblique, et une
 * seule — `//hote` serait un lien vers un autre site. Tout le reste (vide,
 * adresse absolue, chemin d'API) ne mène nulle part.
 */
export function cibleNotification(url: string | null | undefined): string | null {
  if (!url) return null;
  const chemin = url.trim();
  if (!chemin.startsWith("/") || chemin.startsWith("//") || chemin.startsWith("/\\")) return null;
  if (chemin.startsWith("/api/")) return null;
  return chemin;
}
