import { prisma } from "@/lib/prisma";
import { getActiveWorkspaceMember, getCurrentUser } from "@/lib/session";
import { decrypt, encrypt } from "@/lib/crypto";
import { googleBusinessNonceHash, listBusinessAccounts, listBusinessLocations, GOOGLE_BUSINESS_STATE_TTL, type GoogleBusinessOAuthState } from "@/lib/oauth/google";

declare global { var __googleBusinessOAuthSchemaReady: Promise<void> | undefined; }

// Runtime installation also supports existing deployments upgraded without a migration runner.
export async function ensureGoogleBusinessOAuthSchema() {
  if (!global.__googleBusinessOAuthSchemaReady) {
    global.__googleBusinessOAuthSchemaReady = prisma.$executeRaw`
      CREATE TABLE IF NOT EXISTS "GoogleBusinessOAuthAttempt" (
        "nonceHash" TEXT NOT NULL PRIMARY KEY,
        "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
        "workspaceId" TEXT NOT NULL REFERENCES "Workspace"("id") ON DELETE CASCADE,
        "expiresAt" TIMESTAMP(3) NOT NULL,
        "phase" TEXT NOT NULL DEFAULT 'AUTHORIZING',
        "accessToken" TEXT,
        "refreshToken" TEXT,
        "tokenExpiresAt" TIMESTAMP(3)
      )
    `.then(() => {}).catch(error => { global.__googleBusinessOAuthSchemaReady = undefined; throw error; });
  }
  await global.__googleBusinessOAuthSchemaReady;
}

export async function getGoogleBusinessOwnerContext(expectedWorkspaceId?: string) {
  const user = await getCurrentUser();
  if (!user) throw new Error("Autentifică-te din nou pentru a conecta Google Business.");
  const member = await getActiveWorkspaceMember(user.userId, expectedWorkspaceId);
  if (!member || member.role !== "OWNER") throw new Error("Doar proprietarul spațiului activ poate modifica Google Business.");
  return { userId: user.userId, workspaceId: member.workspaceId, workspaceName: member.workspace.name };
}

export async function createGoogleBusinessAttempt(state: GoogleBusinessOAuthState) {
  await ensureGoogleBusinessOAuthSchema();
  // Expired pending authorizations are temporary credentials, not client history.
  await prisma.$executeRaw`DELETE FROM "GoogleBusinessOAuthAttempt" WHERE "expiresAt" <= CURRENT_TIMESTAMP`;
  await prisma.$executeRaw`
    INSERT INTO "GoogleBusinessOAuthAttempt" ("nonceHash", "userId", "workspaceId", "expiresAt")
    VALUES (${googleBusinessNonceHash(state.nonce)}, ${state.userId}, ${state.workspaceId}, ${new Date(state.expiresAt)})
  `;
}

export async function consumeGoogleBusinessAttempt(state: GoogleBusinessOAuthState) {
  await ensureGoogleBusinessOAuthSchema();
  const count = await prisma.$executeRaw`
    UPDATE "GoogleBusinessOAuthAttempt" SET "phase" = 'EXCHANGING'
    WHERE "nonceHash" = ${googleBusinessNonceHash(state.nonce)} AND "userId" = ${state.userId}
      AND "workspaceId" = ${state.workspaceId} AND "expiresAt" > CURRENT_TIMESTAMP AND "phase" = 'AUTHORIZING'
  `;
  if (count !== 1) throw new Error("Conectarea Google a expirat sau a fost deja folosită. Reia conectarea.");
}

export async function deleteGoogleBusinessAttempt(state: GoogleBusinessOAuthState) {
  await prisma.$executeRaw`
    DELETE FROM "GoogleBusinessOAuthAttempt" WHERE "nonceHash" = ${googleBusinessNonceHash(state.nonce)}
      AND "userId" = ${state.userId} AND "workspaceId" = ${state.workspaceId}
  `;
}

export async function stageGoogleBusinessSelection(state: GoogleBusinessOAuthState, tokens: { access_token: string; refresh_token: string; expires_in: number }) {
  const selection = { ...state, expiresAt: Date.now() + GOOGLE_BUSINESS_STATE_TTL * 1000 };
  const count = await prisma.$executeRaw`
    UPDATE "GoogleBusinessOAuthAttempt" SET "phase" = 'SELECTING', "accessToken" = ${encrypt(tokens.access_token)},
      "refreshToken" = ${encrypt(tokens.refresh_token)}, "tokenExpiresAt" = ${new Date(Date.now() + tokens.expires_in * 1000)}, "expiresAt" = ${new Date(selection.expiresAt)}
    WHERE "nonceHash" = ${googleBusinessNonceHash(state.nonce)} AND "userId" = ${state.userId}
      AND "workspaceId" = ${state.workspaceId} AND "expiresAt" > CURRENT_TIMESTAMP AND "phase" = 'EXCHANGING'
  `;
  if (count !== 1) throw new Error("Conectarea Google a expirat. Reia conectarea.");
  return selection;
}

