import { apiClient } from './apiClient';
import { EmployeeRecord } from '../types/domain';

export interface ListEmployeesParams {
  search?: string;
  status?: 'active' | 'deactivated' | 'all';
  isActive?: boolean;
  page?: number;
  limit?: number;
}

export interface CreateEmployeeInput {
  fullName: string;
  email: string;
  phone?: string;
  jobTitle?: string;
  initialPassword: string;
  teamIds?: string[];
  primaryTeamId?: string | null;
}

export interface UpdateEmployeeInput {
  fullName?: string;
  jobTitle?: string;
}

export async function listEmployees(params: ListEmployeesParams = {}) {
  const res = await apiClient.get<{
    success: boolean;
    data: { employees: EmployeeRecord[] };
    meta?: { page: number; limit: number; total: number; totalPages: number };
  }>('/admin/employees', { params });
  return {
    employees: res.data.data.employees,
    meta: res.data.meta,
  };
}

export async function getEmployeeDetails(employeeId: string) {
  const res = await apiClient.get<{
    success: boolean;
    data: { employee: EmployeeRecord };
  }>(`/admin/employees/${employeeId}`);
  return res.data.data.employee;
}

export async function createEmployee(input: CreateEmployeeInput) {
  const res = await apiClient.post<{
    success: boolean;
    data: { employee: EmployeeRecord };
  }>('/admin/employees', input);
  return res.data.data.employee;
}

export async function updateEmployee(employeeId: string, input: UpdateEmployeeInput) {
  const res = await apiClient.patch<{
    success: boolean;
    data: { employee: EmployeeRecord };
  }>(`/admin/employees/${employeeId}`, input);
  return res.data.data.employee;
}

export async function activateEmployee(employeeId: string) {
  const res = await apiClient.patch<{
    success: boolean;
    data: { employee: EmployeeRecord };
  }>(`/admin/employees/${employeeId}/status`, { isActive: true });
  return res.data.data.employee;
}

export async function deactivateEmployee(employeeId: string) {
  const res = await apiClient.patch<{
    success: boolean;
    data: { employee: EmployeeRecord };
  }>(`/admin/employees/${employeeId}/status`, { isActive: false });
  return res.data.data.employee;
}

export async function getEmployeePerformance(employeeId: string) {
  const res = await apiClient.get<{
    success: boolean;
    data: Record<string, unknown>;
  }>(`/admin/employees/${employeeId}/performance`);
  return res.data.data;
}
