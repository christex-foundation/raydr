-- AlterTable
ALTER TABLE "TaskAssignment" ADD COLUMN     "extendedUntil" TIMESTAMP(3),
ADD COLUMN     "extensionNote" TEXT,
ADD COLUMN     "extensionWeeks" INTEGER;
