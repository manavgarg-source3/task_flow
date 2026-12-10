import {
  AdminAvailabilityListResponse,
  AdminEmployeeAvailabilityDetailResponse,
  AvailabilityStatus,
  BackToWorkResponse,
  BreakHistoryItem,
  BreakType,
  ConnectionPresenceStatus,
  MyAvailabilityResponse,
} from '../types/domain';
import { apiClient, normalizeApiError } from './apiClient';

export const BREAK_TYPE_OPTIONS: Array<{ value: BreakType; label: string }> = [
  { value: 'LUNCH', label: 'Lunch Break' },
  { value: 'TEA_BREAK', label: 'Tea / Coffee Break' },
  { value: 'PERSONAL', label: 'Personal Break' },
  { value: 'OTHER', label: 'Other' },
];

export function getBreakTypeLabel(breakType?: BreakType | null): string {
  const match = BREAK_TYPE_OPTIONS.find(opt => opt.value === breakType);
  return match?.label ?? 'Other';
}

export interface StartBreakPayload {
  breakType: BreakType;
  expectedReturnAt?: string | null;
}

export interface BreakHistoryParams {
  page?: number;
  limit?: number;
  breakType?: BreakType;
  from?: string;
  to?: string;
}

export interface AdminAvailabilityParams {
  status?: AvailabilityStatus;
  presence?: ConnectionPresenceStatus;
  teamId?: string;
  search?: string;
  includeInactive?: boolean;
}

export async function fetchMyAvailability(): Promise<MyAvailabilityResponse> {
  try {
    const res = await apiClient.get<{
      success: boolean;
      data: MyAvailabilityResponse;
    }>('/availability/me');
    return res.data.data;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function markMyAvailabilityAvailable(): Promise<MyAvailabilityResponse> {
  try {
    const res = await apiClient.post<{
      success: boolean;
      data: MyAvailabilityResponse;
    }>('/availability/me/available');
    return res.data.data;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function goOnline(): Promise<
  MyAvailabilityResponse & { reconciled?: boolean }
> {
  try {
    const res = await apiClient.post<{
      success: boolean;
      data: MyAvailabilityResponse & { reconciled?: boolean };
    }>('/availability/me/presence/online');
    return res.data.data;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function goOffline(): Promise<
  MyAvailabilityResponse & { changed?: boolean }
> {
  try {
    const res = await apiClient.post<{
      success: boolean;
      data: MyAvailabilityResponse & { changed?: boolean };
    }>('/availability/me/presence/offline');
    return res.data.data;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function sendPresenceHeartbeatRest(): Promise<
  MyAvailabilityResponse & { active?: boolean }
> {
  try {
    const res = await apiClient.post<{
      success: boolean;
      data: MyAvailabilityResponse & { active?: boolean };
    }>('/availability/me/presence/heartbeat');
    return res.data.data;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function startMyBreak(
  payload: StartBreakPayload,
): Promise<MyAvailabilityResponse> {
  try {
    const res = await apiClient.post<{
      success: boolean;
      data: MyAvailabilityResponse;
    }>('/availability/me/breaks', payload);
    return res.data.data;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function returnFromBreak(): Promise<BackToWorkResponse> {
  try {
    const res = await apiClient.post<{
      success: boolean;
      data: BackToWorkResponse;
    }>('/availability/me/back-to-work');
    return res.data.data;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function fetchMyBreakHistory(
  params: BreakHistoryParams = {},
): Promise<{
  breaks: BreakHistoryItem[];
  meta?: { page: number; limit: number; total: number; hasMore: boolean };
}> {
  try {
    const res = await apiClient.get<{
      success: boolean;
      data: { breaks: BreakHistoryItem[] };
      meta?: { page: number; limit: number; total: number; hasMore: boolean };
    }>('/availability/me/history', { params });
    return {
      breaks: res.data.data.breaks,
      meta: res.data.meta,
    };
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function fetchAdminAvailabilityList(
  params: AdminAvailabilityParams = {},
): Promise<AdminAvailabilityListResponse> {
  try {
    const queryParams = {
      ...params,
      includeInactive: params.includeInactive ? 'true' : undefined,
    };
    const res = await apiClient.get<{
      success: boolean;
      data: AdminAvailabilityListResponse;
    }>('/admin/availability', { params: queryParams });
    return res.data.data;
  } catch (err) {
    throw normalizeApiError(err);
  }
}

export async function fetchAdminEmployeeAvailabilityDetail(
  employeeId: string,
  params: BreakHistoryParams = {},
): Promise<AdminEmployeeAvailabilityDetailResponse> {
  try {
    const res = await apiClient.get<{
      success: boolean;
      data: AdminEmployeeAvailabilityDetailResponse;
    }>(`/admin/availability/${employeeId}`, { params });
    return res.data.data;
  } catch (err) {
    throw normalizeApiError(err);
  }
}
