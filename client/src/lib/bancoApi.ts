import { api } from '../wstyle/agenda/api';

/* Cliente HTTP del Banco de proyectos (SPEC-75). Reutiliza `api` de la agenda: misma base
   (VITE_API_URL), cookie de sesión httpOnly y errores como ApiError con el código del server. */
export { ApiError, API_BASE } from '../wstyle/agenda/api';

export type BancoStatus = 'none' | 'pending' | 'active' | 'inactive';
export type GithubState = 'none' | 'invited' | 'removed' | 'error';

export type BancoSubscription = {
  status: BancoStatus;
  source?: 'mp' | 'admin';
  githubUsername: string | null;
  github: { state: GithubState; repos: { repo: string; result: string }[]; error?: string | null };
  activeSince: string | null;
  inactiveSince?: string | null;
};

export type BancoMe = { subscription: BancoSubscription; price: number; mpConfigured: boolean; mpMode: string | null };
export type BancoRepo = { slug: string; name: string; repo: string; repoUrl: string };
export type BancoProjects = { projects: BancoRepo[]; github: BancoSubscription['github']; githubUsername: string | null };
export type BancoConfig = { price: number; currency: 'CLP'; mpConfigured: boolean; mpMode: string | null };
export type BancoUser = { id: string; name: string; email: string | null; roles: string[]; audiences: string[] };
export type AdminSubscriber = BancoSubscription & { id: string; email: string | null; name: string; createdAt: string };

export const bancoApi = {
  config: () => api<BancoConfig>('/api/banco/config'),
  authConfig: () => api<{ google: boolean; facebook: boolean }>('/api/auth/config'),
  me: () => api<BancoMe>('/api/banco/me'),
  user: () => api<{ user: BancoUser }>('/api/auth/me'),
  login: (email: string, password: string) => api<{ user: BancoUser }>('/api/auth/login', { method: 'POST', body: { email, password, audience: 'ricorp' } }),
  register: (name: string, email: string, password: string) =>
    api<{ user: BancoUser }>('/api/auth/register', { method: 'POST', body: { name, email, password, audience: 'ricorp' } }),
  logout: () => api<{ ok: true }>('/api/auth/logout', { method: 'POST' }),
  setGithub: (githubUsername: string) => api<{ subscription: BancoSubscription }>('/api/banco/me/github', { method: 'PUT', body: { githubUsername } }),
  subscribe: (githubUsername: string) => api<{ initPoint: string; mode: string | null }>('/api/banco/subscribe', { method: 'POST', body: { githubUsername } }),
  projects: () => api<BancoProjects>('/api/banco/projects'),
  adminList: () => api<{ subscribers: AdminSubscriber[] }>('/api/banco/admin/subscribers'),
  adminGrant: (id: string) => api<{ subscriber: BancoSubscription }>(`/api/banco/admin/subscribers/${encodeURIComponent(id)}/grant`, { method: 'POST' }),
  adminRevoke: (id: string) => api<{ subscriber: BancoSubscription }>(`/api/banco/admin/subscribers/${encodeURIComponent(id)}/revoke`, { method: 'POST' }),
};

/** Precio en CLP con punto de miles ($17.990). */
export const clp = (n: number) => `$${Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
