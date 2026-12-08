/**
 * @format
 */

import { AppRegistry } from 'react-native';
import notifee, { EventType } from '@notifee/react-native';
import { getMessaging, setBackgroundMessageHandler } from '@react-native-firebase/messaging';
import App from './App';
import { name as appName } from './app.json';
import { displayForegroundNotification } from './src/services/nativeNotifications';
import {
  handlePersonalReminderActionEvent,
  handlePersonalReminderDeliveredEvent,
} from './src/services/personalReminderScheduler';

try {
  setBackgroundMessageHandler(getMessaging(), async remoteMessage => {
    if (!remoteMessage.notification && remoteMessage.data) {
      await displayForegroundNotification({
        title: String(remoteMessage.data.title ?? 'TaskFlow'),
        body: String(remoteMessage.data.body ?? ''),
        data: remoteMessage.data,
      });
    }
  });
} catch {
  // Firebase [DEFAULT] app not initialized in this environment
}

notifee.onBackgroundEvent(async ({ type, detail }) => {
  const data = detail?.notification?.data;
  if (type === EventType.DELIVERED && data) {
    await handlePersonalReminderDeliveredEvent(data);
  } else if (type === EventType.ACTION_PRESS && data) {
    await handlePersonalReminderActionEvent(detail?.pressAction?.id, data);
  } else if (type === EventType.PRESS) {
    // App launch navigation handled via getInitialNotification / subscribeToNotificationTaps
  }
});

AppRegistry.registerComponent(appName, () => App);
