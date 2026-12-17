import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/app/components/ui/page-header";
import { PaidMediaReport } from "@/app/components/analytics/paid-media-report";
import { getActiveWorkspace } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Campanii plătite și AdSense | Signal", robots: { index: false, follow: false } };

export default async function PaidPage() {
  const workspace = await getActiveWorkspace();
  if (!workspace) redirect("/login");
  return <div className="space-y-5">
    <Link href="/dashboard/campaigns" className="inline-flex min-h-10 items-center text-sm font-bold text-signal">← Campanii</Link>
    <PageHeader title="Campanii plătite și AdSense" description={workspace.name + " · Cheltuieli și venituri în moneda fiecărui cont"}
      actions={<Link className="inline-flex min-h-11 items-center rounded-xl bg-signal px-4 font-bold text-white" href="/dashboard/accounts#publicitate">Gestionează sursele</Link>} />
    <PaidMediaReport key={workspace.id} workspaceId={workspace.id} />
  </div>;
}
