import { TaskStatus } from '../../types/domain';

export type AuthStackParamList = {
  Login: undefined;
  ForgotPassword: { prefillEmail?: string } | undefined;
  ResetPassword: { email: string };
};

export type AdminTabParamList = {
  Overview: undefined;
  Tasks: { initialFilter?: 'ALL' | 'SUBMITTED' | 'OVERDUE' | 'IN_PROGRESS' | 'NOT_STARTED' | 'APPROVED' | 'REJECTED' | 'CANCELLED' } | undefined;
  Employees: undefined;
  Activity: undefined;
  Profile: undefined;
};

export type AdminStackParamList = {
  AdminTabs: undefined;
  CreateTask: { preselectedEmployeeId?: string; preselectedTeamId?: string } | undefined;
  EditTask: { taskId: string };
  AdminTaskDetails: { taskId: string };
  AssignmentGroupDetails: { groupId: string };
  SubmissionReview: { taskId: string };
  MeetingCalendar: { initialDate?: string } | undefined;
  AdminMeetings: undefined;
  ScheduleMeeting: { initialDate?: string } | undefined;
  EditMeeting: { meetingId: string };
  MeetingDetails: { meetingId: string };
  MeetingReport: { meetingId: string };
  AddEmployee: undefined;
  EmployeeDetails: { employeeId: string };
  EmployeePerformance: { employeeId: string };
  TeamList: undefined;
  TeamDetails: { teamId: string };
  CreateTeam: undefined;
  EditTeam: { teamId: string };
  TeamHistory: { teamId?: string; employeeId?: string; title?: string };
  AdminAvailability: undefined;
  AdminEmployeeAvailability: { employeeId: string };
  CallEmployee: { preselectedEmployeeId?: string } | undefined;
  NotificationCenter: undefined;
  PersonalProductivity: undefined;
  MyDay: undefined;
  PersonalTaskList: { initialView?: import('../../services/personalTasksService').PersonalTaskViewFilter } | undefined;
  PersonalTaskForm: { taskId?: string; recurrenceOnly?: boolean } | undefined;
  PersonalTaskDetails: { taskId: string };
  PersonalOccurrenceDetails: { occurrenceId: string };
  PersonalCategories: undefined;
  PersonalAnalytics: undefined;
  PersonalMonthlyReport: undefined;
  AdminOrgAnalytics: undefined;
  AdminOrgMonthlyReport: undefined;
  ChatInbox: { initialFilter?: 'ALL' | 'UNREAD' | 'DIRECT' | 'TASK' } | undefined;
  DirectChat: {
    conversationId?: string;
    recipientId?: string;
    recipientName?: string;
    highlightMessageId?: string;
  };
  TaskDiscussion: {
    taskId?: string;
    assignmentGroupId?: string;
    conversationId?: string;
    title?: string;
    highlightMessageId?: string;
  };
  ChatSearch: {
    conversationId?: string;
    conversationTitle?: string;
  } | undefined;
  ChatPlaceholder: import('../../features/chat/screens/ChatPlaceholderScreen').ChatPlaceholderRouteParams;
  VoiceNotesLibrary: undefined;
  VoiceRecorder: { localDraftId?: string } | undefined;
  VoiceNoteDetails: { voiceNoteId: string };
  Settings: undefined;
  ChangePassword: undefined;
};

export type EmployeeTabParamList = {
  Home: undefined;
  MyTasks: { initialFilter?: 'TODAY' | 'UPCOMING' | 'PREVIOUS' | 'OVERDUE' | 'ALL' } | undefined;
  Notifications: undefined;
  Profile: undefined;
};

export type EmployeeStackParamList = {
  EmployeeTabs: undefined;
  EmployeeTaskDetails: { taskId: string };
  ProgressUpdate: { taskId: string };
  WorkSubmission: { taskId: string };
  SubmissionHistory: undefined;
  RejectedTasks: undefined;
  BuzzerCall: { buzzerId?: string } | undefined;
  PersonalProductivity: undefined;
  MyDay: undefined;
  PersonalTaskList: { initialView?: import('../../services/personalTasksService').PersonalTaskViewFilter } | undefined;
  PersonalTaskForm: { taskId?: string; recurrenceOnly?: boolean } | undefined;
  PersonalTaskDetails: { taskId: string };
  PersonalOccurrenceDetails: { occurrenceId: string };
  PersonalCategories: undefined;
  PersonalAnalytics: undefined;
  PersonalMonthlyReport: undefined;
  EmployeeOrgAnalytics: undefined;
  EmployeeBreakHistory: undefined;
  MyTeams: undefined;
  MeetingCalendar: { initialDate?: string } | undefined;
  EmployeeMeetings: undefined;
  MeetingDetails: { meetingId: string };
  MeetingSubmissionForm: {
    meetingId: string;
    submissionId?: string;
    initialSubmission?: import('../../types/domain').MeetingSubmissionItem;
  };
  MyMeetingSubmissions: { meetingId: string };
  ChatInbox: { initialFilter?: 'ALL' | 'UNREAD' | 'DIRECT' | 'TASK' } | undefined;
  DirectChat: {
    conversationId?: string;
    recipientId?: string;
    recipientName?: string;
    highlightMessageId?: string;
  };
  TaskDiscussion: {
    taskId?: string;
    assignmentGroupId?: string;
    conversationId?: string;
    title?: string;
    highlightMessageId?: string;
  };
  ChatSearch: {
    conversationId?: string;
    conversationTitle?: string;
  } | undefined;
  ChatPlaceholder: import('../../features/chat/screens/ChatPlaceholderScreen').ChatPlaceholderRouteParams;
  VoiceNotesLibrary: undefined;
  VoiceRecorder: { localDraftId?: string } | undefined;
  VoiceNoteDetails: { voiceNoteId: string };
  Settings: undefined;
  ChangePassword: undefined;
};

export type AdminTaskFilterKey =
  | 'ALL'
  | 'SUBMITTED'
  | 'OVERDUE'
  | TaskStatus;
