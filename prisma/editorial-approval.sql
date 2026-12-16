ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "editorialApproverId" TEXT;
ALTER TABLE "Post" ADD COLUMN IF NOT EXISTS "editorialApproval" JSONB;
