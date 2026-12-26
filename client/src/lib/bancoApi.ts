import { api } from '../wstyle/agenda/api';

/* Cliente HTTP del Banco de proyectos (SPEC-75). Reutiliza `api` de la agenda: misma base
   (VITE_API_URL), cookie de sesión httpOnly y errores como ApiError con el código del server.
   Los posts vienen de Mongo: el repo y el video completo NUNCA están en este bundle ni en las
   respuestas públicas; solo en GET /api/banco/posts/:slug/private (suscripción activa). */
export { ApiError, API_BASE } from '../wstyle/agenda/api';

export type BancoStatus = 'none' | 'pending' | 'active' | 'inactive';
export type GithubState = 'none' | 'invited' | 'removed' | 'error';
export type GithubInfo = { state: GithubState; repos: { repo: string; result: string }[]; error?: string | null };

export type BancoSubscription = {
  status: BancoStatus;
  source?: 'mp' | 'admin';
  githubUsername: string | null;
  github: GithubInfo;
  activeSince: string | null;
  inactiveSince?: string | null;
};

export type PaymentsInfo = { provider: string; configured: boolean; mode: string | null };
export type BancoMe = { subscription: BancoSubscription; price: number; payments: PaymentsInfo; isAdmin?: boolean };
export type BancoConfig = { price: number; currency: 'CLP'; payments: PaymentsInfo };
export type BancoUser = { id: string; name: string; email: string | null; roles: string[]; audiences: string[] };
export type AdminSubscriber = BancoSubscription & { id: string; email: string | null; name: string; createdAt: string };

export type Persona = { rol: string; uso: string };
export type PostResumen = {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  cover: string;
  publishedAt: string | null;
  author: { name: string; site: string };
  excerpt: string;
  readingMinutes: number;
};
export type PostPublico = PostResumen & {
  html: string;
  personas: Persona[];
  demoUrl: string | null;
  reelUrl: string | null;
  reelPoster: string | null;
  hasRepo: boolean;
  hasFullVideo: boolean;
};
export type PostPrivado = {
  slug: string;
  repo: string | null;
  repoUrl: string | null;
  fullVideo: { provider: 'youtube'; embedUrl: string } | null;
  github: GithubInfo;
  githubUsername: string | null;
};
export type PostAdmin = {
  id: string;
  slug: string;
  title: string;
  subtitle?: string;
  cover?: string;
  body?: string;
  personas?: Persona[];
  demoUrl?: string;
  repo?: string;
  reelUrl?: string;
  reelPoster?: string;
  fullVideoUrl?: string;
  published?: boolean;
  order?: number;
  publishedAt?: string | null;
};
export type PostInput = Omit<PostAdmin, 'id' | 'publishedAt'>;

const enc = encodeURIComponent;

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
  subscribe: (githubUsername: string) => api<{ checkoutUrl: string; mode: string | null }>('/api/banco/subscribe', { method: 'POST', body: { githubUsername } }),

  posts: () => api<{ posts: PostResumen[] }>('/api/banco/posts'),
  post: (slug: string) => api<{ post: PostPublico }>(`/api/banco/posts/${enc(slug)}`),
  postPrivate: (slug: string) => api<PostPrivado>(`/api/banco/posts/${enc(slug)}/private`),

  adminList: () => api<{ subscribers: AdminSubscriber[] }>('/api/banco/admin/subscribers'),
  adminGrant: (id: string, repo?: string) =>
    api<{ subscriber: BancoSubscription }>(`/api/banco/admin/subscribers/${enc(id)}/grant`, { method: 'POST', body: repo ? { repo } : {} }),
  adminRevoke: (id: string, repo?: string) =>
    api<{ subscriber: BancoSubscription }>(`/api/banco/admin/subscribers/${enc(id)}/revoke`, { method: 'POST', body: repo ? { repo } : {} }),
  adminSync: () => api<{ synced: number }>('/api/banco/admin/sync-access', { method: 'POST' }),
  adminPosts: () => api<{ posts: PostAdmin[] }>('/api/banco/admin/posts'),
  adminCreatePost: (body: PostInput) => api<{ post: PostAdmin }>('/api/banco/admin/posts', { method: 'POST', body }),
  adminUpdatePost: (id: string, body: Partial<PostInput>) => api<{ post: PostAdmin }>(`/api/banco/admin/posts/${enc(id)}`, { method: 'PUT', body }),
  adminDeletePost: (id: string) => api<{ ok: true }>(`/api/banco/admin/posts/${enc(id)}`, { method: 'DELETE' }),
  adminPreview: (body: string) => api<{ html: string }>('/api/banco/admin/preview', { method: 'POST', body: { body } }),
};

/** Precio en CLP con punto de miles ($17.990). */
export const clp = (n: number) => `$${Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;

/** Fecha corta («25 dic 2026» / «Dec 25, 2026»). */
export const fechaCorta = (iso: string | null, esp: boolean) =>
  iso ? new Date(iso).toLocaleDateString(esp ? 'es-CL' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
