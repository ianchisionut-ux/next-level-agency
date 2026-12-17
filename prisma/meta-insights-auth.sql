ALTER TABLE "ConnectedAccount" ADD COLUMN IF NOT EXISTS "insightsAccessToken" TEXT;
ALTER TABLE "ConnectedAccount" ADD COLUMN IF NOT EXISTS "insightsTokenExpiresAt" TIMESTAMP(3);
