/* Acceso a los repos privados del Banco de proyectos (SPEC-75). Solo HTTP contra la API REST de
   GitHub: invitar a un usuario como colaborador de SOLO LECTURA (`pull`) y quitarlo.

   - `fetchImpl` se inyecta: los tests simulan el BORDE HTTP de GitHub (nunca la BD).
   - RN-05: el token (GITHUB_BANCO_TOKEN, de bruser33) solo viaja en el header Authorization.
     Nunca se loguea ni entra en los mensajes de error: los errores llevan solo el status HTTP
     y el mensaje público de GitHub.
   - `baseUrl` (env GITHUB_API_BASE) existe solo para apuntar a un doble local en pruebas
     manuales; en producción es https://api.github.com. */

export const GITHUB_API = 'https://api.github.com';

/* Reglas de GitHub para un login: 1–39 caracteres, alfanumérico o guion, sin guion al inicio
   ni al final ni dos seguidos. */
export const isGithubUsername = (s) => typeof s === 'string' && /^(?!-)(?!.*--)[A-Za-z0-9-]{1,39}(?<!-)$/.test(s);

/* 'owner/repo' bien formado (lo que viene de BANCO_REPOS). */
export const isRepoSlug = (s) => typeof s === 'string' && /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(s);

export class GithubError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
    this.code = 'github_error';
  }
}

export function createGithubAccess({ token, fetchImpl = fetch, baseUrl = GITHUB_API, timeoutMs = 10_000 }) {
  const base = String(baseUrl || GITHUB_API).replace(/\/$/, '');

  async function call(method, path, body) {
    if (!token) throw new GithubError(503, 'GitHub no está configurado');
    const headers = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'ricorp-banco',
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await fetchImpl(base + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      throw new GithubError(0, `GitHub no respondió (${err?.name === 'TimeoutError' ? 'timeout' : 'red'})`);
    }
    let data = null;
    if (res.status !== 204) {
      try {
        data = await res.json();
      } catch {
        data = null;
      }
    }
    return { status: res.status, ok: res.ok, data };
  }

  const repoPath = (repo) => {
    if (!isRepoSlug(repo)) throw new GithubError(400, `Repo inválido: ${String(repo).slice(0, 60)}`);
    const [owner, name] = repo.split('/');
    return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  };

  const fail = (r, what) => {
    const detail = String(r.data?.message || `HTTP ${r.status}`).slice(0, 160);
    return new GithubError(r.status, `${what}: ${detail}`);
  };

  /* Invita como colaborador de solo lectura. 201 = invitación creada, 204 = ya era colaborador. */
  async function invite(repo, username) {
    if (!isGithubUsername(username)) throw new GithubError(400, 'Usuario de GitHub inválido');
    const r = await call('PUT', `${repoPath(repo)}/collaborators/${encodeURIComponent(username)}`, { permission: 'pull' });
    if (r.status === 201) return 'invited';
    if (r.status === 204) return 'member';
    throw fail(r, `invitar en ${repo}`);
  }

  /* Quita la colaboración y, si la invitación seguía pendiente, la anula. */
  async function remove(repo, username) {
    if (!isGithubUsername(username)) throw new GithubError(400, 'Usuario de GitHub inválido');
    const path = repoPath(repo);
    const del = await call('DELETE', `${path}/collaborators/${encodeURIComponent(username)}`);
    if (!del.ok && del.status !== 404) throw fail(del, `quitar en ${repo}`);
    const list = await call('GET', `${path}/invitations?per_page=100`);
    if (list.ok && Array.isArray(list.data)) {
      const lower = username.toLowerCase();
      for (const inv of list.data.filter((i) => String(i?.invitee?.login || '').toLowerCase() === lower)) {
        const r = await call('DELETE', `${path}/invitations/${encodeURIComponent(String(inv.id))}`);
        if (!r.ok && r.status !== 404) throw fail(r, `anular invitación en ${repo}`);
      }
    }
    return 'removed';
  }

  return { configured: Boolean(token), invite, remove };
}
