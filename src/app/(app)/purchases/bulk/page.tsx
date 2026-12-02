import { redirect } from "next/navigation";
import { getContext } from "@/lib/context";
import { dict, getLang } from "@/lib/i18n";
import { BulkForm } from "./BulkForm";

export default async function BulkExpenses() {
  const lang = await getLang();
  const t = dict(lang);
  const { supabase, company, role, user } = await getContext();
  if (!company) return null;
  if (!["admin", "reviewer", "expense"].includes(role ?? "")) redirect("/");
  const [{ data: projects }, { data: banks }, { data: cus }, { data: ext }] = await Promise.all([
    supabase.from("projects").select("id,code,name_ar,name_en,contract_holder,holder:parties!projects_holder_partner_id_fkey(name_ar)").eq("company_id", company.id).neq("status", "closed").order("code"),
    supabase.from("accounts").select("id,code,name_ar,name_en,project_id").eq("company_id", company.id).eq("is_bank", true).eq("is_active", true).order("code"),
    supabase.from("v_custody").select("id,user_id,holder_name,purpose,balance").eq("company_id", company.id).eq("status", "open").order("created_at"),
    supabase.from("external_funds").select("counterparty").eq("company_id", company.id).not("counterparty", "is", null).limit(500),
  ]);
  const nm = (x: { name_ar: string; name_en: string | null }) => (lang === "en" && x.name_en) || x.name_ar;
  const code = new Map((projects ?? []).map((p) => [p.id, p.code]));
  const manager = ["admin", "reviewer"].includes(role ?? "");
  return (
    <div className="stack-lg">
      <div className="page-head"><div>
        <h1 className="page-title">{t.exp.bulk.t}</h1>
        <p className="muted">{t.exp.bulk.d}</p>
      </div></div>
      <BulkForm t={t}
        projects={(projects ?? []).map((p) => ({ id: p.id, name: `${p.code} · ${nm(p)}` }))}
        banks={(banks ?? []).map((b) => ({ id: b.id, name: `${b.code} · ${nm(b)}${b.project_id ? ` — ${t.parts.moneyOf} ${code.get(b.project_id) ?? ""}` : ""}` }))}
        custodies={(cus ?? []).filter((c) => manager || c.user_id === user?.id).map((c) => ({ id: c.id, name: `${c.holder_name} — ${c.purpose}`, balance: Number(c.balance) }))}
        partners={(projects ?? []).filter((p) => p.contract_holder === "partner").map((p) => ({ id: p.id,
          name: `${t.exp.byPartner}: ${(p.holder as unknown as { name_ar: string } | null)?.name_ar ?? ""} — ${t.parts.moneyOf} ${p.code}` }))}
        payers={[...new Set((ext ?? []).map((x) => x.counterparty as string))]} />
    </div>
  );
}
