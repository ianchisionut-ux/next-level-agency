import { prisma } from "@/lib/prisma";
import { getActiveWorkspace, getCurrentUser, isSuperAdmin } from "@/lib/session";
import { redirect } from "next/navigation";
import { AccountsList } from "@/app/components/accounts/accounts-list";
import { PageHeader } from "@/app/components/ui/page-header";
import { PlatformKey } from "@/lib/platform-meta";
import { decrypt } from "@/lib/crypto";
import { getFacebookPageOverview, getInstagramAccountOverview } from "@/lib/publishers/meta";
import { GoogleMarketingIntegration } from "@/app/components/accounts/google-marketing-integration";
import { PaidMediaConnections } from "@/app/components/accounts/paid-media-connections";
import { paidAuthorizationError } from "@/lib/paid-media/catalog";

export const dynamic = "force-dynamic";

export default async function AccountsPage({
  searchParams,
}: {
  searchParams: Promise<{ connected?: string; error?: string; analyticsSynced?: string; analyticsWarning?: string; metaSelection?: string; paidSelect?: string; paidError?: string }>;
}) {
  const [{ connected, error, analyticsSynced, analyticsWarning, metaSelection, paidSelect, paidError }, workspace, user] = await Promise.all([
    searchParams, getActiveWorkspace(), getCurrentUser(),
  ]);
  if (!workspace || !user) redirect("/login");

  const [accounts, membership, superAdmin] = await Promise.all([
    prisma.connectedAccount.findMany({
      where: { workspaceId: workspace.id, isActive: true },
      orderBy: { connectedAt: "desc" },
    }),
    prisma.workspaceMember.findUnique({
      where: { userId_workspaceId: { userId: user.userId, workspaceId: workspace.id } },
      select: { role: true },
    }),
    isSuperAdmin(user.userId),
  ]);
  const canManageMeta = membership?.role === "OWNER";
  const metaAccounts = accounts.filter((account) => account.platform === "FACEBOOK" || account.platform === "INSTAGRAM");
  const duplicateRows = metaAccounts.length > 0 ? await prisma.connectedAccount.findMany({
    where: {
      workspaceId: { not: workspace.id },
      isActive: true,
      OR: metaAccounts.map(({ platform, externalId }) => ({ platform, externalId })),
    },
    select: { platform: true, externalId: true },
    distinct: ["platform", "externalId"],
  }) : [];
  const duplicateKeys = new Set(duplicateRows.map(({ platform, externalId }) => `${platform}:${externalId}`));

  // Statistici generale de pagina (nume, urmaritori, poza) - live, direct din
  // Graph API, nu se stocheaza in baza de date. Fiecare cerere e izolata -
  // daca una pica (ex. token expirat), restul conturilor tot afiseaza normal.
  const overviewByAccountId = new Map<
    string,
    { followers: number | null; pictureUrl: string | null; extra?: string }
  >();

  await Promise.all(
    accounts.map(async (a) => {
      try {
        if (a.platform === "FACEBOOK") {
          const overview = await getFacebookPageOverview(a.externalId, decrypt(a.accessToken));
          if (overview) {
            overviewByAccountId.set(a.id, {
              followers: overview.followersCount ?? overview.fanCount,
              pictureUrl: overview.pictureUrl,
            });
          }
        } else if (a.platform === "INSTAGRAM") {
          const overview = await getInstagramAccountOverview(a.externalId, decrypt(a.accessToken));
          if (overview) {
            overviewByAccountId.set(a.id, {
              followers: overview.followersCount,
              pictureUrl: overview.pictureUrl,
              extra: overview.mediaCount != null ? `${overview.mediaCount} postări` : undefined,
            });
          }
        }
      } catch {
        // token expirat / permisiune lipsa / etc - lasam pur si simplu fara
        // statistici pentru acest cont, restul paginii functioneaza normal.
      }
    })
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Conturi conectate"
        description={`Spațiu activ · ${workspace.name}`}
      />

      {connected && (
        <div className="rounded-xl border border-state-success/30 bg-state-success/10 px-4 py-3 text-sm text-state-success">
          {connected} cont(uri) conectat(e) cu succes.
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-state-error/30 bg-state-error/10 px-4 py-3 text-sm text-state-error">
          {error}
        </div>
      )}
      {analyticsSynced && (
        <div className="rounded-xl border border-state-success/30 bg-state-success/10 px-4 py-3 text-sm text-state-success">
          Analytics sincronizat imediat: {analyticsSynced} snapshot(uri) actualizat(e).
        </div>
      )}
      {analyticsWarning && (
        <div className="rounded-xl border border-state-warning/30 bg-state-warning/10 px-4 py-3 text-sm text-state-warning">
          Unele date Meta nu au putut fi citite: {analyticsWarning}
        </div>
      )}

      <AccountsList
        key={workspace.id}
        workspaceId={workspace.id}
        workspaceName={workspace.name}
        canManageMeta={canManageMeta}
        canOpenPortfolio={canManageMeta && superAdmin}
        openMetaSelection={canManageMeta && metaSelection === "1"}
        accounts={accounts.map((a) => ({
          id: a.id,
          platform: a.platform as PlatformKey,
          accountName: a.accountName,
          connectedAt: a.connectedAt.toISOString(),
          tokenExpiresAt: a.tokenExpiresAt?.toISOString() ?? null,
          connectedElsewhere: duplicateKeys.has(`${a.platform}:${a.externalId}`),
          overview: overviewByAccountId.get(a.id) ?? null,
        }))}
      />
      <PaidMediaConnections key={`paid-${workspace.id}-${paidError ?? ""}-${paidSelect ?? ""}`} workspaceId={workspace.id} name={workspace.name}
        canManage={canManageMeta} returning={paidSelect} authorizationError={paidAuthorizationError(paidError)} />
      <GoogleMarketingIntegration key={`google-${workspace.id}`} workspaceId={workspace.id} workspaceName={workspace.name} canManage={canManageMeta} />
    </div>
  );
}
