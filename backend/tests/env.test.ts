import { parseEnv } from '../src/config/env';

describe('Environment Configuration Validation', () => {
  const validBase = {
    NODE_ENV: 'development',
    PORT: '4000',
    DATABASE_URL: 'postgresql://taskflow:pwd@localhost:5433/taskflow_dev',
    API_PREFIX: '/api/v1',
    LOG_LEVEL: 'info',
    CORS_ORIGINS: 'http://localhost:8081,http://localhost:8082',
    JWT_ACCESS_SECRET: 'test-only-taskflow-access-secret-min-32-chars',
  };

  it('parses valid development environment configuration', () => {
    const env = parseEnv({
      ...validBase,
      ALLOW_LOCALHOST_HTTP_LINKS: 'true',
    });
    expect(env.NODE_ENV).toBe('development');
    expect(env.PORT).toBe(4000);
    expect(env.ALLOW_LOCALHOST_HTTP_LINKS).toBe(true);
    expect(env.corsOriginsList).toEqual([
      'http://localhost:8081',
      'http://localhost:8082',
    ]);
  });

  it('fails clearly when DATABASE_URL is missing', () => {
    const rest = { ...validBase, DATABASE_URL: undefined };
    expect(() => parseEnv(rest)).toThrow(/DATABASE_URL/);
  });

  it('fails when DATABASE_URL is not a PostgreSQL URL', () => {
    expect(() =>
      parseEnv({ ...validBase, DATABASE_URL: 'mysql://localhost:3306/db' }),
    ).toThrow(/PostgreSQL/);
  });

  it('fails when API_PREFIX does not start with /', () => {
    expect(() => parseEnv({ ...validBase, API_PREFIX: 'api/v1' })).toThrow(
      /API_PREFIX/,
    );
  });

  it('rejects ALLOW_LOCALHOST_HTTP_LINKS=true in production', () => {
    expect(() =>
      parseEnv({
        ...validBase,
        NODE_ENV: 'production',
        ALLOW_LOCALHOST_HTTP_LINKS: 'true',
      }),
    ).toThrow(/ALLOW_LOCALHOST_HTTP_LINKS/);
  });

  it('fails when JWT_ACCESS_SECRET is missing or too short', () => {
    const missing = { ...validBase, JWT_ACCESS_SECRET: undefined };
    expect(() => parseEnv(missing)).toThrow(/JWT_ACCESS_SECRET/);
    expect(() =>
      parseEnv({ ...validBase, JWT_ACCESS_SECRET: 'short' }),
    ).toThrow(/JWT_ACCESS_SECRET/);
  });
});
