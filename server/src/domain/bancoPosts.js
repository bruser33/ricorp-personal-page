/* Posts del Banco de proyectos (SPEC-75): lectura pública, vista de suscriptor y CRUD del superadmin.

   Qué es público y qué no (RN-02):
   - Público: el post COMPLETO (cuerpo en HTML), portada, personas, demo y reel.
   - Solo suscriptores: `repo` y `fullVideoUrl`. Nunca salen de publicView/summary; los devuelve
     subscriberView, que solo se llama con suscripción activa.

   Video completo: YouTube «no listado». El id solo lo entrega el endpoint de suscriptores y se muestra
   en un embed de youtube-nocookie. Es lo más simple para el MVP (streaming, sin costo de bucket ni de
   transferencia). Límite conocido: quien recibe el link puede compartirlo. Si hace falta más, se pasa a
   archivos en B2 con URL firmada corta (lib/receipts.js ya firma S3) sin cambiar el contrato de la API. */
import { marked } from 'marked';
import { BancoPost } from '../models/index.js';
import { HttpError } from '../lib/errors.js';
import { isRepoSlug } from '../lib/github.js';

export const AUTHOR = { name: 'Pedro Rico', site: 'ricorp.cl' };
const WORDS_PER_MINUTE = 220;

export const renderMarkdown = (md) => marked.parse(String(md || ''), { gfm: true, async: false });

const stripTags = (html) => html.replace(/<svg[\s\S]*?<\/svg>/g, ' ').replace(/<figure[\s\S]*?<\/figure>/g, ' ').replace(/<pre[\s\S]*?<\/pre>/g, ' ').replace(/<\/?(?:code|strong|em|a|span|b|i)\b[^>]*>/g, '').replace(/<[^>]+>/g, ' ');
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

export function readingMinutes(md) {
  const words = decode(stripTags(renderMarkdown(md))).split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / WORDS_PER_MINUTE));
}

/* Primer párrafo de texto, para el extracto del overview (el front lo corta a 3 líneas con fade). */
export function excerptOf(md, max = 320) {
  const html = renderMarkdown(md);
  const first = (html.match(/<p>([\s\S]*?)<\/p>/) || [])[1] || '';
  const text = decode(stripTags(first)).replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max).replace(/\s+\S*$/, '')}…` : text;
}

export function youtubeId(url) {
  const s = String(url || '').trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    const host = u.hostname.replace(/^www\.|^m\./, '');
    let id = null;
    if (host === 'youtu.be') id = u.pathname.slice(1);
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      id = u.searchParams.get('v') || (u.pathname.match(/^\/(?:embed|shorts|live)\/([^/?#]+)/) || [])[1] || null;
    }
    return id && /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

const fmt = (p) => ({ id: String(p._id), slug: p.slug, title: p.title, subtitle: p.subtitle || '', cover: p.cover || '', publishedAt: p.publishedAt || p.createdAt || null, author: AUTHOR });

/* Overview (estilo Medium): sin cuerpo completo, sin repo, sin video completo. */
export const summary = (p) => ({ ...fmt(p), excerpt: excerptOf(p.body), readingMinutes: readingMinutes(p.body) });

/* Post público completo. `hasRepo` / `hasFullVideo` solo dicen si existe (para el bloque bloqueado). */
export const publicView = (p) => ({
  ...summary(p),
  html: renderMarkdown(p.body),
  personas: (p.personas || []).map((x) => ({ rol: x.rol, uso: x.uso })),
  demoUrl: p.demoUrl || null,
  reelUrl: p.reelUrl || null,
  reelPoster: p.reelPoster || null,
  hasRepo: Boolean(p.repo),
  hasFullVideo: Boolean(youtubeId(p.fullVideoUrl)),
});

/* Lo exclusivo de un suscriptor activo. */
export function subscriberView(p) {
  const vid = youtubeId(p.fullVideoUrl);
  return {
    slug: p.slug,
    repo: p.repo || null,
    repoUrl: p.repo ? `https://github.com/${p.repo}` : null,
    fullVideo: vid ? { provider: 'youtube', embedUrl: `https://www.youtube-nocookie.com/embed/${vid}?rel=0` } : null,
  };
}

