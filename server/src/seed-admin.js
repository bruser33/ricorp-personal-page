/* Super admins (SPEC-34 RN-01). Lo llama index.js al arrancar y `npm run seed:admin`.

   SUPERADMIN_EMAIL admite varios correos separados por coma; TODOS quedan super admin:
   - Sin ningún super admin activo: el primero se crea con SUPERADMIN_PASSWORD (como siempre).
   - Cada correo de la lista que ya tenga cuenta suma el rol, sin tocar su contraseña (CB-02).
   - Cada correo sin cuenta se crea sin contraseña: la define con "¿Olvidaste tu contraseña?".
   Quitar un correo de la lista NO le quita el rol. Nunca hay endpoint público para volverse
   super admin: solo quien maneja las variables del servidor. */
import { pathToFileURL } from 'node:url';
import { User } from './models/index.js';
import { hashPassword } from './lib/session.js';
import { isEmail, normEmail, passwordProblem } from './lib/validate.js';

export async function ensureSuperAdmin({ env = process.env, logger = console } = {}) {
  const first = await ensureFirstSuperAdmin({ env, logger });
  /* Si el primero no se pudo crear (contraseña débil, correo inválido), no se crean otros sin contraseña. */
  const promoted = first.created || first.reason === 'exists' ? await promoteListed({ env, logger }) : [];
  return { ...first, promoted };
}

/* Correos 2..n (y el primero, si ya había otro super admin): suman el rol sin tocar contraseñas. */
async function promoteListed({ env, logger }) {
  const emails = [...new Set(String(env.SUPERADMIN_EMAIL || '').split(',').map(normEmail).filter(Boolean))];
  const promoted = [];
  for (const email of emails) {
    if (!isEmail(email)) { logger.warn(`[admin] "${email}" en SUPERADMIN_EMAIL no es un correo válido: se ignora`); continue; }
    const user = await User.findOne({ email, status: 'active' });
    if (user?.roles.includes('superadmin')) continue;
    if (user) {
      user.roles.push('superadmin');
      user.emailVerified = true;
      await user.save();
      logger.log(`[admin] ${email} ahora es super admin (cuenta existente)`);
    } else {
      await User.create({ email, emailVerified: true, name: 'Administrador WS Style', roles: ['superadmin'], identities: [] });
      logger.log(`[admin] super admin creado sin contraseña: ${email} (la define con "¿Olvidaste tu contraseña?")`);
    }
    promoted.push(email);
  }
  return promoted;
}

async function ensureFirstSuperAdmin({ env, logger }) {
  const existing = await User.findOne({ roles: 'superadmin', status: 'active' }, { email: 1 }).lean();
  if (existing) return { created: false, reason: 'exists', email: existing.email };
  /* Sin super admins: el primero de la lista se crea con SUPERADMIN_PASSWORD. */
  const email = normEmail(String(env.SUPERADMIN_EMAIL || '').split(',')[0]);
  const password = String(env.SUPERADMIN_PASSWORD || '');
  if (!email || !password) {
    logger.warn('[admin] sin SUPERADMIN_EMAIL/SUPERADMIN_PASSWORD en server/.env: no hay super admin y /wstyle/admin/ muestra "Panel no configurado"');
    return { created: false, reason: 'unconfigured' };
  }
  if (!isEmail(email)) {
    logger.warn('[admin] SUPERADMIN_EMAIL no es un correo válido: no se crea el super admin');
    return { created: false, reason: 'invalid_email' };
  }
  if (passwordProblem(password, email)) {
    logger.warn('[admin] SUPERADMIN_PASSWORD es débil (mínimo 8 caracteres, con letras y números): no se crea el super admin');
    return { created: false, reason: 'weak_password' };
  }
  const user = await User.findOne({ email, status: 'active' });
  if (user) {
    if (!user.roles.includes('superadmin')) user.roles.push('superadmin');
    const identity = user.identities.find((i) => i.provider === 'email');
    if (!identity) user.identities.push({ provider: 'email', providerUserId: email, passwordHash: await hashPassword(password) });
    else if (!identity.passwordHash) identity.passwordHash = await hashPassword(password);
    user.emailVerified = true;
    await user.save();
    logger.log(`[admin] ${email} ahora es super admin (cuenta existente)`);
    return { created: true, email, reused: true };
  }
  await User.create({
    email,
    emailVerified: true,
    name: 'Administrador WS Style',
    roles: ['superadmin'],
    identities: [{ provider: 'email', providerUserId: email, passwordHash: await hashPassword(password) }],
  });
  logger.log(`[admin] super admin creado: ${email} (se recomienda cambiar la contraseña en el primer ingreso)`);
  return { created: true, email };
}

/* CLI: npm run seed:admin */
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  await import('dotenv/config');
  const mongoose = (await import('mongoose')).default;
  await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/pagina_personal');
  await User.syncIndexes();
  const out = await ensureSuperAdmin();
  console.log('[seed:admin]', out.created ? `listo: ${out.email}` : out.reason === 'exists' ? `ya existe un super admin (${out.email})` : `sin crear (${out.reason})`, out.promoted.length ? `· nuevos super admin: ${out.promoted.join(', ')}` : '');
  await mongoose.disconnect();
}
