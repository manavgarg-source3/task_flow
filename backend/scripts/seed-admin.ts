import dotenv from 'dotenv';
import { prisma, disconnectPrisma } from '../src/database/prisma';
import { provisionInitialAdmin } from '../src/modules/auth/seedAdmin';

dotenv.config();

async function main(): Promise<void> {
  const result = await provisionInitialAdmin(prisma, {
    email: process.env.SEED_ADMIN_EMAIL,
    password: process.env.SEED_ADMIN_PASSWORD,
    fullName: process.env.SEED_ADMIN_NAME,
  });

  if (result.action === 'CREATED') {
    console.log(`Initial Admin provisioned successfully (id=${result.adminId}, email=${result.email}).`);
  } else {
    console.log(`Admin already exists (id=${result.adminId}, email=${result.email}). No changes made.`);
  }
}

main()
  .catch(err => {
    console.error('Admin provisioning failed:', err instanceof Error ? err.message : 'Unknown error');
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });
