ALTER TABLE "Flow"
    ADD COLUMN "originalMoney" DOUBLE PRECISION,
    ADD COLUMN "currency" TEXT,
    ADD COLUMN "fxRate" DOUBLE PRECISION,
    ADD COLUMN "fxDate" TEXT,
    ADD COLUMN "sourceImportKey" TEXT;

CREATE UNIQUE INDEX "Flow_bookId_sourceImportKey_key" ON "Flow"("bookId", "sourceImportKey");
