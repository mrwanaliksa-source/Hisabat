"use client";
import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import type { Dict } from "@/lib/i18n";
import { saveBulk, type BulkState } from "./actions";

type Opt = { id: string; name: string };
type Cus = Opt & { balance: number };
const fmt = (n: number) => n.toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const toEn = (x: string) => x.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/٫/g, ".").replace(/٬/g, ",");

/** "فطور\t60" / "فطور 60" / "60 فطور" → { details, amount } — the amount is the last (or first) number on the line */
function parse(text: string) {
  return text.split(/\r?\n/).map((raw) => raw.trim()).filter(Boolean).map((raw) => {
    const line = toEn(raw);
    const end = line.match(/^(.*?)[\s\t:=\-–]+([\d,]+(?:\.\d+)?)\s*(?:ر\.?س\.?|ريال|SAR)?$/);
    const start = line.match(/^([\d,]+(?:\.\d+)?)[\s\t:=\-–]+(.+)$/);
    const m = end ? { d: end[1], a: end[2] } : start ? { d: start[2], a: start[1] } : null;
    const amount = m ? Number(m.a.replace(/,/g, "")) : NaN;
    return { raw, details: m ? raw.slice(0, Math.max(m.d.length, 1)).trim().replace(/[\s\t:=\-–]+$/, "") : raw, amount };
  });
}

export function BulkForm({ t, projects, banks, custodies, partners, payers }: {
  t: Dict; projects: Opt[]; banks: Opt[]; custodies: Cus[]; partners: Opt[]; payers: string[] }) {
  const [state, action, pending] = useActionState<BulkState, FormData>(saveBulk, {});
  const [text, setText] = useState("");
  const [removed, setRemoved] = useState<Set<number>>(new Set());
  const [pay, setPay] = useState(custodies[0] ? `custody:${custodies[0].id}` : banks[0] ? `account:${banks[0].id}` : "credit");
  const [loan, setLoan] = useState(true);
  const rows = useMemo(() => parse(text), [text]);
  const good = rows.map((r, i) => ({ ...r, i })).filter((r) => !removed.has(r.i) && Number.isFinite(r.amount) && r.amount > 0);
  const bad = rows.filter((r, i) => !removed.has(i) && !(Number.isFinite(r.amount) && r.amount > 0));
  const total = Math.round(good.reduce((s, r) => s + r.amount, 0) * 100) / 100;
  const cus = pay.startsWith("custody:") ? custodies.find((c) => c.id === pay.slice(8)) : undefined;
  const over = !!cus && total > cus.balance + 0.004;

  return (
    <form action={action} className="stack-lg">
      {state.error && <p className="alert error">{state.error}</p>}
      <input type="hidden" name="lines" value={JSON.stringify(good.map((r) => ({ details: r.details, amount: r.amount })))} />
      <section className="card stack">
        <div className="grid-2">
          <label className="field"><span>{t.exp.project}</span>
            <select name="project_id" defaultValue={projects[0]?.id ?? ""}>
              <option value="">{t.exp.general}</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></label>
          <label className="field"><span>{t.exp.date}</span><input type="date" name="issue_date" required defaultValue={new Date().toISOString().slice(0, 10)} /></label>
          <label className="field"><span>{t.exp.payment}</span>
            <select name="pay" value={pay} onChange={(e) => setPay(e.target.value)} data-field="pay">
              {custodies.length > 0 && <optgroup label={t.exp.bulk.fromCustody}>
                {custodies.map((c) => <option key={c.id} value={`custody:${c.id}`}>{c.name} — {t.exp.bulk.custodyLeft} {fmt(c.balance)}</option>)}</optgroup>}
              <optgroup label={t.cash.bank}>{banks.map((b) => <option key={b.id} value={`account:${b.id}`}>{b.name}</option>)}</optgroup>
              {partners.length > 0 && <optgroup label={t.exp.byPartner}>{partners.map((p) => <option key={p.id} value={`partner:${p.id}`}>{p.name}</option>)}</optgroup>}
              <option value="credit">{t.exp.payCredit}</option>
              <option value="external">{t.exp.extOpt}</option>
            </select></label>
          <label className="field"><span>{t.exp.bulk.supplier}</span><input name="supplier_name" list="payers-sup" placeholder={t.exp.bulk.supplierPh} /></label>
        </div>
        {pay === "external" && (
          <div className="grid-2">
            <label className="field"><span>{t.exp.extWho}<b className="req"> *</b></span>
              <input name="ext_who" required list="bulk-payers" placeholder={t.exp.extWhoPh} />
              <datalist id="bulk-payers">{payers.map((n) => <option key={n} value={n} />)}</datalist></label>
            <label className="check"><input type="checkbox" name="ext_loan" value="1" checked={loan} onChange={(e) => setLoan(e.target.checked)} /> {t.exp.extLoan}</label>
          </div>
        )}
        <label className="field"><span>{t.exp.bulk.paste}</span>
          <textarea rows={10} value={text} onChange={(e) => { setText(e.target.value); setRemoved(new Set()); }} placeholder={"سباك\t60\nفطور\t60\nحاويات ٢\t1,000"} dir="auto" data-field="paste" /></label>
        <p className="muted small">{t.exp.bulk.pasteHint}</p>
      </section>

      {rows.length > 0 && (
        <section className="card">
          <h2>{t.exp.bulk.preview} — {good.length} {t.exp.bulk.lines} · <span className="num">{fmt(total)}</span></h2>
          {cus && <p className={`small ${over ? "alert error" : "muted"}`}>{t.exp.bulk.custodyLeft}: <span className="num">{fmt(cus.balance)}</span>{over ? ` — ${t.exp.bulk.overCustody}` : ""}</p>}
          <div className="table-wrap"><table>
            <thead><tr><th>{t.exp.bulk.line}</th><th>{t.exp.bulk.desc}</th><th className="n">{t.exp.bulk.amount}</th><th /></tr></thead>
            <tbody>{rows.map((r, i) => removed.has(i) ? null : (
              <tr key={i} className={Number.isFinite(r.amount) && r.amount > 0 ? "" : "warn-row"}>
                <td className="num">{i + 1}</td>
                <td>{r.details}{!(Number.isFinite(r.amount) && r.amount > 0) && <span className="chip tiny warn"> {t.exp.bulk.bad}</span>}</td>
                <td className="n num">{Number.isFinite(r.amount) ? fmt(r.amount) : "—"}</td>
                <td><button type="button" className="btn ghost sm" onClick={() => setRemoved(new Set(removed).add(i))}>{t.exp.bulk.skip}</button></td>
              </tr>))}</tbody>
            <tfoot><tr><th colSpan={2}>{t.exp.bulk.total}</th><th className="n num">{fmt(total)}</th><th /></tr></tfoot>
          </table></div>
        </section>
      )}

      <div className="actions">
        <button className="btn primary" data-act="bulk-save" disabled={pending || good.length === 0 || bad.length > 0 || over}>
          {pending ? t.form.saving : `${t.exp.bulk.save} (${good.length} · ${fmt(total)})`}</button>
        <Link href="/purchases" className="btn ghost">{t.form.cancel}</Link>
      </div>
    </form>
  );
}
