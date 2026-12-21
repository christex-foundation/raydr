-- CreateEnum
CREATE TYPE "SupportKind" AS ENUM ('FUNDING', 'MAINTAINERS', 'DESIGN', 'TRANSLATION', 'OTHER');

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "supportNeeds" "SupportKind"[] DEFAULT ARRAY[]::"SupportKind"[],
ADD COLUMN     "supportNote" TEXT;

