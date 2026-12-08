-- CreateEnum
CREATE TYPE "BuzzerPace" AS ENUM ('SLOW', 'NORMAL', 'FAST');

-- AlterTable
ALTER TABLE "BuzzerCall" ADD COLUMN     "pace" "BuzzerPace" NOT NULL DEFAULT 'NORMAL';
