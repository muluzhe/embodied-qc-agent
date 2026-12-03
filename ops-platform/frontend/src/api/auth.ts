import client from './client';

const TOKEN_KEY = 'ops_auth_token';
const USERNAME_KEY = 'ops_auth_username';
const ROLE_KEY = 'ops_auth_role';
const LEVEL_KEY = 'ops_auth_level';
const DISPLAY_KEY = 'ops_auth_display';

export interface LoginResponse {
  token: string;
  username: string;
  role: string;
  level: number;
  display_name?: string;
}

export async function login(username: string, password: string): Promise<LoginResponse> {
  const resp = await client.post<LoginResponse>('/auth/login', { username, password });
  sessionStorage.setItem(TOKEN_KEY, resp.data.token);
  sessionStorage.setItem(USERNAME_KEY, resp.data.username);
  sessionStorage.setItem(ROLE_KEY, resp.data.role || 'user');
  sessionStorage.setItem(LEVEL_KEY, String(resp.data.level || 3));
  sessionStorage.setItem(DISPLAY_KEY, resp.data.display_name || resp.data.username);
  return resp.data;
}

export function logout(): void {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(USERNAME_KEY);
  sessionStorage.removeItem(ROLE_KEY);
  sessionStorage.removeItem(LEVEL_KEY);
  sessionStorage.removeItem(DISPLAY_KEY);
}

export function isAuthenticated(): boolean {
  return !!sessionStorage.getItem(TOKEN_KEY);
}

export function getUsername(): string {
  return sessionStorage.getItem(USERNAME_KEY) ?? '';
}

export function getRole(): string {
  return sessionStorage.getItem(ROLE_KEY) ?? 'user';
}

export function getLevel(): number {
  return Number(sessionStorage.getItem(LEVEL_KEY) ?? '3');
}

export function getDisplayName(): string {
  return sessionStorage.getItem(DISPLAY_KEY) ?? getUsername();
}

export function isAdmin(): boolean {
  return getRole() === 'admin';
}

export async function fetchMe(): Promise<any> {
  const resp = await client.get('/auth/me');
  return resp.data;
}

export async function fetchPermissions(): Promise<any> {
  const resp = await client.get('/auth/permissions');
  return resp.data;
}

export async function checkPerm(perm: string): Promise<{ perm: string; result: string; allowed: boolean }> {
  const resp = await client.get('/auth/check', { params: { perm } });
  return resp.data;
}

/** 按当前登录用户的 role/level 判定是否具备某权限点（异步，失败时视为无权限）。 */
export async function can(perm: string): Promise<boolean> {
  try {
    const r = await checkPerm(perm);
    return !!r.allowed;
  } catch {
    return false;
  }
}

export async function fetchUsers(): Promise<any[]> {
  const resp = await client.get('/auth/users');
  return resp.data.users;
}

export async function createUser(data: { username: string; password: string; role: string; level: number }): Promise<any> {
  const resp = await client.post('/auth/users', data);
  return resp.data;
}

export async function updateUser(uid: number, data: { role?: string; level?: number; status?: string }): Promise<any> {
  const resp = await client.put(`/auth/users/${uid}`, data);
  return resp.data;
}

export async function resetPassword(uid: number, password: string): Promise<any> {
  const resp = await client.post(`/auth/users/${uid}/reset`, { password });
  return resp.data;
}

export async function fetchPendingApprovals(): Promise<any[]> {
  const resp = await client.get('/approval/pending');
  return resp.data.items;
}

export async function handleApproval(aid: number, action: 'approve' | 'reject', comment: string = ''): Promise<any> {
  const resp = await client.post(`/approval/${aid}/handle`, { action, comment });
  return resp.data;
}

export async function fetchAuditLogs(limit: number = 100): Promise<any[]> {
  const resp = await client.get('/audit/logs', { params: { limit } });
  return resp.data.logs;
}
