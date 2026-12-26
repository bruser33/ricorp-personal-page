// Dominio puro del análisis: comparativo de costo de nómina HOY vs CON MRCI (sin DOM, sin estado).
// Mismas reglas que server/src/domain del repo MERN (RN-01..RN-10 de SPEC-79).
(function (root) {
  'use strict';
  const r = (n) => Math.round(n);
  const pct = (n) => n / 100;

  // RN-04: impuesto único de segunda categoría por tramos en UTM (factor, rebaja en UTM).
  const TAX_BRACKETS = [
    { upTo: 13.5, rate: 0, deduct: 0 },
    { upTo: 30, rate: 0.04, deduct: 0.54 },
    { upTo: 50, rate: 0.08, deduct: 1.74 },
    { upTo: 70, rate: 0.135, deduct: 4.49 },
    { upTo: 90, rate: 0.23, deduct: 11.14 },
    { upTo: 120, rate: 0.304, deduct: 17.8 },
    { upTo: 310, rate: 0.35, deduct: 23.32 },
    { upTo: Infinity, rate: 0.4, deduct: 38.82 },
  ];

  function incomeTax(taxable, utm) {
    const inUtm = taxable / utm;
    const b = TAX_BRACKETS.find((x) => inUtm <= x.upTo);
    return Math.max(0, r(taxable * b.rate - b.deduct * utm));
  }

  // RN-01: imponible con tope en UF.
  const taxableCap = (c) => r(c.topeUf * c.uf);
  const imponible = (salary, c) => Math.min(salary, taxableCap(c));

  // RN-03: líquido del trabajador (no depende de MRCI).
  function workerNet(salary, c) {
    const imp = imponible(salary, c);
    const afp = r(imp * pct(c.afp));
    const health = r(imp * pct(c.salud));
    const unemployment = r(imp * pct(c.cesantiaTrabajador));
    const contributions = afp + health + unemployment;
    const tax = incomeTax(salary - contributions, c.utm);
    return { salary, imponible: imp, afp, health, unemployment, tax, net: salary - contributions - tax };
  }

  const riskRate = (risks, level) => {
    const x = risks.find((k) => k.level === level);
    if (!x) throw new Error('Nivel de riesgo inexistente');
    return x.rate;
  };

  function validateInput(input, c) {
    const errors = {};
    if (!input.contactId) errors.contact = 'Debe seleccionar un contacto';
    if (!Number.isInteger(input.employees) || input.employees < 1 || input.employees > 5000) errors.employees = 'Ingresa entre 1 y 5.000 empleados';
    if (!(input.salary >= c.ingresoMinimo)) errors.salary = 'La remuneración no puede ser menor al ingreso mínimo';
    if (input.sales != null && !(input.sales > 0)) errors.sales = 'Las ventas deben ser mayores a 0';
    if (input.margin != null && !(input.margin > -100 && input.margin < 100)) errors.margin = 'Margen entre −100 % y 100 %';
    return errors;
  }

  // RN-02, RN-05, RN-06, RN-07: cada concepto es una fila con HOY y CON MRCI ya redondeados.
  function compare(input, c, risks) {
    const n = input.employees;
    const imp = imponible(input.salary, c) * n;
    const gross = input.salary * n;
    const levelNow = input.riskLevel;
    const levelMrci = Math.max(1, levelNow - 1);
    const mrciFee = Math.max(c.honorarioMrci * n, c.honorarioMinimo);
    const sence = Math.max(imp * 0.01, (9 * c.utm) / 12);
    const rows = [
      { key: 'gross', label: 'Remuneraciones brutas', now: r(gross), mrci: r(gross) },
      { key: 'sis', label: 'Seguro de invalidez y sobrevivencia (SIS)', now: r(imp * pct(c.sis)), mrci: r(imp * pct(c.sis)) },
      { key: 'unemp', label: 'Seguro de cesantía (empleador)', now: r(imp * pct(c.cesantiaEmpleador)), mrci: r(imp * pct(c.cesantiaEmpleador)) },
      { key: 'mutual', label: 'Mutual Ley 16.744 (básica + adicional)', now: r(imp * pct(c.mutualBasica + riskRate(risks, levelNow))), mrci: r(imp * pct(c.mutualBasica + riskRate(risks, levelMrci))) },
      { key: 'employer', label: 'Cotización empleador (reforma previsional)', now: r(imp * pct(c.cotizacionEmpleador)), mrci: r(imp * pct(c.cotizacionEmpleador)) },
      { key: 'admin', label: 'Administración de remuneraciones interna', now: r(c.costoInterno * n), mrci: 0 },
      { key: 'fee', label: 'Honorarios MRCI', now: 0, mrci: r(mrciFee) },
      { key: 'sence', label: 'Franquicia SENCE recuperada', now: 0, mrci: -r(sence) },
    ];
    rows.forEach((x) => { x.saving = x.now - x.mrci; });
    const totalNow = rows.reduce((s, x) => s + x.now, 0);
    const totalMrci = rows.reduce((s, x) => s + x.mrci, 0);
    const monthlySaving = totalNow - totalMrci;
    return { rows, totalNow, totalMrci, monthlySaving, annualSaving: monthlySaving * 12, mrciFee: r(mrciFee), levelNow, levelMrci };
  }

  // RN-08: comisión sobre el honorario mensual; sin ahorro no hay comisión.
  const commission = (cmp, ratePct) => (cmp.monthlySaving > 0 ? r(cmp.mrciFee * pct(ratePct)) : 0);

  // RN-09: impacto en resultados (opcional).
  function results(cmp, sales, marginPct) {
    const laborNow = cmp.totalNow * 12;
    const laborMrci = cmp.totalMrci * 12;
    if (!(sales > 0) || marginPct == null) return null;
    const ebitda = r(sales * pct(marginPct));
    const ebitdaMrci = ebitda + cmp.annualSaving;
    return {
      sales: r(sales), laborNow, laborMrci, otherCosts: r(sales) - ebitda - laborNow,
      ebitda, ebitdaMrci, marginNow: (ebitda / sales) * 100, marginMrci: (ebitdaMrci / sales) * 100,
      laborShareNow: (laborNow / sales) * 100, laborShareMrci: (laborMrci / sales) * 100,
    };
  }

  // Factor de carga: costo empresa / remuneración bruta.
  const loadFactor = (cmp) => ({ now: cmp.totalNow / cmp.rows[0].now, mrci: cmp.totalMrci / cmp.rows[0].now });

  function analyze(input, c, risks, sellerRate) {
    const errors = validateInput(input, c);
    if (Object.keys(errors).length) return { ok: false, errors };
    const cmp = compare(input, c, risks);
    return {
      ok: true, comparison: cmp, worker: workerNet(input.salary, c), commission: commission(cmp, sellerRate),
      results: results(cmp, input.sales, input.margin), load: loadFactor(cmp),
    };
  }

  const api = { incomeTax, imponible, taxableCap, workerNet, validateInput, compare, commission, results, loadFactor, analyze, TAX_BRACKETS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MRCI_CALC = api;
})(this);
