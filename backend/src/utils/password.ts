import argon2 from 'argon2';

export async function hashPassword(plainPassword: string): Promise<string> {
  return argon2.hash(plainPassword, {
    type: argon2.argon2id,
    memoryCost: 65536, // 64 MiB
    timeCost: 3,
    parallelism: 1,
  });
}

export async function verifyPassword(
  passwordHash: string,
  plainPassword: string,
): Promise<boolean> {
  try {
    return await argon2.verify(passwordHash, plainPassword);
  } catch {
    return false;
  }
}

export interface PasswordPolicyResult {
  valid: boolean;
  issues: string[];
}

export function validatePasswordPolicy(password: string): PasswordPolicyResult {
  const issues: string[] = [];
  if (password.length < 8) {
    issues.push('Password must be at least 8 characters long.');
  }
  if (password.length > 128) {
    issues.push('Password must not exceed 128 characters.');
  }
  if (!/[a-z]/.test(password)) {
    issues.push('Password must contain at least one lowercase letter.');
  }
  if (!/[A-Z]/.test(password)) {
    issues.push('Password must contain at least one uppercase letter.');
  }
  if (!/\d/.test(password)) {
    issues.push('Password must contain at least one digit.');
  }
  return { valid: issues.length === 0, issues };
}
