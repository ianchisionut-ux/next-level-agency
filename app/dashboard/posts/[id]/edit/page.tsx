import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Composer } from "@/app/components/composer/composer";
import { PageHeader } from "@/app/components/ui/page-header";
import { getActiveWorkspaceMember, getCurrentUser } from "@/lib/session";
import { canApprovePost } from "@/lib/editorial-approval";
import { canRepresentInComposer } from "@/lib/editorial-format";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function PostEditorPage({ params, searchParams }: {
  params: Promise<{id: string}>;
  searchParams: Promise<{copy?: string}>;
}) {
  const [{ id }, { copy }, user] = await Promise.all([params, searchParams, getCurrentUser()]);
  if (!user) redirect("/login");
  const member = await getActiveWorkspaceMember(user.userId);
  if (!member || member.role === "VIEWER") notFound();
  const { workspaceId } = member;
  const post = await prisma.post.findUnique({
    where: { id, workspaceId },
    select: {
      id: true, title: true, campaignId: true, status: true, updatedAt: true, scheduledAt: true,
      manualDraft: true, useSameContent: true,
      variants: {
        select: {
          platform: true, accountId: true, content: true, contentTags: true, publishFormat: true,
          mediaUrls: true, scheduledAt: true, status: true, externalPostId: true, publishedAt: true,
          platformSettings: true,
        },
      },
    },
  });
  if (!post) notFound();
  const back = "/dashboard/posts/" + id;
  const duplicate = copy === "1";
  if (post.status === "PUBLISHING" || post.manualDraft || !post.variants.length ||
      post.variants.some(v => v.status === "PUBLISHING") || !canRepresentInComposer(post.variants)) redirect(back);
  if (!duplicate) {
    if (post.status !== "DRAFT" && post.status !== "SCHEDULED") redirect(back);
    if (post.status === "SCHEDULED" && !await canApprovePost(user.userId, member.role, workspaceId)) redirect(back);
    if (post.variants.some(v => v.status !== "PENDING" || v.externalPostId || v.publishedAt)) redirect(back);
  }
  const [accounts, campaigns] = await Promise.all([
    prisma.connectedAccount.findMany({ where: { workspaceId, isActive: true },
      select: { id: true, accountName: true, platform: true }, orderBy: { accountName: "asc" } }),
    prisma.campaign.findMany({ where: { workspaceId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const scheduled = !duplicate && post.status === "SCHEDULED";
  const message = duplicate
    ? "Textul și fișierele sunt preluate din original. Salvezi o ciornă separată, fără publicare."
    : scheduled
      ? "Programarea actuală rămâne activă până salvezi. După salvare, postarea revine la ciornă și va avea nevoie de o nouă aprobare."
      : "Modifică postarea și verifică previzualizarea înainte de aprobare.";
  return <div className="space-y-5">
    <Link href={back} className="inline-flex min-h-11 items-center text-sm font-medium text-signal">← Înapoi la postare</Link>
    <PageHeader title={duplicate ? "Editează o copie" : "Editează postarea"} description={message} />
    <Composer key={id + (duplicate ? "-copy" : "-edit")} workspaceId={workspaceId}
      accounts={accounts} campaignId={post.campaignId} editor={{
        id, mode: duplicate ? "copy" : "edit", expectedUpdatedAt: post.updatedAt.toISOString(),
        title: post.title ?? "", useSameContent: post.useSameContent, scheduled,
        proposedAt: duplicate ? null : post.scheduledAt?.toISOString() ?? null, campaigns,
        overrides: !duplicate && post.variants.some(v => !!v.scheduledAt),
        variants: post.variants.map(({ platform, accountId, content, mediaUrls, contentTags, publishFormat, platformSettings }) => ({
          platform, accountId, content, mediaUrls, contentTags, publishFormat,
          settings: platform === "TIKTOK" ? platformSettings : null,
        })),
      }} />
  </div>;
}
