"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getContext } from "@/lib/context";

export type BulkState = { error?: string };

export async function saveBulk(_prev: BulkState, fd: FormData): Promise<BulkState> {
  const { supabase, company } = await getContext();
  if (!company) return { error: "No company" };
  const str = (k: string) => String(fd.get(k) ?? "").trim();
  let lines: { details: string; amount: number }[] = [];
  try { lines = JSON.parse(str("lines")); } catch { return { error: "Bad list" }; }
  const pay = str("pay");
  const common = {
    project_id: str("project_id"), issue_date: str("issue_date"), supplier_name: str("supplier_name"),
    payment: pay === "credit" ? "credit" : pay === "external" ? "external" : pay.startsWith("custody:") ? "custody" : "account",
    payment_kind: pay.startsWith("partner:") ? "partner" : "",
    account_id: pay.startsWith("account:") ? pay.slice(8) : "",
    custody_id: pay.startsWith("custody:") ? pay.slice(8) : "",
    partner_project_id: pay.startsWith("partner:") ? pay.slice(8) : "",
    ext_who: pay === "external" ? str("ext_who") : "", ext_loan: fd.get("ext_loan") === "1",
  };
  const { data, error } = await supabase.rpc("post_expenses_bulk", { p_company: company.id, p_common: common, p_lines: lines });
  if (error) return { error: error.message };
  revalidatePath("/purchases"); revalidatePath("/custody"); revalidatePath("/cash"); revalidatePath("/");
  redirect(`/purchases?ok=bulk&n=${data}`);
}
