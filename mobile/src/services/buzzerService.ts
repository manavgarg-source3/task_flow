import { apiClient } from './apiClient';
import { BuzzerCallRecord, BuzzerPace, BuzzerStatus } from '../types/domain';

export interface CreateBuzzerCallInput {
  recipientId: string;
  message?: string;
  pace?: BuzzerPace;
  clientRequestId?: string;
}

export interface ListBuzzerCallsParams {
  page?: number;
  limit?: number;
  status?: BuzzerStatus;
}

export async function createBuzzerCall(
  input: CreateBuzzerCallInput,
): Promise<BuzzerCallRecord> {
  const res = await apiClient.post<{
    success: boolean;
    data: { buzzerCall: BuzzerCallRecord };
  }>('/buzzer-calls', input);
  return res.data.data.buzzerCall;
}

export async function listSentBuzzerCalls(
  params: ListBuzzerCallsParams = {},
): Promise<{
  buzzerCalls: BuzzerCallRecord[];
  meta?: { page: number; limit: number; total: number; hasMore: boolean };
}> {
  const res = await apiClient.get<{
    success: boolean;
    data: { buzzerCalls: BuzzerCallRecord[] };
    meta?: { page: number; limit: number; total: number; hasMore: boolean };
  }>('/buzzer-calls/sent', { params });
  return {
    buzzerCalls: res.data.data.buzzerCalls,
    meta: res.data.meta,
  };
}

export async function listReceivedBuzzerCalls(
  params: ListBuzzerCallsParams = {},
): Promise<{
  buzzerCalls: BuzzerCallRecord[];
  meta?: { page: number; limit: number; total: number; hasMore: boolean };
}> {
  const res = await apiClient.get<{
    success: boolean;
    data: { buzzerCalls: BuzzerCallRecord[] };
    meta?: { page: number; limit: number; total: number; hasMore: boolean };
  }>('/buzzer-calls/received', { params });
  return {
    buzzerCalls: res.data.data.buzzerCalls,
    meta: res.data.meta,
  };
}

export async function getBuzzerCallById(id: string): Promise<BuzzerCallRecord> {
  const res = await apiClient.get<{
    success: boolean;
    data: { buzzerCall: BuzzerCallRecord };
  }>(`/buzzer-calls/${id}`);
  return res.data.data.buzzerCall;
}

export async function acknowledgeBuzzerCall(
  id: string,
): Promise<BuzzerCallRecord> {
  const res = await apiClient.post<{
    success: boolean;
    data: { buzzerCall: BuzzerCallRecord };
  }>(`/buzzer-calls/${id}/acknowledge`);
  return res.data.data.buzzerCall;
}

export async function cancelBuzzerCall(id: string): Promise<BuzzerCallRecord> {
  const res = await apiClient.post<{
    success: boolean;
    data: { buzzerCall: BuzzerCallRecord };
  }>(`/buzzer-calls/${id}/cancel`);
  return res.data.data.buzzerCall;
}
