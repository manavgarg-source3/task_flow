import { PrismaClient } from '@prisma/client';
import { hashPassword, validatePasswordPolicy } from '../../utils/password';

export interface SeedAdminInput {
  email?: string;
  password?: string;
  fullName?: string;
}

export interface SeedAdminResult {
  action: 'CREATED' | 'SKIPPED_EXISTING';
  adminId: string;
  email: string;
}

export async function provisionInitialAdmin(
  prismaClient: PrismaClient,
  input: SeedAdminInput,
): Promise<SeedAdminResult> {
  const email = input.email?.trim().toLowerCase();
  const password = input.password;
  const fullName = input.fullName?.trim() || 'System Administrator';

  if (!email || !email.includes('@')) {
    throw new Error('SEED_ADMIN_EMAIL must be a valid email address.');
  }
  if (!password) {
    throw new Error('SEED_ADMIN_PASSWORD is required.');
  }

  const policy = validatePasswordPolicy(password);
  if (!policy.valid) {
    throw new Error(`SEED_ADMIN_PASSWORD policy error: ${policy.issues.join(' ')}`);
  }

  // Idempotent check: prevent duplicate Admin accounts and never silently reset existing passwords
  const existingByEmail = await prismaClient.user.findUnique({
    where: { email },
    select: { id: true, email: true, role: true },
  });

  if (existingByEmail) {
    if (existingByEmail.role !== 'ADMIN') {
      throw new Error(
        `User with email ${email} already exists with role ${existingByEmail.role}.`,
      );
    }
    return {
      action: 'SKIPPED_EXISTING',
      adminId: existingByEmail.id,
      email: existingByEmail.email,
    };
  }

  const existingAnyAdmin = await prismaClient.user.findFirst({
    where: { role: 'ADMIN' },
    select: { id: true, email: true },
  });

  if (existingAnyAdmin) {
    return {
      action: 'SKIPPED_EXISTING',
      adminId: existingAnyAdmin.id,
      email: existingAnyAdmin.email,
    };
  }

  const passwordHash = await hashPassword(password);

  const created = await prismaClient.user.create({
    data: {
      email,
      passwordHash,
      fullName,
      jobTitle: 'Organization Administrator',
      role: 'ADMIN',
      isActive: true,
      mustChangePassword: false,
      notificationPref: {
        create: {
          pushEnabled: true,
          emailEnabled: true,
          deadlineReminders: true,
        },
      },
    },
    select: { id: true, email: true },
  });

  return {
    action: 'CREATED',
    adminId: created.id,
    email: created.email,
  };
}
