jest.mock('react-native-keychain', () => ({
  ACCESSIBLE: { WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WhenUnlockedThisDeviceOnly' },
  setGenericPassword: jest.fn(async () => true),
  getGenericPassword: jest.fn(async () => false),
  resetGenericPassword: jest.fn(async () => true),
}));

import { apiClient } from '../src/services/apiClient';
import { getAdminActivity, getAdminDashboard } from '../src/services/tasksService';

describe('Admin Dashboard & Activity Backend-Mobile Contract Regression', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('normalizes /admin/activity payload ({ activities }) into AdminDashboard & ActivityHistory items', async () => {
    jest.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          activities: [
            {
              id: 'act-1',
              type: 'WORK_SUBMITTED',
              summary: 'submitted work for review',
              createdAt: '2026-12-21T10:30:00.000Z',
              actor: { id: 'emp-1', fullName: 'Priya Nair', role: 'EMPLOYEE' },
              task: { id: 'task-1', title: 'Security Audit', status: 'SUBMITTED' },
            },
          ],
        },
        meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
      },
    } as any);

    const res = await getAdminActivity(1, 20);
    expect(res.items).toHaveLength(1);
    expect(res.items[0]).toMatchObject({
      id: 'act-1',
      actorName: 'Priya Nair',
      taskId: 'task-1',
      taskTitle: 'Security Audit',
      status: 'SUBMITTED',
      summary: 'submitted work for review',
    });
    expect(typeof res.items[0].timestampLabel).toBe('string');
    expect(res.items[0].timestampLabel.length).toBeGreaterThan(0);
  });

  it('preserves nested metrics object returned by /admin/dashboard', async () => {
    jest.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          metrics: {
            totalEmployees: 8,
            totalTasks: 17,
            completed: 4,
            inProgress: 3,
            notStarted: 8,
            awaitingApproval: 2,
            overdue: 5,
          },
          recentActivities: [],
        },
      },
    } as any);

    const dash = await getAdminDashboard();
    expect((dash as { metrics?: Record<string, number> }).metrics?.completed).toBe(4);
    expect((dash as { metrics?: Record<string, number> }).metrics?.overdue).toBe(5);
  });
});
