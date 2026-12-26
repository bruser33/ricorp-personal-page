import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useLang } from '../i18n';
import { ApiError, bancoApi, type AdminSubscriber, type PostAdmin, type PostInput } from '../lib/bancoApi';
import { RUTAS, alNavegar, rutaPost } from '../lib/rutas';
import { Footline } from './Footline';
import './Banco.css';

/* Admin del Banco (SPEC-75, solo superadmin; la autorización la hace el server):
   - Posts: crear, editar (markdown con vista previa), publicar, ordenar y borrar; portada, demo, reel,
     video completo (YouTube no listado) y repo asociado.
   - Suscriptores: dar/quitar acceso completo o por proyecto, y sincronizar accesos tras publicar uno nuevo. */
const fecha = (s: string | null | undefined) => (s ? new Date(s).toLocaleDateString('es-CL') : '—');

function mensajeAuth(e: unknown, esp: boolean, que: string) {
  if (e instanceof ApiError && e.status === 401) return esp ? 'Inicia sesión con la cuenta de administrador.' : 'Log in with the admin account.';
  if (e instanceof ApiError && e.status === 403) return esp ? 'Esta cuenta no es de administrador.' : 'This account is not an admin.';
  return esp ? `No pude cargar ${que}.` : `Couldn't load ${que}.`;
}

export function BancoAdmin() {
  const { lang } = useLang();
  const esp = lang === 'esp';
  const [tab, setTab] = useState<'posts' | 'subs'>('posts');
  const [error, setError] = useState<string | null>(null);

  return (
    <section id="banco-admin" className="bk-page">
      <div className="container bk-page__inner">
        <header className="bk-admin__head">
          <p className="bk-kicker">ricorp.cl · admin</p>
          <h1 className="bk-hero__title">
            <span className="gradient-text">{esp ? 'Banco de proyectos' : 'Project bank'}</span>
          </h1>
          <div className="bk-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'posts'} className={`bk-tabs__btn${tab === 'posts' ? ' is-active' : ''}`} onClick={() => setTab('posts')}>
              Posts
            </button>
            <button type="button" role="tab" aria-selected={tab === 'subs'} className={`bk-tabs__btn${tab === 'subs' ? ' is-active' : ''}`} onClick={() => setTab('subs')}>
              {esp ? 'Suscriptores' : 'Subscribers'}
            </button>
          </div>
        </header>
        {error && (
          <p className="bk-error" role="alert">
            {error}{' '}
            <a href={RUTAS.bancoIngresar} onClick={alNavegar('bancoIngresar')}>
              {esp ? 'Iniciar sesión' : 'Log in'}
            </a>
          </p>
        )}
        {tab === 'posts' ? <AdminPosts esp={esp} onError={setError} /> : <AdminSubs esp={esp} onError={setError} />}
      </div>
      <Footline />
    </section>
  );
}

/* ─── Posts */
const VACIO: PostInput = {
  slug: '',
  title: '',
  subtitle: '',
  cover: '',
  body: '',
  personas: [],
  demoUrl: '',
  repo: '',
  reelUrl: '',
  reelPoster: '',
  fullVideoUrl: '',
  published: false,
  order: 0,
};

