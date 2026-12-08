-- CreateTable
CREATE TABLE "EmployeeInvitationToken" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" VARCHAR(128) NOT NULL,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "usedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmployeeInvitationToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeInvitationToken_tokenHash_key" ON "EmployeeInvitationToken"("tokenHash");

-- CreateIndex
CREATE INDEX "EmployeeInvitationToken_userId_expiresAt_idx" ON "EmployeeInvitationToken"("userId", "expiresAt");

-- AddForeignKey
ALTER TABLE "EmployeeInvitationToken" ADD CONSTRAINT "EmployeeInvitationToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