/* ─── Validación del formulario del admin */
const isPathOrHttps = (s) => !s || /^\/[A-Za-z0-9._~\-/]*$/.test(s) || /^https:\/\/[^\s"'<>]+$/.test(s);
const cleanStr = (v, max = 300) => String(v ?? '').trim().slice(0, max);

export function validatePostInput(body = {}, { partial = false } = {}) {
  const out = {};
  const fields = {};
  const has = (k) => body[k] !== undefined;
  if (!partial || has('slug')) {
    out.slug = cleanStr(body.slug, 80).toLowerCase();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(out.slug) || ['ingresar', 'admin'].includes(out.slug)) fields.slug = 'invalid_slug';
  }
  if (!partial || has('title')) {
    out.title = cleanStr(body.title, 160);
    if (!out.title) fields.title = 'required';
  }
  for (const k of ['subtitle']) if (has(k)) out[k] = cleanStr(body[k], 300);
  if (has('body')) out.body = String(body.body ?? '').slice(0, 200_000);
  for (const k of ['cover', 'demoUrl', 'reelUrl', 'reelPoster']) {
    if (!has(k)) continue;
    out[k] = cleanStr(body[k], 500);
    if (!isPathOrHttps(out[k])) fields[k] = 'invalid_url';
  }
  if (has('repo')) {
    out.repo = cleanStr(body.repo, 140);
    if (out.repo && !isRepoSlug(out.repo)) fields.repo = 'invalid_repo';
  }
  if (has('fullVideoUrl')) {
    out.fullVideoUrl = cleanStr(body.fullVideoUrl, 300);
    if (out.fullVideoUrl && !youtubeId(out.fullVideoUrl)) fields.fullVideoUrl = 'invalid_youtube';
  }
  if (has('personas')) {
    out.personas = (Array.isArray(body.personas) ? body.personas : [])
      .slice(0, 8)
      .map((x) => ({ rol: cleanStr(x?.rol, 60), uso: cleanStr(x?.uso, 200) }))
      .filter((x) => x.rol);
  }
  if (has('published')) out.published = Boolean(body.published);
  if (has('order')) {
    out.order = Math.round(Number(body.order));
    if (!Number.isFinite(out.order)) fields.order = 'invalid_number';
  }
  if (Object.keys(fields).length) throw new HttpError(400, Object.values(fields)[0], 'Revisa los datos', { fields });
  return out;
}

export function createBancoPosts({ clock }) {
  const now = () => new Date(clock());
  const bySlug = async (slug, { published = true } = {}) => {
    const p = await BancoPost.findOne({ slug: String(slug || ''), ...(published ? { published: true } : {}) });
    if (!p) throw new HttpError(404, 'not_found', 'Ese proyecto no existe');
    return p;
  };
  return {
    bySlug,
    listPublished: () => BancoPost.find({ published: true }).sort({ order: 1, publishedAt: -1 }),
    /* Repos de todos los proyectos publicados con repo: a lo que se invita a un suscriptor activo. */
    async repos() {
      const posts = await BancoPost.find({ published: true, repo: { $nin: [null, ''] } }, { repo: 1 }).lean();
      return [...new Set(posts.map((p) => p.repo))];
    },
    adminList: () => BancoPost.find({}).sort({ order: 1, createdAt: -1 }).lean(),
    async create(body) {
      const data = validatePostInput(body);
      if (await BancoPost.exists({ slug: data.slug })) throw new HttpError(409, 'slug_taken', 'Ya hay un post con ese slug', { fields: { slug: 'slug_taken' } });
      if (data.published) data.publishedAt = now();
      return BancoPost.create(data);
    },
    async update(id, body) {
      if (!/^[a-f0-9]{24}$/i.test(String(id))) throw new HttpError(404, 'not_found', 'Post no encontrado');
      const post = await BancoPost.findById(id);
      if (!post) throw new HttpError(404, 'not_found', 'Post no encontrado');
      const data = validatePostInput(body, { partial: true });
      if (data.slug && data.slug !== post.slug && (await BancoPost.exists({ slug: data.slug }))) {
        throw new HttpError(409, 'slug_taken', 'Ya hay un post con ese slug', { fields: { slug: 'slug_taken' } });
      }
      if (data.published && !post.published && !post.publishedAt) data.publishedAt = now();
      Object.assign(post, data);
      await post.save();
      return post;
    },
    async remove(id) {
      if (!/^[a-f0-9]{24}$/i.test(String(id))) throw new HttpError(404, 'not_found', 'Post no encontrado');
      const r = await BancoPost.deleteOne({ _id: id });
      if (!r.deletedCount) throw new HttpError(404, 'not_found', 'Post no encontrado');
      return { ok: true };
    },
  };
}
