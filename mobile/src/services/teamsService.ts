import { apiClient } from './apiClient';
import {
  EmployeePrimaryTeamSummary,
  EmployeeTeamHistoryStint,
  EmployeeTeamMembershipItem,
  OrganizationTeamListItem,
  TeamDetailResponse,
  TeamMemberItem,
  TeamMembershipEventItem,
  TeamStatus,
} from '../types/domain';

export interface ListTeamsParams {
  search?: string;
  status?: 'ACTIVE' | 'INACTIVE' | 'ALL';
  page?: number;
  limit?: number;
}

export interface CreateTeamPayload {
  name: string;
  description?: string | null;
  memberIds?: string[];
  leadEmployeeId?: string | null;
}

export interface UpdateTeamPayload {
  name?: string;
  description?: string | null;
}

export interface EmployeeTeamsResponse {
  employeeId: string;
  primaryTeam: EmployeePrimaryTeamSummary | null;
  teams: EmployeeTeamMembershipItem[];
}

export async function listAdminTeams(params: ListTeamsParams = {}) {
  const res = await apiClient.get<{
    success: boolean;
    data: { teams: OrganizationTeamListItem[] };
    meta?: { page: number; limit: number; total: number; hasMore: boolean };
  }>('/admin/teams', { params });
  return {
    teams: res.data.data.teams,
    meta: res.data.meta,
  };
}

export async function createAdminTeam(payload: CreateTeamPayload) {
  const res = await apiClient.post<{
    success: boolean;
    data: TeamDetailResponse;
  }>('/admin/teams', payload);
  return res.data.data;
}

export async function getAdminTeamDetails(teamId: string) {
  const res = await apiClient.get<{
    success: boolean;
    data: TeamDetailResponse;
  }>(`/admin/teams/${teamId}`);
  return res.data.data;
}

export async function updateAdminTeam(teamId: string, payload: UpdateTeamPayload) {
  const res = await apiClient.patch<{
    success: boolean;
    data: TeamDetailResponse;
  }>(`/admin/teams/${teamId}`, payload);
  return res.data.data;
}

export async function updateAdminTeamStatus(teamId: string, status: TeamStatus) {
  const res = await apiClient.patch<{
    success: boolean;
    data: TeamDetailResponse;
  }>(`/admin/teams/${teamId}/status`, { status });
  return res.data.data;
}

export async function listAdminTeamMembers(
  teamId: string,
  includeInactive = false,
) {
  const res = await apiClient.get<{
    success: boolean;
    data: {
      team: {
        id: string;
        name: string;
        status: TeamStatus;
        leadEmployeeId: string | null;
      };
      members: TeamMemberItem[];
    };
  }>(`/admin/teams/${teamId}/members`, {
    params: includeInactive ? { includeInactive: 'true' } : undefined,
  });
  return res.data.data;
}

export async function addAdminTeamMembers(
  teamId: string,
  payload: { employeeIds?: string[]; employeeId?: string; makePrimary?: boolean },
) {
  const res = await apiClient.post<{
    success: boolean;
    data: TeamDetailResponse;
  }>(`/admin/teams/${teamId}/members`, payload);
  return res.data.data;
}

export async function removeAdminTeamMember(teamId: string, employeeId: string) {
  const res = await apiClient.delete<{
    success: boolean;
    data: TeamDetailResponse;
  }>(`/admin/teams/${teamId}/members/${employeeId}`);
  return res.data.data;
}

export async function assignAdminTeamLead(
  teamId: string,
  leadEmployeeId: string | null,
) {
  const res = await apiClient.patch<{
    success: boolean;
    data: TeamDetailResponse;
  }>(`/admin/teams/${teamId}/lead`, { leadEmployeeId });
  return res.data.data;
}

export async function getAdminTeamHistory(
  teamId: string,
  params: { page?: number; limit?: number } = {},
) {
  const res = await apiClient.get<{
    success: boolean;
    data: {
      team: { id: string; name: string };
      events: TeamMembershipEventItem[];
    };
    meta?: { page: number; limit: number; total: number; hasMore: boolean };
  }>(`/admin/teams/${teamId}/history`, { params });
  return {
    team: res.data.data.team,
    events: res.data.data.events,
    meta: res.data.meta,
  };
}

export async function getAdminEmployeeTeams(employeeId: string) {
  const res = await apiClient.get<{
    success: boolean;
    data: EmployeeTeamsResponse;
  }>(`/admin/employees/${employeeId}/teams`);
  return res.data.data;
}

export async function getAdminEmployeeTeamHistory(
  employeeId: string,
  params: { page?: number; limit?: number } = {},
) {
  const res = await apiClient.get<{
    success: boolean;
    data: {
      employee: { id: string; fullName: string };
      stints: EmployeeTeamHistoryStint[];
      events: TeamMembershipEventItem[];
    };
    meta?: { page: number; limit: number; total: number; hasMore: boolean };
  }>(`/admin/employees/${employeeId}/team-history`, { params });
  return {
    employee: res.data.data.employee,
    stints: res.data.data.stints,
    events: res.data.data.events,
    meta: res.data.meta,
  };
}

export async function setAdminEmployeePrimaryTeam(
  employeeId: string,
  teamId: string | null,
) {
  const res = await apiClient.put<{
    success: boolean;
    data: EmployeeTeamsResponse;
  }>(`/admin/employees/${employeeId}/primary-team`, { teamId });
  return res.data.data;
}

export async function getEmployeeMyTeams() {
  const res = await apiClient.get<{
    success: boolean;
    data: EmployeeTeamsResponse;
  }>('/employee/teams');
  return res.data.data;
}
