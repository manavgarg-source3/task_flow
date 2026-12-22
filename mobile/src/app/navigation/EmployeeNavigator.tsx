import React from 'react';
import {
  BottomTabBarProps,
  createBottomTabNavigator,
} from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Bell, CheckSquare, Home, User } from 'lucide-react-native';
import { BottomTabBar } from '../../components';
import { ChangePasswordScreen } from '../../features/auth/screens/ChangePasswordScreen';
import { EmployeeDashboardScreen } from '../../features/dashboard/screens/EmployeeDashboardScreen';
import { BuzzerCallScreen } from '../../features/buzzer/screens/BuzzerCallScreen';
import { NotificationCenterScreen } from '../../features/notifications/screens/NotificationCenterScreen';
import { EmployeeOrgAnalyticsScreen } from '../../features/analytics/screens/EmployeeOrgAnalyticsScreen';
import { EmployeeBreakHistoryScreen } from '../../features/availability/screens/EmployeeBreakHistoryScreen';
import { EmployeeTeamsScreen } from '../../features/teams/screens/EmployeeTeamsScreen';
import { PersonalAnalyticsScreen } from '../../features/analytics/screens/PersonalAnalyticsScreen';
import { PersonalMonthlyReportScreen } from '../../features/analytics/screens/PersonalMonthlyReportScreen';
import { MyDayScreen } from '../../features/personal/screens/MyDayScreen';
import { PersonalCategoriesScreen } from '../../features/personal/screens/PersonalCategoriesScreen';
import { PersonalOccurrenceDetailsScreen } from '../../features/personal/screens/PersonalOccurrenceDetailsScreen';
import { PersonalProductivityScreen } from '../../features/personal/screens/PersonalProductivityScreen';
import { PersonalTaskDetailsScreen } from '../../features/personal/screens/PersonalTaskDetailsScreen';
import { PersonalTaskFormScreen } from '../../features/personal/screens/PersonalTaskFormScreen';
import { PersonalTaskListScreen } from '../../features/personal/screens/PersonalTaskListScreen';
import { ChatInboxScreen } from '../../features/chat/screens/ChatInboxScreen';
import { ChatPlaceholderScreen } from '../../features/chat/screens/ChatPlaceholderScreen';
import { ChatSearchScreen } from '../../features/chat/screens/ChatSearchScreen';
import { DirectChatScreen } from '../../features/chat/screens/DirectChatScreen';
import { TaskDiscussionScreen } from '../../features/chat/screens/TaskDiscussionScreen';
import { ProfileScreen } from '../../features/profile/screens/ProfileScreen';
import { SettingsScreen } from '../../features/profile/screens/SettingsScreen';
import { EmployeeTaskDetailsScreen } from '../../features/tasks/screens/EmployeeTaskDetailsScreen';
import { MyTasksScreen } from '../../features/tasks/screens/MyTasksScreen';
import { ProgressUpdateScreen } from '../../features/tasks/screens/ProgressUpdateScreen';
import { RejectedTasksScreen } from '../../features/tasks/screens/RejectedTasksScreen';
import { SubmissionHistoryScreen } from '../../features/tasks/screens/SubmissionHistoryScreen';
import { WorkSubmissionScreen } from '../../features/tasks/screens/WorkSubmissionScreen';
import { MeetingCalendarScreen } from '../../features/meetings/screens/MeetingCalendarScreen';
import { EmployeeMeetingsScreen } from '../../features/meetings/screens/EmployeeMeetingsScreen';
import { MeetingDetailsScreen } from '../../features/meetings/screens/MeetingDetailsScreen';
import { MeetingSubmissionFormScreen } from '../../features/meetings/screens/MeetingSubmissionFormScreen';
import { MyMeetingSubmissionsScreen } from '../../features/meetings/screens/MyMeetingSubmissionsScreen';
import { VoiceNotesLibraryScreen } from '../../features/voiceNotes/screens/VoiceNotesLibraryScreen';
import { VoiceRecorderScreen } from '../../features/voiceNotes/screens/VoiceRecorderScreen';
import { VoiceNoteDetailsScreen } from '../../features/voiceNotes/screens/VoiceNoteDetailsScreen';
import { EmployeeStackParamList, EmployeeTabParamList } from './types';

const Tab = createBottomTabNavigator<EmployeeTabParamList>();
const Stack = createNativeStackNavigator<EmployeeStackParamList>();

const renderTabBar = (props: BottomTabBarProps) => <BottomTabBar {...props} />;
const HomeIcon = ({ color, size }: { color: string; size: number }) => (
  <Home color={color} size={size} strokeWidth={1.75} />
);
const MyTasksIcon = ({ color, size }: { color: string; size: number }) => (
  <CheckSquare color={color} size={size} strokeWidth={1.75} />
);
const NotificationsIcon = ({ color, size }: { color: string; size: number }) => (
  <Bell color={color} size={size} strokeWidth={1.75} />
);
const ProfileIcon = ({ color, size }: { color: string; size: number }) => (
  <User color={color} size={size} strokeWidth={1.75} />
);

