import { getReports } from "@/app/actions/moderation";
import { ErrorAlert } from "@/components/ui/error-alert";
import { PageHead } from "@/components/vireo/PageHead";
import { ReportsClient } from "./ReportsClient";

/*
 * Signalements de messages — la modération exigée par l'App Store (1.2) et
 * Google Play : l'administration traite sous 24 h. La garde d'accès est celle
 * de `admin/layout.tsx` ; le serveur, lui, n'ouvre ce point d'entrée qu'au
 * personnel (`is_staff`).
 */
export default async function AdminReportsPage() {
  const [open, handled] = await Promise.all([getReports("open"), getReports("handled")]);
  const error = open.error || handled.error;

  return (
    <div className="flex flex-col gap-6">
      <PageHead
        role="admin"
        title="Signalements"
        subtitle="Les messages que des membres ont signalés. À examiner sous 24 h, du plus ancien au plus récent."
      />

      {error ? (
        <ErrorAlert message={`${error} — Impossible de charger les signalements.`} />
      ) : (
        <ReportsClient
          open={open.data?.results ?? []}
          openCount={open.data?.open_count ?? 0}
          handled={handled.data?.results ?? []}
        />
      )}
    </div>
  );
}
