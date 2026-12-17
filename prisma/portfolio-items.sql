CREATE TABLE IF NOT EXISTS "PortfolioItem" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "kind" VARCHAR(7) NOT NULL,
  "title" VARCHAR(120) NOT NULL,
  "url" VARCHAR(2048),
  "imageUrl" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PortfolioItem_kind_check" CHECK (
    "kind" = 'client' OR ("kind" = 'project' AND "url" IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS "PortfolioItem_kind_title_ci_key" ON "PortfolioItem" ("kind", lower("title"));
CREATE UNIQUE INDEX IF NOT EXISTS "PortfolioItem_kind_url_key" ON "PortfolioItem" ("kind", "url");

ALTER TABLE "PortfolioItem"
  ADD COLUMN IF NOT EXISTS "revision" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "removedAt" TIMESTAMP(3);
