import { redirect } from "next/navigation";

/**
 * `/dashboard/chat/12/signalements` — l'adresse que porte la notification
 * envoyée aux modérateurs d'un salon quand un message y est signalé.
 *
 * Comme `/dashboard/chat/12`, elle renvoie vers l'unique écran de messagerie :
 * le salon ouvert (`?chat=`) et le panneau d'infos déplié sur ses signalements
 * (`?panel=signalements`, lu par `ChatInterface`).
 */
export default async function ChatReportsDeepLink({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const chatId = Number(id);
  redirect(
    Number.isFinite(chatId) && chatId > 0 ? `/dashboard/chat?chat=${chatId}&panel=signalements` : "/dashboard/chat",
  );
}
