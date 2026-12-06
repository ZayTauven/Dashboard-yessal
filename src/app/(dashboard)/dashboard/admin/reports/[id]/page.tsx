import { notFound } from "next/navigation";
import { getReport } from "@/app/actions/moderation";
import { ErrorAlert } from "@/components/ui/error-alert";
import { PageHead } from "@/components/vireo/PageHead";
import { isMissing } from "@/lib/api-result";
import { ReportDetailClient } from "./ReportDetailClient";

/*
 * Détail d'un signalement. Route réelle : le courriel envoyé aux
 * administrateurs pointe vers `/dashboard/admin/reports/<id>`.
 */
export default async function AdminReportDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const pk = Number.parseInt(id, 10);
  if (Number.isNaN(pk)) notFound();

  const res = await getReport(pk);
  if (isMissing(res)) notFound();

  return (
    <div className="flex flex-col gap-6">
      <PageHead role="admin" title={`Signalement n° ${pk}`} />
      {res.error || !res.data ? (
        <ErrorAlert message={`${res.error ?? "Réponse illisible."} — Impossible de charger ce signalement.`} />
      ) : (
        <ReportDetailClient initial={res.data} />
      )}
    </div>
  );
}