type PendingBusinessSelection = { accessToken: string; refreshToken: string; tokenExpiresAt: Date };
async function pendingGoogleBusinessSelection(state: GoogleBusinessOAuthState) {
  const owner = await getGoogleBusinessOwnerContext(state.workspaceId);
  if (owner.userId !== state.userId) throw new Error("Conectarea Google aparține altei sesiuni.");
  await ensureGoogleBusinessOAuthSchema();
  const rows = await prisma.$queryRaw<PendingBusinessSelection[]>`
    SELECT "accessToken", "refreshToken", "tokenExpiresAt" FROM "GoogleBusinessOAuthAttempt"
    WHERE "nonceHash" = ${googleBusinessNonceHash(state.nonce)} AND "userId" = ${state.userId}
      AND "workspaceId" = ${state.workspaceId} AND "expiresAt" > CURRENT_TIMESTAMP AND "phase" = 'SELECTING'
  `;
  const pending = rows[0];
  if (!pending?.accessToken || !pending.refreshToken || !pending.tokenExpiresAt || pending.tokenExpiresAt.getTime() <= Date.now()) {
    throw new Error("Selecția Google Business a expirat. Reia conectarea.");
  }
  return { owner, pending };
}

async function availableGoogleBusinessLocations(accessToken: string) {
  const locations = new Map<string, { name: string; title: string }>();
  for (const account of await listBusinessAccounts(accessToken)) {
    for (const location of await listBusinessLocations(account.name, accessToken)) locations.set(location.name, location);
  }
  return [...locations.values()];
}

export async function googleBusinessSelectionOptions(state: GoogleBusinessOAuthState) {
  const { owner, pending } = await pendingGoogleBusinessSelection(state);
  const locations = await availableGoogleBusinessLocations(decrypt(pending.accessToken));
  return { workspaceId: owner.workspaceId, workspaceName: owner.workspaceName, locations };
}

export async function connectSelectedGoogleBusinessLocations(state: GoogleBusinessOAuthState, selected: string[]) {
  if (!selected.length || selected.length > 100 || selected.some(value => !/^accounts\/[^/]+\/locations\/[^/]+$/.test(value))) {
    throw new Error("Alege cel puțin o locație Google Business pentru clientul activ.");
  }
  const { owner, pending } = await pendingGoogleBusinessSelection(state);
  const available = await availableGoogleBusinessLocations(decrypt(pending.accessToken));
  const wanted = new Set(selected);
  const locations = available.filter(location => wanted.has(location.name));
  if (locations.length !== wanted.size) throw new Error("O locație selectată nu mai este accesibilă în contul Google.");
  await prisma.$transaction(async transaction => {
    const membership = await transaction.workspaceMember.findUnique({
      where: { userId_workspaceId: { userId: owner.userId, workspaceId: owner.workspaceId } }, select: { role: true },
    });
    if (membership?.role !== "OWNER") throw new Error("Nu mai poți modifica conturile acestui client.");
    const consumed = await transaction.$executeRaw`
      DELETE FROM "GoogleBusinessOAuthAttempt" WHERE "nonceHash" = ${googleBusinessNonceHash(state.nonce)}
        AND "userId" = ${state.userId} AND "workspaceId" = ${state.workspaceId}
        AND "expiresAt" > CURRENT_TIMESTAMP AND "phase" = 'SELECTING'
    `;
    if (consumed !== 1) throw new Error("Selecția Google a fost deja folosită sau a expirat. Reia conectarea.");
    for (const location of locations) {
      // Reuse a legacy location-only row so its published posts and analytics remain attached.
      const shortName = location.name.slice(location.name.indexOf("/locations/") + 1);
      const existing = await transaction.connectedAccount.findFirst({
        where: { workspaceId: owner.workspaceId, platform: "GOOGLE_BUSINESS", externalId: location.name }, select: { id: true },
      }) ?? await transaction.connectedAccount.findFirst({
        where: { workspaceId: owner.workspaceId, platform: "GOOGLE_BUSINESS", externalId: shortName }, select: { id: true },
      });
      const credentials = { externalId: location.name, accountName: location.title, accessToken: pending.accessToken, refreshToken: pending.refreshToken, tokenExpiresAt: pending.tokenExpiresAt, isActive: true };
      if (existing) {
        await transaction.connectedAccount.update({ where: { id: existing.id }, data: credentials });
      } else {
        await transaction.connectedAccount.create({ data: { workspaceId: owner.workspaceId, platform: "GOOGLE_BUSINESS", ...credentials } });
      }
    }
  });
  return locations.length;
}
