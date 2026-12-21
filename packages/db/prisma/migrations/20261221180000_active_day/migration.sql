-- CreateTable
CREATE TABLE "ActiveDay" (
    "userId" UUID NOT NULL,
    "day" DATE NOT NULL,

    CONSTRAINT "ActiveDay_pkey" PRIMARY KEY ("userId","day")
);

-- CreateIndex
CREATE INDEX "ActiveDay_day_idx" ON "ActiveDay"("day");

