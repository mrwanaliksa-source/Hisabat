import Link from "next/link";
import { redirect } from "next/navigation";
import { getContext, canManage } from "@/lib/context";
import { dict, getLang, money } from "@/lib/i18n";
import { ReportHeader } from "@/components/ReportHeader";

type SP = Promise<{ account?: string; month?: string; dir?: string }>;
const PAGE = 1000;
const r2 = (n: number) => Math.round(n * 100) / 100;

export default async function BankStatement({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const lang = await getLang();
  const t = dict(lang);
  const { supabase, company, role } = await getContext();
  if (!company) return null;
  if (!canManage(role)) redirect("/");
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : new Date().toISOString().slice(0, 7);
  const from = `${month}-01`;
  const to = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const dir = sp.dir === "out" || sp.dir === "in" ? sp.dir : "all";

  const [{ data: banks }, { data: projects }, { data: parties }] = await Promise.all([
    supabase.from("accounts").select("id,code,name_ar,name_en,project_id").eq("company_id", company.id).eq("is_bank", true).order("code"),
    supabase.from("projects").select("id,code,contract_holder,holder_partner_id").eq("company_id", company.id),
    supabase.from("parties").select("id,name_ar,name_en").eq("company_id", company.id),
  ]);
  const proj = new Map((projects ?? []).map((p) => [p.id, p]));
  const pn = new Map((parties ?? []).map((p) => [p.id, (lang === "en" && p.name_en) || p.name_ar]));
  const nm = (a: { name_ar: string; name_en: string | null }) => (lang === "en" && a.name_en) || a.name_ar;
  const isPartnerBank = (b: { project_id: string | null }) => !!b.project_id && proj.get(b.project_id)?.contract_holder === "partner";
  const label = (b: { code: string; name_ar: string; name_en: string | null; project_id: string | null }) =>
    `${b.code} · ${nm(b)}${b.project_id ? ` — ${proj.get(b.project_id)?.code ?? ""}` : ""}${isPartnerBank(b) ? ` (${t.rep.bank.partnerBank}: ${pn.get(proj.get(b.project_id!)!.holder_partner_id ?? "") ?? ""})` : ""}`;
  const acc = (banks ?? []).find((b) => b.id === sp.account) ?? (banks ?? []).find(isPartnerBank) ?? (banks ?? [])[0];

  type L = { id: string; entry_id: string; debit: number; credit: number; project_id: string | null; date: string; memo: string | null; src: string };
  const lines: L[] = [];
  if (acc) for (let off = 0; ; off += PAGE) {
    const { data, error } = await supabase.from("journal_lines")
      .select("id,entry_id,debit,credit,project_id,entry:journal_entries!inner(entry_date,memo,source_type)")
      .eq("company_id", company.id).eq("account_id", acc.id).lte("entry.entry_date", to).order("id").range(off, off + PAGE - 1);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) {
      const e = r.entry as unknown as { entry_date: string; memo: string | null; source_type: string };
      lines.push({ id: r.id, entry_id: r.entry_id, debit: Number(r.debit), credit: Number(r.credit), project_id: r.project_id, date: e.entry_date, memo: e.memo, src: e.source_type });
    }
    if (!data || data.length < PAGE) break;
  }
  const opening = r2(lines.filter((l) => l.date < from).reduce((s, l) => s + l.debit - l.credit, 0));
  // one row per entry, at its net effect on this account (a re-tag between project parts nets to zero and is dropped)
  const byEntry = new Map<string, L>();
  for (const l of lines.filter((x) => x.date >= from)) {
    const e = byEntry.get(l.entry_id);
    if (!e) { byEntry.set(l.entry_id, { ...l }); continue; }
    e.debit += l.debit; e.credit += l.credit;
    if (!e.project_id || (l.credit > 0 && l.credit >= e.credit - l.credit)) e.project_id = l.project_id ?? e.project_id;
  }
  const month_ = [...byEntry.values()].map((e) => { const net = r2(e.debit - e.credit); return { ...e, debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 }; })
    .filter((e) => e.debit > 0 || e.credit > 0)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

  // payee = the party on the other lines of the same entry
  const entryIds = [...new Set(month_.map((l) => l.entry_id))];
  const payee = new Map<string, string>();
  for (let i = 0; i < entryIds.length; i += 200) {
    const { data } = await supabase.from("journal_lines").select("entry_id,party_id").in("entry_id", entryIds.slice(i, i + 200)).not("party_id", "is", null);
    for (const r of data ?? []) if (!payee.has(r.entry_id) && r.party_id) payee.set(r.entry_id, pn.get(r.party_id) ?? "");
  }
  const kindOf = (src: string) => (src in t.rep.bank.k ? src : "other") as keyof typeof t.rep.bank.k;
  let run = opening;
  const rows = month_.map((l) => { run = r2(run + l.debit - l.credit); return { ...l, bal: run }; })
    .filter((l) => dir === "all" || (dir === "out" ? l.credit > 0 : l.debit > 0));
  const totOut = r2(month_.reduce((s, l) => s + l.credit, 0)), totIn = r2(month_.reduce((s, l) => s + l.debit, 0));
  const byType = new Map<string, { n: number; amt: number }>();
  for (const l of month_) if (l.credit > 0) { const k = kindOf(l.src); const x = byType.get(k) ?? { n: 0, amt: 0 }; byType.set(k, { n: x.n + 1, amt: r2(x.amt + l.credit) }); }

  return (
    <div className="stack-lg" id="report">
      <ReportHeader t={t} title={`${t.rep.bank.t}${acc ? `: ${label(acc)}` : ""} — ${month}`} desc={t.rep.bank.d} name={`bank-${acc?.code ?? ""}-${month}`}
        extra={<>
          <label className="field"><span>{t.rep.bank.account}</span>
            <select name="account" defaultValue={acc?.id ?? ""}>{(banks ?? []).map((b) => <option key={b.id} value={b.id}>{label(b)}</option>)}</select></label>
          <label className="field"><span>{t.rep.pm.month}</span><input type="month" name="month" defaultValue={month} /></label>
          <label className="field"><span>{t.rep.bank.dir}</span>
            <select name="dir" defaultValue={dir}><option value="all">{t.rep.bank.all}</option><option value="out">{t.rep.bank.out}</option><option value="in">{t.rep.bank.in}</option></select></label>
        </>} />
      {acc && (<>
        <section className="card">
          <dl className="kv">
            <div><dt>{t.rep.bank.opening}</dt><dd className="num">{money(opening)}</dd></div>
            <div><dt>{t.rep.bank.inCol}</dt><dd className="num">{money(totIn)}</dd></div>
            <div><dt>{t.rep.bank.outCol}</dt><dd className="num warn-text">{money(totOut)}</dd></div>
            <div className="hl"><dt>{t.rep.bank.closing}</dt><dd className="num"><b>{money(r2(opening + totIn - totOut))}</b></dd></div>
          </dl>
        </section>
        {byType.size > 0 && (
          <section className="card">
            <h2>{t.rep.bank.byType}</h2>
            <table><thead><tr><th>{t.rep.bank.type}</th><th className="n">{t.rep.bank.count}</th><th className="n">{t.rep.bank.outCol}</th></tr></thead>
              <tbody>{[...byType.entries()].sort((a, b) => b[1].amt - a[1].amt).map(([k, v]) => (
                <tr key={k}><td>{t.rep.bank.k[k as keyof typeof t.rep.bank.k]}</td><td className="n num">{v.n}</td><td className="n num">{money(v.amt)}</td></tr>))}</tbody>
              <tfoot><tr><th>{t.rep.total}</th><th className="n num">{[...byType.values()].reduce((s, v) => s + v.n, 0)}</th><th className="n num">{money(totOut)}</th></tr></tfoot>
            </table>
          </section>
        )}
        <section className="card">
          <h2>{t.rep.bank.t} ({rows.length})</h2>
          {rows.length > 0 ? (
            <div className="table-wrap"><table>
              <thead><tr><th>{t.cash.date}</th><th>{t.rep.bank.type}</th><th>{t.rep.bank.payee}</th><th>{t.rep.bank.project}</th><th>{t.rep.bank.memo}</th>
                <th className="n">{t.rep.bank.outCol}</th><th className="n">{t.rep.bank.inCol}</th>{dir === "all" && <th className="n">{t.rep.bank.balance}</th>}</tr></thead>
              <tbody>
                {dir === "all" && <tr className="sub"><td className="num">{from}</td><td colSpan={6}>{t.rep.bank.opening}</td><td className="n num"><b>{money(opening)}</b></td></tr>}
                {rows.map((l) => (
                  <tr key={l.id}>
                    <td className="num">{l.date}</td><td>{t.rep.bank.k[kindOf(l.src)]}</td><td>{payee.get(l.entry_id) ?? ""}</td>
                    <td className="num">{l.project_id ? <Link className="link" href={`/projects/${l.project_id}`}>{proj.get(l.project_id)?.code}</Link> : ""}</td>
                    <td className="small desc-cell" title={l.memo ?? ""}>{l.memo}</td>
                    <td className="n num">{l.credit ? <span className="warn-text">{money(l.credit)}</span> : ""}</td>
                    <td className="n num">{l.debit ? money(l.debit) : ""}</td>
                    {dir === "all" && <td className="n num">{money(l.bal)}</td>}
                  </tr>))}
              </tbody>
              <tfoot><tr><th colSpan={5}>{t.rep.total}</th>
                <th className="n num">{money(rows.reduce((s, l) => s + l.credit, 0))}</th><th className="n num">{money(rows.reduce((s, l) => s + l.debit, 0))}</th>
                {dir === "all" && <th className="n num">{money(r2(opening + totIn - totOut))}</th>}</tr></tfoot>
            </table></div>
          ) : <p className="muted">{t.rep.bank.none}</p>}
        </section>
      </>)}
    </div>
  );
}
