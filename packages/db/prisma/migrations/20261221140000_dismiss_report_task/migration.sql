-- AlterEnum
ALTER TYPE "ReportTarget" ADD VALUE 'TASK';

-- CreateTable
CREATE TABLE "DismissedTask" (
    "userId" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DismissedTask_pkey" PRIMARY KEY ("userId","taskId")
);

-- CreateIndex
CREATE INDEX "DismissedTask_taskId_idx" ON "DismissedTask"("taskId");

-- AddForeignKey
ALTER TABLE "DismissedTask" ADD CONSTRAINT "DismissedTask_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

