import { NativeModules } from 'react-native';
import { BuzzerPace } from '../types/domain';

interface BuzzerSoundNativeModule {
  playBuzzer(loop: boolean, pace?: string): Promise<boolean>;
  stopBuzzer(): Promise<boolean>;
}

const nativeSound = NativeModules?.BuzzerSoundModule as
  | BuzzerSoundNativeModule
  | undefined;

let autoStopTimer: ReturnType<typeof setTimeout> | null = null;
let currentlyPlaying = false;

function clearAutoStopTimer() {
  if (autoStopTimer) {
    clearTimeout(autoStopTimer);
    autoStopTimer = null;
  }
}

export function isBuzzerSoundPlaying(): boolean {
  return currentlyPlaying;
}

export async function playBuzzerSound(options?: {
  loop?: boolean;
  pace?: BuzzerPace;
  expiresAtIso?: string;
}): Promise<boolean> {
  clearAutoStopTimer();

  const expiryMs = options?.expiresAtIso
    ? new Date(options.expiresAtIso).getTime()
    : null;
  if (expiryMs !== null && (!Number.isFinite(expiryMs) || expiryMs <= Date.now())) {
    currentlyPlaying = false;
    return false;
  }

  if (expiryMs !== null) {
    const remainingMs = Math.max(0, expiryMs - Date.now());
    autoStopTimer = setTimeout(() => {
      stopBuzzerSound().catch(() => {});
    }, remainingMs);
  }

  currentlyPlaying = true;
  if (!nativeSound || typeof nativeSound.playBuzzer !== 'function') {
    return false;
  }

  try {
    return await nativeSound.playBuzzer(
      options?.loop ?? true,
      options?.pace ?? 'NORMAL',
    );
  } catch {
    currentlyPlaying = false;
    return false;
  }
}

export async function stopBuzzerSound(): Promise<void> {
  clearAutoStopTimer();
  currentlyPlaying = false;
  if (!nativeSound || typeof nativeSound.stopBuzzer !== 'function') {
    return;
  }
  try {
    await nativeSound.stopBuzzer();
  } catch {
    // Ignore cleanup errors
  }
}
