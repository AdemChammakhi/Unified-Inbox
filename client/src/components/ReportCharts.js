import React from "react";

const integer = new Intl.NumberFormat("fr-TN", { maximumFractionDigits: 0 });
const percent = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 1 });
export const count = (value) => Number.isFinite(value) ? integer.format(value) : "—";
export const share = (part, total) => Number.isFinite(part) && total > 0 ? percent.format(part / total) : "—";
const day = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
const month = new Intl.DateTimeFormat("fr-FR", { month: "short", year: "2-digit", timeZone: "UTC" });
export function periodLabel(iso) {
  const monthly = iso.length === 7;
  return (monthly ? month : day).format(new Date((monthly ? iso + "-01" : iso) + "T00:00:00Z"));
}

export function Metrics({ items }) {
  return <dl className="report-metrics">{items.map(([label, value, note]) =>
    <div key={label}><dt>{label}</dt><dd>{value}</dd>{note && <small>{note}</small>}</div>)}</dl>;
}

export function Panel({ title, note, wide, children }) {
  return <section className={"report-panel" + (wide ? " report-wide" : "")}>
    <h3>{title}</h3>{note && <p className="report-note">{note}</p>}{children}
  </section>;
}

export function Bars({ rows, empty = "Aucune donnée pour cette sélection.", total, accent = false }) {
  if (!rows.length || !rows.some((r) => r.count > 0)) return <p className="report-empty">{empty}</p>;
  const max = Math.max(1, ...rows.map((r) => r.count));
  return <ul className={"report-bars" + (accent ? " warm" : "")}>{rows.map(({ label, count: n }) =>
    <li key={label}><div><span>{label}</span><strong>{count(n)}{total > 0 && <small> · {share(n, total)}</small>}</strong></div>
      <div className="report-bar-track" aria-hidden="true"><i style={{ width: (100 * n / max) + "%" }} /></div></li>)}</ul>;
}

export function Trend({ rows }) {
  if (!rows.length || !rows.some((r) => r.count > 0)) return <p className="report-empty">Aucune entrée sur cette période.</p>;
  const max = Math.max(1, ...rows.map((r) => r.count));
  return <figure className="report-trend">
    <div className="report-plot"><div className="report-y" aria-hidden="true"><span>{count(max)}</span><span>0</span></div>
      <ol aria-label="Nouveaux prospects par période">{rows.map(({label, count:n}) =>
        <li key={label} tabIndex={0} aria-label={periodLabel(label) + ", " + count(n) + " prospects"}>
          <i style={{ height: (100 * n / max) + "%" }} /><span className="report-tip" aria-hidden="true">{periodLabel(label)} · {count(n)}</span>
        </li>)}</ol></div>
    <figcaption><span>{periodLabel(rows[0].label)}</span><span>{periodLabel(rows[rows.length - 1].label)}</span></figcaption>
  </figure>;
}

export function Heatmap({ rows }) {
  const max = Math.max(1, ...rows.flatMap((r) => r.counts));
  return <div className="report-table-scroll"><table className="report-heat">
    <caption className="report-sr">Premiers contacts à l’heure de Tunis, par tranche de deux heures</caption>
    <thead><tr><th scope="col">Jour</th>{rows[0].counts.map((_, i) => <th key={i} scope="col">{i * 2} h</th>)}</tr></thead>
    <tbody>{rows.map(({label, counts}) => <tr key={label}><th scope="row">{label}</th>{counts.map((n, i) =>
      <td key={i} data-level={n ? Math.min(4, Math.ceil(4 * n / max)) : 0} title={label + ", de " + i * 2 + " h à " + (i + 1) * 2 + " h · " + count(n)}>{count(n)}</td>)}</tr>)}</tbody>
  </table></div>;
}

export function DataTable({ caption, headings, rows, empty = "Aucune donnée renseignée." }) {
  if (!rows.length) return <p className="report-empty">{empty}</p>;
  return <div className="report-table-scroll"><table className="report-table"><caption className="report-sr">{caption}</caption>
    <thead><tr>{headings.map((h) => <th scope="col" key={h}>{h}</th>)}</tr></thead>
    <tbody>{rows.map(([label, ...values]) => <tr key={label}><th scope="row">{label}</th>
      {values.map((v, i) => <td key={headings[i + 1]}>{v}</td>)}</tr>)}</tbody></table></div>;
}
