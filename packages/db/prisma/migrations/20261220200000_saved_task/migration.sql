-- CreateTable
CREATE TABLE "SavedTask" (
    "userId" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SavedTask_pkey" PRIMARY KEY ("userId","taskId")
);

-- CreateIndex
CREATE INDEX "SavedTask_taskId_idx" ON "SavedTask"("taskId");

-- AddForeignKey
ALTER TABLE "SavedTask" ADD CONSTRAINT "SavedTask_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;
