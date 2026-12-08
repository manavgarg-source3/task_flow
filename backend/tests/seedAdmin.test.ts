import { disconnectPrisma, prisma } from '../src/database/prisma';
import { provisionInitialAdmin } from '../src/modules/auth/seedAdmin';
import { verifyPassword } from '../src/utils/password';
import { getTestEnv, resetTestDatabase } from './helpers/testDb';

describe('Initial Admin CLI Provisioning', () => {
  beforeAll(() => {
    getTestEnv();
  });

  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterAll(async () => {
    await disconnectPrisma();
  });

  it('creates initial Admin with Argon2id hash and is idempotent on re-run', async () => {
    const first = await provisionInitialAdmin(prisma, {
      email: 'admin@company.test',
      password: 'InitialAdminPass1',
      fullName: 'Elena Rostova',
    });

    expect(first.action).toBe('CREATED');
    expect(first.email).toBe('admin@company.test');

    const dbUser = await prisma.user.findUnique({
      where: { id: first.adminId },
    });
    expect(dbUser).not.toBeNull();
    expect(dbUser?.role).toBe('ADMIN');
    expect(dbUser?.mustChangePassword).toBe(false);
    expect(dbUser?.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(
      await verifyPassword(dbUser!.passwordHash, 'InitialAdminPass1'),
    ).toBe(true);

    // Re-running with same email skips without resetting password
    const second = await provisionInitialAdmin(prisma, {
      email: 'admin@company.test',
      password: 'DifferentPassword99',
    });
    expect(second.action).toBe('SKIPPED_EXISTING');
    expect(second.adminId).toBe(first.adminId);

    // Password was NOT silently overwritten
    const afterReRun = await prisma.user.findUnique({
      where: { id: first.adminId },
    });
    expect(
      await verifyPassword(afterReRun!.passwordHash, 'InitialAdminPass1'),
    ).toBe(true);

    // Re-running with another email still prevents accidental duplicate Admin
    const third = await provisionInitialAdmin(prisma, {
      email: 'second-admin@company.test',
      password: 'AnotherPassword99',
    });
    expect(third.action).toBe('SKIPPED_EXISTING');
    expect(await prisma.user.count({ where: { role: 'ADMIN' } })).toBe(1);
  });
});
