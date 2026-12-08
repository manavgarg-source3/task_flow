import { validateExternalUrl } from '../src/utils/urlValidator';

describe('Backend External URL Security Validator', () => {
  const prodEnv = { NODE_ENV: 'production' as const, ALLOW_LOCALHOST_HTTP_LINKS: false };
  const devEnv = { NODE_ENV: 'development' as const, ALLOW_LOCALHOST_HTTP_LINKS: true };

  it('accepts valid HTTPS URLs in production and extracts domain', () => {
    const res = validateExternalUrl('https://docs.google.com/document/d/abc', prodEnv);
    expect(res.isValid).toBe(true);
    expect(res.domain).toBe('docs.google.com');
  });

  it('rejects HTTP, unsafe schemes, and private/localhost URLs in production', () => {
    expect(validateExternalUrl('http://example.com', prodEnv).isValid).toBe(false);
    expect(validateExternalUrl('http://localhost:3000', prodEnv).isValid).toBe(false);
    expect(validateExternalUrl('https://localhost:3000', prodEnv).isValid).toBe(false);
    expect(validateExternalUrl('https://192.168.1.50/secret', prodEnv).isValid).toBe(false);
    expect(validateExternalUrl('https://10.0.0.1/internal', prodEnv).isValid).toBe(false);
    // eslint-disable-next-line no-script-url
    expect(validateExternalUrl('javascript:alert(1)', prodEnv).isValid).toBe(false);
    expect(validateExternalUrl('data:text/html,hi', prodEnv).isValid).toBe(false);
    expect(validateExternalUrl('file:///etc/passwd', prodEnv).isValid).toBe(false);
    expect(validateExternalUrl('ftp://example.com/file', prodEnv).isValid).toBe(false);
  });

  it('allows http://localhost only in development with explicit flag', () => {
    expect(validateExternalUrl('http://localhost:3000/preview', devEnv).isValid).toBe(true);
    expect(validateExternalUrl('http://127.0.0.1:8080/doc', devEnv).isValid).toBe(true);
    expect(validateExternalUrl('http://example.com', devEnv).isValid).toBe(false);
  });
});
