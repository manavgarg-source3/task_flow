import React, { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import {
  createNavigationContainerRef,
  DefaultTheme,
  NavigationContainer,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { ChangePasswordScreen } from '../../features/auth/screens/ChangePasswordScreen';
import { ForgotPasswordScreen } from '../../features/auth/screens/ForgotPasswordScreen';
import { LoginScreen } from '../../features/auth/screens/LoginScreen';
import { ResetPasswordScreen } from '../../features/auth/screens/ResetPasswordScreen';
import { SplashScreen } from '../../features/auth/screens/SplashScreen';
import { setHydrated, setSession, signOut } from '../../features/auth/authSlice';
import { ForegroundBuzzerHost } from '../../features/buzzer/components/ForegroundBuzzerHost';
import { registerSessionExpiredHandler } from '../../services/apiClient';
import { restoreSession } from '../../services/authService';
import {
  NotificationTapPayload,
  registerDeviceForPush,
  subscribeToFcmTokenRefresh,
  subscribeToNotificationTaps,
} from '../../services/fcmService';
import {
  ensureAndroidNotificationChannels,
  subscribeToNotifeeForegroundEvents,
} from '../../services/nativeNotifications';
import {
  handlePersonalReminderActionEvent,
  reconcilePersonalReminderTriggers,
} from '../../services/personalReminderScheduler';
import {
  connectAvailabilitySocket,
  disconnectAvailabilitySocket,
  registerSocketSessionRevokedHandler,
  reconcileAvailabilityAfterReconnect,
  sendPresenceHeartbeat,
} from '../../services/socketClient';
import { colors } from '../../theme';
import { clearSensitiveQueryCache } from '../providers/AppProviders';
import { useAppDispatch, useAppSelector } from '../store';
import { AdminNavigator } from './AdminNavigator';
import { EmployeeNavigator } from './EmployeeNavigator';
import { resolveNotificationNavigation } from './notificationRouting';
import { AuthStackParamList } from './types';

export type RootStackParamList = {
  Splash: undefined;
  Auth: undefined;
  ChangePassword: undefined;
  AdminApp: undefined;
  EmployeeApp: undefined;
};

export const rootNavigationRef = createNavigationContainerRef<RootStackParamList>();

const RootStack = createNativeStackNavigator<RootStackParamList>();
const AuthStack = createNativeStackNavigator<AuthStackParamList>();

const AuthNavigator: React.FC = () => (
  <AuthStack.Navigator screenOptions={{ headerShown: false }}>
    <AuthStack.Screen name="Login" component={LoginScreen} />
    <AuthStack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
    <AuthStack.Screen name="ResetPassword" component={ResetPasswordScreen} />
  </AuthStack.Navigator>
);

const warmMinimalNavTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: colors.bgPrimary,
    card: colors.surface,
    text: colors.textPrimary,
    border: colors.border,
    primary: colors.accentPrimary,
  },
};

