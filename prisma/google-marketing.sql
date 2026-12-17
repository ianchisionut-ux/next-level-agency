CREATE TABLE IF NOT EXISTS "WorkspaceGoogleMarketingConnection" (
  "workspaceId" TEXT NOT NULL PRIMARY KEY REFERENCES "Workspace"("id") ON DELETE CASCADE,
  "accessToken" TEXT,
  "refreshToken" TEXT,
  "tokenExpiresAt" TIMESTAMP(3),
  "scopes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "ga4PropertyId" TEXT,
  "ga4PropertyName" TEXT,
  "searchConsoleSiteUrl" TEXT,
  "connectedByUserId" TEXT,
  "connectedAt" TIMESTAMP(3),
  "revision" INTEGER NOT NULL DEFAULT 0,
  "oauthNonceHash" TEXT,
  "oauthUserId" TEXT,
  "oauthExpiresAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
