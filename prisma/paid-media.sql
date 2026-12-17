CREATE TABLE IF NOT EXISTS "WorkspacePaidMedia" (
  "workspaceId" TEXT NOT NULL REFERENCES "Workspace"("id") ON DELETE CASCADE,
  "provider" TEXT NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 0,
  "nonceHash" TEXT,
  "nonceExpiry" TIMESTAMP(3),
  "nonceUserId" TEXT,
  "connectedBy" TEXT,
  "accessToken" TEXT,
  "refreshToken" TEXT,
  "expiresAt" TIMESTAMP(3),
  "accountId" TEXT,
  "accountName" TEXT,
  "currency" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("workspaceId", "provider")
);