export const RootNavigator: React.FC = () => {
  const dispatch = useAppDispatch();
  const { isHydrated, isAuthenticated, user } = useAppSelector(state => state.auth);
  const pendingTapRef = useRef<NotificationTapPayload | null>(null);

  const attemptPendingNavigation = useCallback(() => {
    const target = resolveNotificationNavigation(pendingTapRef.current, {
      isHydrated,
      isAuthenticated,
      user,
    });
    if (!target || !rootNavigationRef.isReady()) {
      return;
    }

    pendingTapRef.current = null;
    const rootRoute = user?.role === 'ADMIN' ? 'AdminApp' : 'EmployeeApp';
    (rootNavigationRef.navigate as (...args: unknown[]) => void)(rootRoute, {
      screen: target.screen,
      params: target.params,
    });
  }, [isHydrated, isAuthenticated, user]);

  const attemptPendingNavRef = useRef(attemptPendingNavigation);
  attemptPendingNavRef.current = attemptPendingNavigation;

  useEffect(() => {
    ensureAndroidNotificationChannels().catch(() => {});
    registerSessionExpiredHandler(reason => {
      disconnectAvailabilitySocket();
      clearSensitiveQueryCache();
      dispatch(
        signOut({
          notice: reason ?? 'Your session has expired. Please log in again.',
        }),
      );
    });
    registerSocketSessionRevokedHandler(reason => {
      clearSensitiveQueryCache();
      dispatch(
        signOut({
          notice: reason ?? 'Your session is no longer active. Please log in again.',
        }),
      );
    });

    let mounted = true;
    restoreSession()
      .then(restoredUser => {
        if (!mounted) return;
        if (restoredUser) {
          dispatch(setSession(restoredUser));
        } else {
          dispatch(setHydrated(true));
        }
      })
      .catch(err => {
        if (mounted) {
          dispatch(
            signOut({
              notice:
                err instanceof Error && err.message
                  ? err.message
                  : 'Your session has expired. Please log in again.',
            }),
          );
        }
      });

    const unsubscribeRefresh = subscribeToFcmTokenRefresh();
    const unsubscribeTaps = subscribeToNotificationTaps(payload => {
      pendingTapRef.current = payload;
      attemptPendingNavRef.current();
    });
    const unsubscribeNotifeeTaps = subscribeToNotifeeForegroundEvents(
      data => {
        pendingTapRef.current = {
          taskId: data.taskId,
          occurrenceId: data.occurrenceId,
          reminderId: data.reminderId,
          buzzerId: data.buzzerId,
          eventType: data.eventType ?? data.type,
          targetScreen: data.targetScreen,
          senderName: data.senderName,
          createdAt: data.createdAt,
          expiresAt: data.expiresAt,
        };
        attemptPendingNavRef.current();
      },
      (actionId, data) => {
        handlePersonalReminderActionEvent(actionId, data).catch(() => {});
      },
    );

    return () => {
      mounted = false;
      unsubscribeRefresh();
      unsubscribeTaps();
      unsubscribeNotifeeTaps();
    };
  }, [dispatch]);

  useEffect(() => {
    attemptPendingNavigation();
  }, [attemptPendingNavigation]);

  const userId = user?.id;
  const mustChangePassword = user?.mustChangePassword;

  useEffect(() => {
    if (isHydrated && isAuthenticated && userId && !mustChangePassword) {
      registerDeviceForPush();
      reconcilePersonalReminderTriggers().catch(() => {});
      connectAvailabilitySocket();
      reconcileAvailabilityAfterReconnect();
      return;
    }
    disconnectAvailabilitySocket();
  }, [isHydrated, isAuthenticated, userId, mustChangePassword]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', nextState => {
      if (
        nextState === 'active' &&
        isHydrated &&
        isAuthenticated &&
        userId &&
        !mustChangePassword
      ) {
        reconcilePersonalReminderTriggers().catch(() => {});
        connectAvailabilitySocket();
        sendPresenceHeartbeat();
        reconcileAvailabilityAfterReconnect();
      }
    });
    return () => {
      sub.remove();
    };
  }, [isHydrated, isAuthenticated, userId, mustChangePassword]);

  const handleOpenBuzzerScreen = useCallback((buzzerId: string) => {
    if (!rootNavigationRef.isReady()) return;
    (rootNavigationRef.navigate as (...args: unknown[]) => void)('EmployeeApp', {
      screen: 'BuzzerCall',
      params: { buzzerId },
    });
  }, []);

  const canReceiveEmployeeBuzzer = Boolean(
    isHydrated &&
      isAuthenticated &&
      user &&
      !user.mustChangePassword &&
      user.role === 'EMPLOYEE',
  );

  return (
    <>
      <NavigationContainer
        ref={rootNavigationRef}
        onReady={attemptPendingNavigation}
        theme={warmMinimalNavTheme}>
        <RootStack.Navigator screenOptions={{ headerShown: false, animation: 'fade' }}>
          {!isHydrated ? (
            <RootStack.Screen name="Splash" component={SplashScreen} />
          ) : !isAuthenticated || !user ? (
            <RootStack.Screen name="Auth" component={AuthNavigator} />
          ) : user.mustChangePassword ? (
            <RootStack.Screen name="ChangePassword" component={ChangePasswordScreen} />
          ) : user.role === 'ADMIN' ? (
            <RootStack.Screen name="AdminApp" component={AdminNavigator} />
          ) : (
            <RootStack.Screen name="EmployeeApp" component={EmployeeNavigator} />
          )}
        </RootStack.Navigator>
      </NavigationContainer>

      <ForegroundBuzzerHost
        enabled={canReceiveEmployeeBuzzer}
        onOpenBuzzerScreen={handleOpenBuzzerScreen}
      />
    </>
  );
};
