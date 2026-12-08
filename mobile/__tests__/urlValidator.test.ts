import { validateExternalUrl } from '../src/utils/urlValidator';

describe('validateExternalUrl', () => {
  it('accepts valid HTTPS URLs and extracts domain', () => {
    const res = validateExternalUrl('https://www.figma.com/file/12345/Design');
    expect(res.isValid).toBe(true);
    expect(res.domain).toBe('figma.com');
  });

  it('rejects dangerous and unsupported schemes', () => {
    // eslint-disable-next-line no-script-url
    expect(validateExternalUrl('javascript:alert(1)').isValid).toBe(false);
    expect(validateExternalUrl('data:text/html,hello').isValid).toBe(false);
    expect(validateExternalUrl('file:///etc/passwd').isValid).toBe(false);
    expect(validateExternalUrl('ftp://files.example.com/a.zip').isValid).toBe(false);
  });

  it('rejects private network and non-HTTPS URLs by default', () => {
    expect(validateExternalUrl('http://example.com').isValid).toBe(false);
    expect(validateExternalUrl('https://192.168.1.10/doc').isValid).toBe(false);
    expect(validateExternalUrl('https://localhost:3000').isValid).toBe(false);
  });
});
