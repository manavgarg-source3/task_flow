import React from 'react';
import {
  BottomTabBarProps,
  createBottomTabNavigator,
} from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { CheckSquare, Clock, LayoutGrid, User, Users } from 'lucide-react-native';
import { BottomTabBar } from '../../components';
import { ChangePasswordScreen } from '../../features/auth/screens/ChangePasswordScreen';
import { ActivityHistoryScreen } from '../../features/dashboard/screens/ActivityHistoryScreen';
import { AdminDashboardScreen } from '../../features/dashboard/screens/AdminDashboardScreen';
import { CallEmployeeScreen } from '../../features/buzzer/screens/CallEmployeeScreen';
import { AddEmployeeScreen } from '../../features/employees/screens/AddEmployeeScreen';
import { AdminOrgAnalyticsScreen } from '../../features/analytics/screens/AdminOrgAnalyticsScreen';
import { AdminOrgMonthlyReportScreen } from '../../features/analytics/screens/AdminOrgMonthlyReportScreen';
import { AdminAvailabilityScreen } from '../../features/availability/screens/AdminAvailabilityScreen';
import { AdminEmployeeAvailabilityScreen } from '../../features/availability/screens/AdminEmployeeAvailabilityScreen';
import { PersonalAnalyticsScreen } from '../../features/analytics/screens/PersonalAnalyticsScreen';
import { PersonalMonthlyReportScreen } from '../../features/analytics/screens/PersonalMonthlyReportScreen';
import { EmployeeDetailsScreen } from '../../features/employees/screens/EmployeeDetailsScreen';
import { EmployeeListScreen } from '../../features/employees/screens/EmployeeListScreen';
import { EmployeePerformanceScreen } from '../../features/employees/screens/EmployeePerformanceScreen';
import { TeamDetailsScreen } from '../../features/teams/screens/TeamDetailsScreen';
import { TeamFormScreen } from '../../features/teams/screens/TeamFormScreen';
import { TeamHistoryScreen } from '../../features/teams/screens/TeamHistoryScreen';
import { TeamListScreen } from '../../features/teams/screens/TeamListScreen';
import { NotificationCenterScreen } from '../../features/notifications/screens/NotificationCenterScreen';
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
import { AdminTaskDetailsScreen } from '../../features/tasks/screens/AdminTaskDetailsScreen';
import { AdminTaskFormScreen } from '../../features/tasks/screens/AdminTaskFormScreen';
import { AdminTaskListScreen } from '../../features/tasks/screens/AdminTaskListScreen';
import { AssignmentGroupDetailsScreen } from '../../features/tasks/screens/AssignmentGroupDetailsScreen';
import { SubmissionReviewScreen } from '../../features/tasks/screens/SubmissionReviewScreen';
import { MeetingCalendarScreen } from '../../features/meetings/screens/MeetingCalendarScreen';
import { AdminMeetingsScreen } from '../../features/meetings/screens/AdminMeetingsScreen';
import { ScheduleMeetingScreen } from '../../features/meetings/screens/ScheduleMeetingScreen';
import { MeetingDetailsScreen } from '../../features/meetings/screens/MeetingDetailsScreen';
import { MeetingReportScreen } from '../../features/meetings/screens/MeetingReportScreen';
import { VoiceNotesLibraryScreen } from '../../features/voiceNotes/screens/VoiceNotesLibraryScreen';
import { VoiceRecorderScreen } from '../../features/voiceNotes/screens/VoiceRecorderScreen';
import { VoiceNoteDetailsScreen } from '../../features/voiceNotes/screens/VoiceNoteDetailsScreen';
import { AdminStackParamList, AdminTabParamList } from './types';

const Tab = createBottomTabNavigator<AdminTabParamList>();
const Stack = createNativeStackNavigator<AdminStackParamList>();

