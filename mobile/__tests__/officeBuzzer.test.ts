import notifee, {
  AndroidImportance,
  AndroidVisibility,
} from '@notifee/react-native';
import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { resolveNotificationNavigation } from '../src/app/navigation/notificationRouting';
import { getSenderBuzzerPresentation, getRemainingBuzzerSeconds } from '../src/features/buzzer/utils/buzzerStatus';
import { apiClient } from '../src/services/apiClient';
import { acknowledgeBuzzerCall } from '../src/services/buzzerService';
import {
  isBuzzerSoundPlaying,
  playBuzzerSound,
  stopBuzzerSound,
} from '../src/services/buzzerSoundService';
import { extractTapPayload } from '../src/services/fcmService';
import {
  cancelBuzzerNotification,
  checkNotificationPermissionStatus,
  displayForegroundNotification,
  ensureAndroidNotificationChannels,
  NOTIFICATION_CHANNELS,
  resolveChannelId,
  validateBuzzerPushPayload,
} from '../src/services/nativeNotifications';
import { BuzzerCallRecord } from '../src/types/domain';

jest.mock('@notifee/react-native', () => ({
  __esModule: true,
  default: {
    createChannel: jest.fn(async () => 'ok'),
    displayNotification: jest.fn(async () => 'notif-id'),
    cancelNotification: jest.fn(async () => {}),
    getNotificationSettings: jest.fn(async () => ({ authorizationStatus: 1 })),
    getInitialNotification: jest.fn(async () => null),
    setBadgeCount: jest.fn(async () => {}),
    onForegroundEvent: jest.fn(() => jest.fn()),
    onBackgroundEvent: jest.fn(),
  },
  AndroidImportance: { HIGH: 4, DEFAULT: 3, LOW: 2 },
  AndroidVisibility: { PRIVATE: 0 },
  EventType: { PRESS: 1 },
}));

jest.mock('@react-native-firebase/messaging', () => ({
  AuthorizationStatus: { AUTHORIZED: 1, PROVISIONAL: 2 },
  getMessaging: jest.fn(() => ({})),
  requestPermission: jest.fn(async () => 1),
  getToken: jest.fn(async () => 'mock-fcm-token'),
  onTokenRefresh: jest.fn(() => jest.fn()),
  onNotificationOpenedApp: jest.fn(() => jest.fn()),
  getInitialNotification: jest.fn(async () => null),
  onMessage: jest.fn(() => jest.fn()),
}));

