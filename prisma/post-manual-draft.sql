-- Apply before deploying the client that reads Post.manualDraft.
ALTER TABLE "Post" ADD COLUMN IF NOT EXISTS "manualDraft" JSONB;