function AdminPosts({ esp, onError }: { esp: boolean; onError: (m: string | null) => void }) {
  const [posts, setPosts] = useState<PostAdmin[] | null>(null);
  const [edit, setEdit] = useState<{ id: string | null; data: PostInput } | null>(null);

  const cargar = useCallback(
    () =>
      bancoApi.adminPosts().then(
        (r) => {
          setPosts(r.posts);
          onError(null);
        },
        (e: unknown) => {
          setPosts(null);
          onError(mensajeAuth(e, esp, esp ? 'los posts' : 'posts'));
        }
      ),
    [esp, onError]
  );
  useEffect(() => {
    void cargar();
  }, [cargar]);

  const abrir = (p: PostAdmin | null) => {
    if (!p) return setEdit({ id: null, data: { ...VACIO, order: (posts?.length ?? 0) + 1 } });
    const { id, publishedAt: _publishedAt, ...data } = p;
    void _publishedAt;
    setEdit({ id, data: { ...VACIO, ...data } });
  };

  const alternar = async (p: PostAdmin) => {
    await bancoApi.adminUpdatePost(p.id, { published: !p.published });
    await cargar();
  };
  const mover = async (p: PostAdmin, delta: number) => {
    await bancoApi.adminUpdatePost(p.id, { order: (p.order ?? 0) + delta });
    await cargar();
  };
  const borrar = async (p: PostAdmin) => {
    if (!window.confirm(esp ? `¿Borrar «${p.title}»? No se puede deshacer.` : `Delete "${p.title}"? This can't be undone.`)) return;
    await bancoApi.adminDeletePost(p.id);
    await cargar();
  };

  if (edit) {
    return (
      <PostForm
        esp={esp}
        id={edit.id}
        inicial={edit.data}
        onCancel={() => setEdit(null)}
        onSaved={async () => {
          setEdit(null);
          await cargar();
        }}
      />
    );
  }
  if (!posts) return null;
  return (
    <>
      <div className="bk-admin__bar">
        <button type="button" className="bk-btn bk-btn--primary" onClick={() => abrir(null)}>
          + {esp ? 'Nuevo post' : 'New post'}
        </button>
      </div>
      {posts.length === 0 ? (
        <div className="bk-empty">
          <img src="/banco/img/admin-vacio.webp" alt="" aria-hidden="true" />
          <p>{esp ? 'Todavía no hay posts. Crea el primero.' : 'No posts yet. Create the first one.'}</p>
        </div>
      ) : (
        <ul className="bk-admin__list">
          {posts.map((p, i) => (
            <li key={p.id} className="bk-admin__post">
              {p.cover ? <img src={p.cover} alt="" className="bk-admin__thumb" /> : <span className="bk-admin__thumb" />}
              <div className="bk-admin__info">
                <strong>{p.title}</strong>
                <small className="bk-muted">
                  /banco/{p.slug} · {esp ? 'orden' : 'order'} {p.order ?? 0} · {p.repo || (esp ? 'sin repo' : 'no repo')} ·{' '}
                  {p.fullVideoUrl ? (esp ? 'video completo ✓' : 'full video ✓') : esp ? 'sin video completo' : 'no full video'}
                </small>
              </div>
              <span className={`bk-pill ${p.published ? 'bk-pill--active' : ''}`}>{p.published ? (esp ? 'Publicado' : 'Published') : esp ? 'Borrador' : 'Draft'}</span>
              <div className="bk-admin__actions">
                <button type="button" className="bk-icon-btn" aria-label={esp ? 'Subir' : 'Move up'} disabled={i === 0} onClick={() => mover(p, -1 - ((p.order ?? 0) - (posts[i - 1]?.order ?? 0)))}>
                  ↑
                </button>
                <button type="button" className="bk-icon-btn" aria-label={esp ? 'Bajar' : 'Move down'} disabled={i === posts.length - 1} onClick={() => mover(p, 1 + ((posts[i + 1]?.order ?? 0) - (p.order ?? 0)))}>
                  ↓
                </button>
                <button type="button" className="bk-btn bk-btn--ghost" onClick={() => alternar(p)}>
                  {p.published ? (esp ? 'Despublicar' : 'Unpublish') : esp ? 'Publicar' : 'Publish'}
                </button>
                <button type="button" className="bk-btn bk-btn--ghost" onClick={() => abrir(p)}>
                  {esp ? 'Editar' : 'Edit'}
                </button>
                {p.published && (
                  <a className="bk-btn bk-btn--ghost" href={rutaPost(p.slug)} target="_blank" rel="noopener noreferrer">
                    {esp ? 'Ver' : 'View'} ↗
                  </a>
                )}
                <button type="button" className="bk-btn bk-btn--danger" onClick={() => borrar(p)}>
                  {esp ? 'Borrar' : 'Delete'}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

const CAMPOS_ERROR: Record<string, [string, string]> = {
  invalid_slug: ['Solo minúsculas, números y guiones (no «ingresar» ni «admin»).', 'Lowercase, numbers and dashes only.'],
  slug_taken: ['Ya hay un post con ese slug.', 'That slug is taken.'],
  required: ['Obligatorio.', 'Required.'],
  invalid_url: ['Usa una ruta del sitio (/banco/…) o una URL https://.', 'Use a site path (/banco/…) or an https:// URL.'],
  invalid_repo: ['Formato dueño/nombre (repo de GitHub).', 'Format owner/name.'],
  invalid_youtube: ['Pega un link de YouTube (puede ser no listado).', 'Paste a YouTube link (can be unlisted).'],
};

function PostForm({ esp, id, inicial, onCancel, onSaved }: { esp: boolean; id: string | null; inicial: PostInput; onCancel: () => void; onSaved: () => void }) {
  const [d, setD] = useState<PostInput>(inicial);
  const [vista, setVista] = useState<string | null>(null);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const set = <K extends keyof PostInput>(k: K, v: PostInput[K]) => setD((x) => ({ ...x, [k]: v }));
  const personasTxt = (d.personas ?? []).map((p) => `${p.rol}: ${p.uso}`).join('\n');

  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    setGuardando(true);
    setErrores({});
    setMsg(null);
    try {
      if (id) await bancoApi.adminUpdatePost(id, d);
      else await bancoApi.adminCreatePost(d);
      onSaved();
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrores(err.fields as Record<string, string>);
      setMsg(err instanceof ApiError ? err.message : esp ? 'No pude guardar.' : "Couldn't save.");
    } finally {
      setGuardando(false);
    }
  };

  const previsualizar = async () => {
    try {
      setVista((await bancoApi.adminPreview(d.body ?? '')).html);
    } catch {
      setVista(`<p>${esp ? 'No pude generar la vista previa.' : "Couldn't render the preview."}</p>`);
    }
  };

  const campo = (k: keyof PostInput, label: string, hint?: string, ph?: string) => (
    <label className="bk-field">
      <span>{label}</span>
      <input value={String(d[k] ?? '')} onChange={(e) => set(k, e.target.value as never)} placeholder={ph} spellCheck={false} aria-invalid={Boolean(errores[k])} />
      {errores[k] ? <small className="bk-error">{CAMPOS_ERROR[errores[k]]?.[esp ? 0 : 1] ?? errores[k]}</small> : hint && <small>{hint}</small>}
    </label>
  );

  return (
    <form className="bk-postform" onSubmit={guardar} noValidate aria-label={esp ? 'Editar post' : 'Edit post'}>
      <h2 className="bk-postform__title">{id ? (esp ? 'Editar post' : 'Edit post') : esp ? 'Nuevo post' : 'New post'}</h2>
      <div className="bk-postform__grid">
        {campo('title', esp ? 'Título' : 'Title')}
        {campo('slug', 'Slug', esp ? 'Va en la URL: ricorp.cl/banco/<slug>' : 'URL: ricorp.cl/banco/<slug>', 'hambai-pos')}
        {campo('subtitle', esp ? 'Subtítulo' : 'Subtitle')}
        {campo('cover', esp ? 'Portada (ruta o URL)' : 'Cover (path or URL)', undefined, '/banco/capturas/…/portada.webp')}
        {campo('demoUrl', esp ? 'Demo en vivo (pública)' : 'Live demo (public)', undefined, '/banco/hambai-pos/demo/')}
        {campo('reelUrl', esp ? 'Reel 9:16 (público)' : 'Reel 9:16 (public)', undefined, '/banco/videos/…-reel.mp4')}
        {campo('reelPoster', esp ? 'Póster del reel' : 'Reel poster')}
        {campo('fullVideoUrl', esp ? 'Video completo 16:9 (solo suscriptores)' : 'Full video 16:9 (subscribers only)', esp ? 'YouTube no listado. Nunca sale en la parte pública.' : 'Unlisted YouTube. Never public.', 'https://youtu.be/…')}
        {campo('repo', esp ? 'Repositorio (solo suscriptores)' : 'Repository (subscribers only)', undefined, 'dueño/nombre')}
        <label className="bk-field">
          <span>{esp ? 'Orden' : 'Order'}</span>
          <input type="number" value={d.order ?? 0} onChange={(e) => set('order', Number(e.target.value))} />
        </label>
      </div>
      <label className="bk-field">
        <span>{esp ? 'Personas (una por línea: «Rol: para qué lo usa»)' : 'Personas (one per line: "Role: what for")'}</span>
        <textarea
          rows={3}
          defaultValue={personasTxt}
          onChange={(e) =>
            set(
              'personas',
              e.target.value
                .split('\n')
                .map((l) => l.split(':'))
                .filter(([rol]) => rol?.trim())
                .map(([rol, ...uso]) => ({ rol: rol.trim(), uso: uso.join(':').trim() }))
            )
          }
        />
      </label>
      <div className="bk-postform__md">
        <label className="bk-field">
          <span>{esp ? 'Cuerpo (markdown; admite HTML, p.ej. un diagrama SVG)' : 'Body (markdown; HTML allowed)'}</span>
          <textarea rows={18} value={d.body ?? ''} onChange={(e) => set('body', e.target.value)} spellCheck={false} className="bk-mono" />
        </label>
        <div className="bk-postform__preview">
          <button type="button" className="bk-btn bk-btn--ghost" onClick={previsualizar}>
            {esp ? 'Vista previa' : 'Preview'}
          </button>
          {vista !== null && <div className="bk-prose bk-prose--preview" aria-label={esp ? 'Vista previa' : 'Preview'} dangerouslySetInnerHTML={{ __html: vista }} />}
        </div>
      </div>
      <label className="bk-check">
        <input type="checkbox" checked={Boolean(d.published)} onChange={(e) => set('published', e.target.checked)} /> {esp ? 'Publicado (visible en /banco)' : 'Published (visible on /banco)'}
      </label>
      {msg && (
        <p className="bk-error" role="alert">
          {msg}
        </p>
      )}
      <div className="bk-admin__bar">
        <button type="submit" className="bk-btn bk-btn--primary" disabled={guardando}>
          {guardando ? (esp ? 'Guardando…' : 'Saving…') : esp ? 'Guardar' : 'Save'}
        </button>
        <button type="button" className="bk-btn bk-btn--ghost" onClick={onCancel}>
          {esp ? 'Cancelar' : 'Cancel'}
        </button>
      </div>
    </form>
  );
}

/* ─── Suscriptores */
function AdminSubs({ esp, onError }: { esp: boolean; onError: (m: string | null) => void }) {
  const [subs, setSubs] = useState<AdminSubscriber[] | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const cargar = useCallback(
    () =>
      bancoApi.adminList().then(
        (r) => {
          setSubs(r.subscribers);
          onError(null);
        },
        (e: unknown) => {
          setSubs(null);
          onError(mensajeAuth(e, esp, esp ? 'los suscriptores' : 'subscribers'));
        }
      ),
    [esp, onError]
  );
  useEffect(() => {
    void cargar();
  }, [cargar]);

  const accion = async (id: string, dar: boolean, repo?: string) => {
    setOcupado(id + (repo ?? ''));
    try {
      if (dar) await bancoApi.adminGrant(id, repo);
      else await bancoApi.adminRevoke(id, repo);
      await cargar();
    } finally {
      setOcupado(null);
    }
  };
  const sincronizar = async () => {
    const r = await bancoApi.adminSync();
    setAviso(esp ? `Accesos sincronizados para ${r.synced} suscriptor(es).` : `Access synced for ${r.synced} subscriber(s).`);
    await cargar();
  };

  const ESTADO: Record<string, string> = esp
    ? { active: 'Activo', pending: 'Pendiente', inactive: 'Suspendido', none: '—' }
    : { active: 'Active', pending: 'Pending', inactive: 'Suspended', none: '—' };
  const REPO: Record<string, string> = esp ? { invited: 'invitado', member: 'colaborador', removed: 'quitado' } : { invited: 'invited', member: 'collaborator', removed: 'removed' };

  if (!subs) return null;
  return (
    <>
      <div className="bk-admin__bar">
        <button type="button" className="bk-btn bk-btn--ghost" onClick={sincronizar}>
          {esp ? 'Sincronizar accesos (tras publicar un proyecto nuevo)' : 'Sync access (after publishing a new project)'}
        </button>
        {aviso && <span className="bk-muted">{aviso}</span>}
      </div>
      {subs.length === 0 ? (
        <div className="bk-empty">
          <img src="/banco/img/admin-vacio.webp" alt="" aria-hidden="true" />
          <p>{esp ? 'Aún no hay suscriptores.' : 'No subscribers yet.'}</p>
        </div>
      ) : (
        <div className="bk-table-wrap">
          <table className="bk-table">
            <thead>
              <tr>
                <th>{esp ? 'Correo' : 'Email'}</th>
                <th>GitHub</th>
                <th>{esp ? 'Estado' : 'Status'}</th>
                <th>{esp ? 'Desde' : 'Since'}</th>
                <th>{esp ? 'Acceso por proyecto' : 'Access per project'}</th>
                <th>
                  <span className="sr-only">{esp ? 'Acciones' : 'Actions'}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {subs.map((s) => (
                <tr key={s.id}>
                  <td>{s.email ?? '—'}</td>
                  <td>{s.githubUsername ? `@${s.githubUsername}` : '—'}</td>
                  <td>
                    <span className={`bk-pill bk-pill--${s.status}`}>{ESTADO[s.status] ?? s.status}</span>
                    {s.source === 'admin' && <small className="bk-muted"> {esp ? '(a mano)' : '(manual)'}</small>}
                  </td>
                  <td>{fecha(s.status === 'active' ? s.activeSince : s.createdAt)}</td>
                  <td>
                    {s.github.repos.length === 0 && <span className="bk-muted">{s.github.state}</span>}
                    <ul className="bk-repos">
                      {s.github.repos.map((r) => (
                        <li key={r.repo}>
                          <code>{r.repo}</code> <small className="bk-muted">{REPO[r.result] ?? r.result}</small>{' '}
                          {r.result === 'removed' ? (
                            <button type="button" className="bk-link" disabled={ocupado === s.id + r.repo} onClick={() => accion(s.id, true, r.repo)}>
                              {esp ? 'dar' : 'grant'}
                            </button>
                          ) : (
                            <button type="button" className="bk-link" disabled={ocupado === s.id + r.repo} onClick={() => accion(s.id, false, r.repo)}>
                              {esp ? 'quitar' : 'revoke'}
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                    {s.github.error && <small className="bk-muted">{s.github.error}</small>}
                  </td>
                  <td className="bk-table__actions">
                    {s.status === 'active' ? (
                      <button type="button" className="bk-btn bk-btn--ghost" disabled={ocupado === s.id} onClick={() => accion(s.id, false)}>
                        {esp ? 'Quitar todo el acceso' : 'Revoke all access'}
                      </button>
                    ) : (
                      <button type="button" className="bk-btn bk-btn--primary" disabled={ocupado === s.id} onClick={() => accion(s.id, true)}>
                        {esp ? 'Dar acceso' : 'Grant access'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
