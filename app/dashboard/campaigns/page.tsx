import { prisma } from "@/lib/prisma";
import { getActiveWorkspace } from "@/lib/session";
import { redirect } from "next/navigation";
import { CampaignsList } from "@/app/components/campaigns/campaigns-list";
import { PageHeader } from "@/app/components/ui/page-header";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function CampaignsPage() {
  const workspace = await getActiveWorkspace();
  if (!workspace) redirect("/login");

  const campaigns = await prisma.campaign.findMany({
    where: { workspaceId: workspace.id },
    include: { posts: { where: { workspaceId: workspace.id }, include: { variants: { include: { insights: true } } } } },
    orderBy: { createdAt: "desc" },
  });

  const withStats = campaigns.map((c) => {
    let engagement = 0;
    for (const post of c.posts) {
      for (const variant of post.variants) {
        for (const insight of variant.insights) {
          engagement += insight.likes + insight.comments + insight.shares + insight.saves;
        }
      }
    }
    return {
      id: c.id,
      name: c.name,
      description: c.description,
      goal: c.goal,
      startDate: c.startDate ? c.startDate.toISOString() : null,
      endDate: c.endDate ? c.endDate.toISOString() : null,
      postsCount: c.posts.length,
      publishedCount: c.posts.filter((p) => p.status === "PUBLISHED").length,
      engagement,
      progressPct: c.goal ? Math.min(100, Math.round((engagement / c.goal) * 100)) : null,
    };
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Campanii"
        actions={<Link href="/dashboard/campaigns/paid" className="inline-flex min-h-11 items-center rounded-xl border border-ink-600 bg-white px-4 font-bold text-signal hover:border-signal">Campanii plătite și AdSense →</Link>}
        description="Grupează mai multe postări sub un obiectiv comun și urmărește progresul agregat."
      />

      <CampaignsList workspaceId={workspace.id} campaigns={withStats} />
    </div>
  );
}