jest.mock('react-native-keychain', () => ({
  ACCESSIBLE: { WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WhenUnlockedThisDeviceOnly' },
  setGenericPassword: jest.fn(async () => true),
  getGenericPassword: jest.fn(async () => false),
  resetGenericPassword: jest.fn(async () => true),
}));

describe('Office Buzzer Mobile & Native Config', () => {
  const sampleBuzzerId = '11111111-1111-4111-8111-111111111111';

  beforeEach(async () => {
    jest.clearAllMocks();
    await stopBuzzerSound();
    NativeModules.BuzzerSoundModule = {
      playBuzzer: jest.fn(async () => true),
      stopBuzzer: jest.fn(async () => true),
    };
  });

  it('1. Configures Android office_buzzer channel with HIGH importance, PRIVATE visibility, and custom sound', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    await ensureAndroidNotificationChannels();

    expect(resolveChannelId('BUZZER_CALL')).toBe(NOTIFICATION_CHANNELS.OFFICE_BUZZER);
    expect(notifee.createChannel).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'office_buzzer_v2',
        importance: AndroidImportance.HIGH,
        visibility: AndroidVisibility.PRIVATE,
        sound: 'office_buzzer',
        bypassDnd: false,
      }),
    );
  });

  it('2. Displays valid BUZZER_CALL push notification with deduplication ID and drops expired payloads', async () => {
    const futureIso = new Date(Date.now() + 60_000).toISOString();
    const pastIso = new Date(Date.now() - 10_000).toISOString();

    await displayForegroundNotification({
      title: 'Boss is calling you',
      body: 'Your manager is calling you. Open TaskFlow to respond.',
      data: {
        type: 'BUZZER_CALL',
        eventType: 'BUZZER_CALL',
        buzzerId: sampleBuzzerId,
        targetScreen: 'BuzzerCall',
        expiresAt: futureIso,
      },
    });

    expect(notifee.displayNotification).toHaveBeenCalledTimes(1);
    expect(notifee.displayNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        id: `buzzer_${sampleBuzzerId}`,
        title: 'Boss is calling you',
        android: expect.objectContaining({
          channelId: 'office_buzzer_v2',
          sound: 'office_buzzer',
        }),
        ios: expect.objectContaining({
          sound: 'office_buzzer.wav',
          categoryId: 'BUZZER_CALL',
        }),
      }),
    );

    // Expired buzzer must NOT display or ring later
    (notifee.displayNotification as jest.Mock).mockClear();
    await displayForegroundNotification({
      title: 'Boss is calling you',
      data: {
        type: 'BUZZER_CALL',
        eventType: 'BUZZER_CALL',
        buzzerId: sampleBuzzerId,
        expiresAt: pastIso,
      },
    });
    expect(notifee.displayNotification).not.toHaveBeenCalled();

    const expiredValidation = validateBuzzerPushPayload({
      eventType: 'BUZZER_CALL',
      buzzerId: sampleBuzzerId,
      expiresAt: pastIso,
    });
    expect(expiredValidation.valid).toBe(false);
    expect(expiredValidation.expired).toBe(true);
  });

  it('3. Waits for session restoration before navigating on notification tap', () => {
    const tapPayload = extractTapPayload({
      eventType: 'BUZZER_CALL',
      buzzerId: sampleBuzzerId,
      targetScreen: 'BuzzerCall',
    });
    expect(tapPayload).toEqual(
      expect.objectContaining({
        buzzerId: sampleBuzzerId,
        eventType: 'BUZZER_CALL',
        targetScreen: 'BuzzerCall',
      }),
    );

    // Unhydrated / Unauthenticated -> must wait (null)
    expect(
      resolveNotificationNavigation(tapPayload, {
        isHydrated: false,
        isAuthenticated: false,
        user: null,
      }),
    ).toBeNull();

    expect(
      resolveNotificationNavigation(tapPayload, {
        isHydrated: true,
        isAuthenticated: true,
        user: {
          id: 'u1',
          fullName: 'Alice',
          email: 'a@test.com',
          role: 'EMPLOYEE',
          mustChangePassword: true,
        },
      }),
    ).toBeNull();

    // After session restore & password check -> navigates to BuzzerCall
    expect(
      resolveNotificationNavigation(tapPayload, {
        isHydrated: true,
        isAuthenticated: true,
        user: {
          id: 'u1',
          fullName: 'Alice',
          email: 'a@test.com',
          role: 'EMPLOYEE',
          mustChangePassword: false,
        },
      }),
    ).toEqual({
      screen: 'BuzzerCall',
      params: { buzzerId: sampleBuzzerId },
    });
  });

  it('4. Acknowledges buzzer, stops sound immediately, cancels tray alert, and handles expiration', async () => {
    const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          buzzerCall: {
            id: sampleBuzzerId,
            status: 'ACKNOWLEDGED',
            acknowledgedAt: new Date().toISOString(),
          },
        },
      },
    });

    await playBuzzerSound({
      loop: true,
      expiresAtIso: new Date(Date.now() + 30_000).toISOString(),
    });
    expect(isBuzzerSoundPlaying()).toBe(true);

    const ackResult = await acknowledgeBuzzerCall(sampleBuzzerId);
    expect(ackResult.status).toBe('ACKNOWLEDGED');

    await stopBuzzerSound();
    await cancelBuzzerNotification(sampleBuzzerId);

    expect(isBuzzerSoundPlaying()).toBe(false);
    expect(notifee.cancelNotification).toHaveBeenCalledWith(`buzzer_${sampleBuzzerId}`);

    // Expired audio is rejected immediately
    const playedExpired = await playBuzzerSound({
      loop: true,
      expiresAtIso: new Date(Date.now() - 1000).toISOString(),
    });
    expect(playedExpired).toBe(false);
    expect(getRemainingBuzzerSeconds(new Date(Date.now() - 1000).toISOString())).toBe(0);

    postSpy.mockRestore();
  });

  it('5. Sender status never falsely shows Delivered when push provider only accepted push', () => {
    const baseCall: BuzzerCallRecord = {
      id: sampleBuzzerId,
      senderId: 'mgr-1',
      recipientId: 'emp-1',
      sender: { id: 'mgr-1', fullName: 'Manav', jobTitle: 'Lead' },
      recipient: { id: 'emp-1', fullName: 'Alice', jobTitle: 'Eng', isActive: true },
      message: 'Come to cabin',
      status: 'PENDING',
      pushDispatched: true,
      pushSentAt: '2026-12-07T07:00:00.000Z',
      outboxStatus: 'SENT',
      failureReason: null,
      createdAt: '2026-12-07T06:59:58.000Z',
      expiresAt: '2026-12-07T07:01:58.000Z',
      acknowledgedAt: null,
      cancelledAt: null,
    };

    const pendingPush = getSenderBuzzerPresentation(baseCall);
    expect(pendingPush.label).toBe('Sent to push provider');
    expect(pendingPush.label).not.toBe('Delivered');

    const acked = getSenderBuzzerPresentation({
      ...baseCall,
      status: 'ACKNOWLEDGED',
      acknowledgedAt: '2026-12-07T07:00:15.000Z',
    });
    expect(acked.label).toBe('Acknowledged');
    expect(acked.detail).toContain('I\'m Coming');
  });

  it('6. Detects notification permission denied cleanly', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    Object.defineProperty(Platform, 'Version', { value: 33, configurable: true });
    const checkSpy = jest
      .spyOn(PermissionsAndroid, 'check')
      .mockResolvedValueOnce(false);

    const status = await checkNotificationPermissionStatus();
    expect(status).toBe('denied');
    checkSpy.mockRestore();
  });
});