const EmployeeNotificationsTab = () => <NotificationCenterScreen showBack={false} />;

const EmployeeTabs: React.FC = () => (
  <Tab.Navigator tabBar={renderTabBar} screenOptions={{ headerShown: false }}>
    <Tab.Screen
      name="Home"
      component={EmployeeDashboardScreen}
      options={{ tabBarIcon: HomeIcon }}
    />
    <Tab.Screen
      name="MyTasks"
      component={MyTasksScreen}
      options={{
        title: 'My Tasks',
        tabBarLabel: 'My Tasks',
        tabBarIcon: MyTasksIcon,
      }}
    />
    <Tab.Screen
      name="Notifications"
      component={EmployeeNotificationsTab}
      options={{ tabBarIcon: NotificationsIcon }}
    />
    <Tab.Screen
      name="Profile"
      component={ProfileScreen}
      options={{ tabBarIcon: ProfileIcon }}
    />
  </Tab.Navigator>
);

export const EmployeeNavigator: React.FC = () => {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="EmployeeTabs" component={EmployeeTabs} />
      <Stack.Screen
        name="EmployeeTaskDetails"
        component={EmployeeTaskDetailsScreen}
      />
      <Stack.Screen name="ProgressUpdate" component={ProgressUpdateScreen} />
      <Stack.Screen name="WorkSubmission" component={WorkSubmissionScreen} />
      <Stack.Screen
        name="SubmissionHistory"
        component={SubmissionHistoryScreen}
      />
      <Stack.Screen name="RejectedTasks" component={RejectedTasksScreen} />
      <Stack.Screen name="BuzzerCall" component={BuzzerCallScreen} />
      <Stack.Screen
        name="PersonalProductivity"
        component={PersonalProductivityScreen}
      />
      <Stack.Screen name="MyDay" component={MyDayScreen} />
      <Stack.Screen
        name="PersonalTaskList"
        component={PersonalTaskListScreen}
      />
      <Stack.Screen
        name="PersonalTaskForm"
        component={PersonalTaskFormScreen}
      />
      <Stack.Screen
        name="PersonalTaskDetails"
        component={PersonalTaskDetailsScreen}
      />
      <Stack.Screen
        name="PersonalOccurrenceDetails"
        component={PersonalOccurrenceDetailsScreen}
      />
      <Stack.Screen
        name="PersonalCategories"
        component={PersonalCategoriesScreen}
      />
      <Stack.Screen
        name="PersonalAnalytics"
        component={PersonalAnalyticsScreen}
      />
      <Stack.Screen
        name="PersonalMonthlyReport"
        component={PersonalMonthlyReportScreen}
      />
      <Stack.Screen
        name="EmployeeOrgAnalytics"
        component={EmployeeOrgAnalyticsScreen}
      />
      <Stack.Screen
        name="EmployeeBreakHistory"
        component={EmployeeBreakHistoryScreen}
      />
      <Stack.Screen name="MyTeams" component={EmployeeTeamsScreen} />
      <Stack.Screen name="MeetingCalendar" component={MeetingCalendarScreen} />
      <Stack.Screen name="EmployeeMeetings" component={EmployeeMeetingsScreen} />
      <Stack.Screen name="MeetingDetails" component={MeetingDetailsScreen} />
      <Stack.Screen
        name="MeetingSubmissionForm"
        component={MeetingSubmissionFormScreen}
      />
      <Stack.Screen
        name="MyMeetingSubmissions"
        component={MyMeetingSubmissionsScreen}
      />
      <Stack.Screen name="Settings" component={SettingsScreen} />
      <Stack.Screen name="ChangePassword" component={ChangePasswordScreen} />
      <Stack.Screen name="ChatInbox" component={ChatInboxScreen} />
      <Stack.Screen name="DirectChat" component={DirectChatScreen} />
      <Stack.Screen name="TaskDiscussion" component={TaskDiscussionScreen} />
      <Stack.Screen name="ChatSearch" component={ChatSearchScreen} />
      <Stack.Screen name="ChatPlaceholder" component={ChatPlaceholderScreen} />
      <Stack.Screen
        name="VoiceNotesLibrary"
        component={VoiceNotesLibraryScreen}
      />
      <Stack.Screen name="VoiceRecorder" component={VoiceRecorderScreen} />
      <Stack.Screen
        name="VoiceNoteDetails"
        component={VoiceNoteDetailsScreen}
      />
    </Stack.Navigator>
  );
};
