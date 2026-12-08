import { AppEnv } from '../config/env';

export interface UrlValidationResult {
  isValid: boolean;
  error?: string;
  normalizedUrl?: string;
  domain?: string;
}

const BLOCKED_SCHEMES = [
  'javascript:',
  'data:',
  'file:',
  'ftp:',
  'vbscript:',
  'intent:',
];

const PRIVATE_OR_LOCAL_HOSTS = [
  /^localhost$/i,
  /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/,
  /^0\.0\.0\.0$/,
  /^::1$/,
  /^\[::1\]$/,
  /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/,
  /^192\.168\.\d{1,3}\.\d{1,3}$/,
  /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/,
  /^169\.254\.\d{1,3}\.\d{1,3}$/,
];

export function validateExternalUrl(
  rawInput: string,
  env: Pick<AppEnv, 'NODE_ENV' | 'ALLOW_LOCALHOST_HTTP_LINKS'>,
): UrlValidationResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { isValid: false, error: 'URL is required' };
  }
  if (trimmed.length > 2048) {
    return { isValid: false, error: 'URL must not exceed 2048 characters' };
  }

  const lower = trimmed.toLowerCase();
  if (BLOCKED_SCHEMES.some(s => lower.startsWith(s))) {
    return { isValid: false, error: 'Unsupported or unsafe URL scheme' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { isValid: false, error: 'Malformed URL' };
  }

  const isDevLocalhostAllowed =
    env.NODE_ENV === 'development' && env.ALLOW_LOCALHOST_HTTP_LINKS;
  const isHttps = parsed.protocol === 'https:';
  const isLocalhostHttp =
    isDevLocalhostAllowed &&
    parsed.protocol === 'http:' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');

  if (!isHttps && !isLocalhostHttp) {
    return {
      isValid: false,
      error: 'Only HTTPS URLs are permitted',
    };
  }

  if (
    !isLocalhostHttp &&
    PRIVATE_OR_LOCAL_HOSTS.some(pattern => pattern.test(parsed.hostname))
  ) {
    return {
      isValid: false,
      error: 'Localhost and private network URLs are not permitted',
    };
  }

  if (!parsed.hostname || (!parsed.hostname.includes('.') && !isLocalhostHttp)) {
    return { isValid: false, error: 'URL must contain a valid public domain' };
  }

  return {
    isValid: true,
    normalizedUrl: parsed.toString(),
    domain: parsed.hostname.replace(/^www\./i, ''),
  };
}
