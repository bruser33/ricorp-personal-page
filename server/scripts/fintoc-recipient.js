/* Alta de un receptor del split en Fintoc (SPEC-70, asunción 7): `npm run fintoc:recipient`.

   Lee server/fintoc-recipient.local.json (fuera del repo: .gitignore), crea la Entity (o usa la
   existente con `entity_id`) y su onboarding `settlement_recipient`. Imprime SOLO el id y el estado:
   nunca el RUT completo ni la cuenta. La llave sale de FINTOC_SECRET_KEY (server/.env); el script no
   la imprime. Formato del archivo (ejemplo persona natural; empresa agrega activities_start_date y
   representante legal, ver https://docs.fintoc.com/api/business-accounts-api/onboardings/entities-onboardings-create.md):
   {
     "entity": { "country_code": "CL", "holder_name": "Nombre Apellido", "holder_id": "123456785" },
     "entity_id": null,
     "onboarding": { "type": "settlement_recipient", "data": { "company_information": {
       "business_activity": "Servicios de plataforma", "business_address": "…", "phone": "+569…",
       "settlement_account": { "institution_id": "cl_banco_de_chile", "account_number": "…", "account_type": "sight_account" } } } }
   }
   Códigos de banco: CL_INSTITUTIONS en src/lib/fintoc.js. */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CL_INSTITUTIONS, createFintocClient, maskEntityId, maskHolderId, receiverStatus } from '../src/lib/fintoc.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const file = process.argv[2] ? path.resolve(process.argv[2]) : path.join(here, '..', 'fintoc-recipient.local.json');

async function main() {
  if (!process.env.FINTOC_SECRET_KEY) throw new Error('Falta FINTOC_SECRET_KEY en server/.env');
  if (!fs.existsSync(file)) throw new Error(`No existe ${path.relative(process.cwd(), file)} (copia el formato del comentario de este script)`);
  const input = JSON.parse(fs.readFileSync(file, 'utf8'));
  const acc = input.onboarding?.data?.company_information?.settlement_account;
  if (acc && !Object.hasOwn(CL_INSTITUTIONS, acc.institution_id)) throw new Error(`institution_id desconocido: ${acc.institution_id}`);
  // Regla de Pedro (05-12-2026): su cuenta BancoEstado es solo para el sueldo; el 10 % va a Banco de Chile.
  // Se bloquea BancoEstado salvo que el archivo lo permita explícitamente (p. ej. la cuenta de la barbería).
  if (acc?.institution_id === 'cl_banco_estado' && input.allowBancoEstado !== true) {
    throw new Error('BancoEstado bloqueado para receptores: la cuenta del 10 % de Pedro debe ser Banco de Chile (cl_banco_de_chile). Si es otra entidad, agrega "allowBancoEstado": true.');
  }
  const fintoc = createFintocClient({ secretKey: process.env.FINTOC_SECRET_KEY, baseUrl: process.env.FINTOC_API_BASE || undefined });
  console.log(`[fintoc] modo ${fintoc.mode}`);
  let entityId = input.entity_id || null;
  if (!entityId) {
    const e = await fintoc.createEntity({ country_code: 'CL', ...input.entity });
    entityId = e.id;
    console.log(`[fintoc] Entity creada ${e.id} · titular ${maskHolderId(e.holder_id)} · estado ${receiverStatus(e)}`);
  }
  if (input.onboarding) {
    const o = await fintoc.createOnboarding(entityId, { type: 'settlement_recipient', ...input.onboarding });
    console.log(`[fintoc] onboarding ${o.id} · estado ${o.status} (Fintoc valida la cuenta con un micro-depósito; 1–2 días hábiles)`);
  }
  const e = await fintoc.getEntity(entityId);
  console.log(`[fintoc] ${maskEntityId(entityId)} → ${receiverStatus(e)}`);
  console.log(`Carga el id completo en FINTOC_PLATFORM_ENTITY_ID (o FINTOC_ROOT_ENTITY_ID): ${entityId}`);
}

main().catch((err) => {
  console.error(`[fintoc] alta falló: ${err.status ?? ''} ${err.code ?? ''} ${err.message}`);
  process.exit(1);
});
