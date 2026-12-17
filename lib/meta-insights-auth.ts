import type { ConnectedAccount } from "@prisma/client";
import { decrypt, encrypt } from "@/lib/crypto";
import { prisma } from "@/lib/prisma";
import { getLongLivedToken } from "@/lib/oauth/meta";
import { ensureFreshToken } from "@/lib/token-refresh";

/** Use only the credential explicitly saved for this client's selected account. */
export async function getMetaInsightsToken(account: ConnectedAccount): Promise<string> {
  if (!account.isActive) throw new Error("Contul Meta a fost deconectat.");
  if (account.platform !== "INSTAGRAM" || !account.insightsAccessToken) {
    // Older connections may already have a compatible token. Provider failures
    // remain visible until the owner reconnects with Insights permissions.
    return ensureFreshToken(account);
  }
  const token = decrypt(account.insightsAccessToken);
  if (!account.insightsTokenExpiresAt || account.insightsTokenExpiresAt.getTime() > Date.now() + 48 * 60 * 60 * 1000) return token;
  const extended = await getLongLivedToken(token);
  if (!extended.access_token) throw new Error("Reconectează Instagram pentru a actualiza accesul la statistici.");
  const expiresAt = typeof extended.expires_in === "number" && Number.isFinite(extended.expires_in) && extended.expires_in > 0
    ? new Date(Date.now() + extended.expires_in * 1000) : null;
  const saved = await prisma.connectedAccount.updateMany({
    where: { id: account.id, workspaceId: account.workspaceId, isActive: true, insightsAccessToken: account.insightsAccessToken },
    data: { insightsAccessToken: encrypt(extended.access_token), insightsTokenExpiresAt: expiresAt },
  });
  if (saved.count !== 1) throw new Error("Conexiunea Instagram s-a modificat. Reîncarcă pagina clientului.");
  return extended.access_token;
}
