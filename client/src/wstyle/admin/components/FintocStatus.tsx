import { useState } from 'react';
import { ApiError } from '../../agenda/api';
import { Notice } from '../../agenda/components/ui';
import { dayMonthTime } from '../../agenda/util';
import { entityTone, onlinePayments, onlineSummary, reasonText, receiverLine, type FintocReceiver, type OnlinePaymentsInfo } from '../../payments';
import { Loaded, Pill } from './common';
import { useLoad } from '../hooks';

// SPEC-70: "Cobros en línea (Fintoc)", solo lectura. Los receptores y el porcentaje se definen por entorno (nunca
// desde el panel); el server manda solo el RUT enmascarado y los últimos 4 dígitos de la cuenta.
export default function FintocStatus() {
  const st = useLoad(() => onlinePayments.info(), 'online-payments');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function recheck() {
    setBusy(true);
    setErr(null);
    try {
      st.setData(await onlinePayments.recheck());
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'No pudimos comprobar');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="adm-section" aria-labelledby="cfg-fintoc">
      <Loaded state={st} label="Consultando Fintoc…">{(info) => <FintocStatusView info={info} busy={busy} onRecheck={recheck} />}</Loaded>
      {err && <Notice tone="error">{err}</Notice>}
    </section>
  );
}

const MODE: Record<string, string> = { test: 'prueba', live: 'producción' };
const PROVIDER: Record<string, string> = { fintoc: 'Fintoc', mercadopago: 'Mercado Pago (solo desarrollo)', none: 'apagado' };

export function FintocStatusView({ info, busy, onRecheck }: { info: OnlinePaymentsInfo; busy: boolean; onRecheck: () => void }) {
  return (
    <div className="fin-status" data-online={info.available ? 'on' : 'off'} data-provider={info.provider}>
      <div className="adm-section__head">
        <h2 className="ag-h3" id="cfg-fintoc">Cobros en línea (Fintoc)</h2>
        <Pill tone={info.available ? 'ok' : 'warn'}>{info.available ? 'Disponibles' : 'No disponibles'}</Pill>
      </div>
      <p className="adm-mp" data-online-summary="">{onlineSummary(info)}</p>
      <dl className="adm-dl fin-status__dl">
        <dt>Proveedor</dt><dd>{PROVIDER[info.provider] ?? info.provider}</dd>
        <dt>Modo</dt><dd><strong>{info.mode ? MODE[info.mode] ?? info.mode : 'sin configurar'}</strong></dd>
        <dt>Reparto</dt><dd>Barbería {100 - info.splitPercent} % · Plataforma {info.splitPercent} % (se cambia solo en el servidor)</dd>
        <dt>Split en producción</dt><dd>{info.splitUnavailableAt ? `No disponible desde el ${dayMonthTime(info.splitUnavailableAt)}` : 'Habilitado'}</dd>
        {!info.available && <><dt>Motivo</dt><dd data-reason={info.reason ?? ''}>{reasonText(info.reason)}</dd></>}
        {info.lastSplitCheckAt && <><dt>Última revisión</dt><dd>{dayMonthTime(info.lastSplitCheckAt)}</dd></>}
      </dl>
      <ul className="fin-receivers">
        <Receiver title={receiverLine('root', info)} r={info.receivers.root} data="root" />
        <Receiver title={receiverLine('platform', info)} r={info.receivers.platform} data="platform" />
      </ul>
      <p className="ag-muted fin-status__hint">Las cuentas de abono viven en Fintoc: aquí no se guardan ni se editan. Para cambiar el receptor del 10 % se cambia el entorno del servidor.</p>
      <div className="ag-actions ag-actions--wrap">
        <button type="button" className="btn btn--ghost" disabled={busy} aria-busy={busy} onClick={onRecheck} data-recheck="">{busy ? 'Comprobando…' : 'Volver a comprobar'}</button>
      </div>
    </div>
  );
}

function Receiver({ title, r, data }: { title: string; r: FintocReceiver | null; data: string }) {
  return (
    <li className={`fin-receiver fin-receiver--${entityTone(r?.status)}`} data-receiver={data} data-status={r?.status ?? 'none'}>
      <p className="fin-receiver__t"><strong>{title}</strong></p>
      {r ? (
        <p className="fin-receiver__d">
          {r.holderIdMasked && <span>RUT {r.holderIdMasked}</span>}
          {r.accountLast4 && <span>Cuenta ···· {r.accountLast4}</span>}
          {r.entityId && <span className="ag-muted">{r.entityId}</span>}
        </p>
      ) : <p className="fin-receiver__d ag-muted">Sin configurar en el servidor.</p>}
    </li>
  );
}
