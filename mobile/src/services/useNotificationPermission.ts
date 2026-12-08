import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { requestNotificationPermission } from './fcmService';
import {
  checkNotificationPermissionStatus,
  openAppNotificationSettings,
  subscribeToNotificationPermissionChanges,
} from './nativeNotifications';

export function useNotificationPermissionStatus() {
  const [permissionDenied, setPermissionDenied] = useState(false);

  const refreshPermission = useCallback(async () => {
    try {
      const status = await checkNotificationPermissionStatus();
      setPermissionDenied(status === 'denied');
    } catch {
      setPermissionDenied(false);
    }
  }, []);

  useEffect(() => {
    refreshPermission();
    const unsubPerm = subscribeToNotificationPermissionChanges(refreshPermission);
    const appStateSub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        refreshPermission();
      }
    });
    return () => {
      unsubPerm();
      appStateSub.remove();
    };
  }, [refreshPermission]);

  useFocusEffect(
    useCallback(() => {
      refreshPermission();
    }, [refreshPermission]),
  );

  const requestOrOpenSettings = useCallback(async () => {
    const granted = await requestNotificationPermission();
    if (granted) {
      setPermissionDenied(false);
      return;
    }
    await openAppNotificationSettings();
  }, []);

  return { permissionDenied, refreshPermission, requestOrOpenSettings };
}