const renderTabBar = (props: BottomTabBarProps) => <BottomTabBar {...props} />;
const OverviewIcon = ({ color, size }: { color: string; size: number }) => (
  <LayoutGrid color={color} size={size} strokeWidth={1.75} />
);
const TasksIcon = ({ color, size }: { color: string; size: number }) => (
  <CheckSquare color={color} size={size} strokeWidth={1.75} />
);
const EmployeesIcon = ({ color, size }: { color: string; size: number }) => (
  <Users color={color} size={size} strokeWidth={1.75} />
);
const ActivityIcon = ({ color, size }: { color: string; size: number }) => (
  <Clock color={color} size={size} strokeWidth={1.75} />
);
const ProfileIcon = ({ color, size }: { color: string; size: number }) => (
  <User color={color} size={size} strokeWidth={1.75} />
);

const AdminNotificationCenter = () => <NotificationCenterScreen showBack />;

const AdminTabs: React.FC = () => (
  <Tab.Navigator tabBar={renderTabBar} screenOptions={{ headerShown: false }}>
    <Tab.Screen
      name="Overview"
      component={AdminDashboardScreen}
      options={{ tabBarIcon: OverviewIcon }}
    />
    <Tab.Screen
      name="Tasks"
      component={AdminTaskListScreen}
      options={{ tabBarIcon: TasksIcon }}
    />
    <Tab.Screen
      name="Employees"
      component={EmployeeListScreen}
      options={{ tabBarIcon: EmployeesIcon }}
    />
    <Tab.Screen
      name="Activity"
      component={ActivityHistoryScreen}
      options={{ tabBarIcon: ActivityIcon }}
    />
    <Tab.Screen
      name="Profile"
      component={ProfileScreen}
      options={{ tabBarIcon: ProfileIcon }}
    />
  </Tab.Navigator>
);

export const AdminNavigator: React.FC = () => {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="AdminTabs" component={AdminTabs} />
      <Stack.Screen name="CreateTask" component={AdminTaskFormScreen} />
      <Stack.Screen name="EditTask" component={AdminTaskFormScreen} />
      <Stack.Screen name="AdminTaskDetails" component={AdminTaskDetailsScreen} />
      <Stack.Screen
        name="AssignmentGroupDetails"
        component={AssignmentGroupDetailsScreen}
      />
      <Stack.Screen name="SubmissionReview" component={SubmissionReviewScreen} />
      <Stack.Screen name="MeetingCalendar" component={MeetingCalendarScreen} />
      <Stack.Screen name="AdminMeetings" component={AdminMeetingsScreen} />
      <Stack.Screen name="ScheduleMeeting" component={ScheduleMeetingScreen} />
      <Stack.Screen name="EditMeeting" component={ScheduleMeetingScreen} />
      <Stack.Screen name="MeetingDetails" component={MeetingDetailsScreen} />
      <Stack.Screen name="MeetingReport" component={MeetingReportScreen} />
      <Stack.Screen name="AddEmployee" component={AddEmployeeScreen} />
      <Stack.Screen name="EmployeeDetails" component={EmployeeDetailsScreen} />
      <Stack.Screen
        name="EmployeePerformance"
        component={EmployeePerformanceScreen}
      />
      <Stack.Screen name="TeamList" component={TeamListScreen} />
      <Stack.Screen name="TeamDetails" component={TeamDetailsScreen} />
      <Stack.Screen name="CreateTeam" component={TeamFormScreen} />
      <Stack.Screen name="EditTeam" component={TeamFormScreen} />
      <Stack.Screen name="TeamHistory" component={TeamHistoryScreen} />
      <Stack.Screen name="CallEmployee" component={CallEmployeeScreen} />
      <Stack.Screen
        name="NotificationCenter"
        component={AdminNotificationCenter}
      />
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
        name="AdminOrgAnalytics"
        component={AdminOrgAnalyticsScreen}
      />
      <Stack.Screen
        name="AdminOrgMonthlyReport"
        component={AdminOrgMonthlyReportScreen}
      />
      <Stack.Screen
        name="AdminAvailability"
        component={AdminAvailabilityScreen}
      />
      <Stack.Screen
        name="AdminEmployeeAvailability"
        component={AdminEmployeeAvailabilityScreen}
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
