export interface MobileEnvConfig {
  apiBaseUrl: string;
}

const NGROK_API_URL = 'https://bacterium-tattling-pulverize.ngrok-free.dev/api/v1';

let configuredBaseUrl: string | null = __DEV__ ? 'http://10.0.2.2:4001/api/v1' : NGROK_API_URL;

export function setApiBaseUrl(url: string): void {
  const trimmed = url.trim().replace(/\/+$/, '');
  if (!__DEV__ && !trimmed.startsWith('https://')) {
    throw new Error('Production API base URL must use HTTPS');
  }
  configuredBaseUrl = trimmed;
}

export function getApiBaseUrl(): string {
  if (configuredBaseUrl) {
    return configuredBaseUrl;
  }
  if (!__DEV__) {
    throw new Error('Production API base URL is not configured');
  }
  return NGROK_API_URL;
}

export function getSocketBaseUrl(): string {
  const apiUrl = getApiBaseUrl().trim();
  const match = apiUrl.match(/^(https?:\/\/[^/]+)/i);
  if (match?.[1]) {
    return match[1];
  }
  return apiUrl.replace(/\/api\/v\d+\/?$/, '');
}
