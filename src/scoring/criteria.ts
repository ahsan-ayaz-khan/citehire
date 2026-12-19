import type { z } from "zod";
import type { ArActivity, InvoicePerformer, InvoiceSubject, PayrollInvolvement, VendorApInvolvement } from "../extraction/schema.js";
import type { Rating } from "../domain/types.js";

/**
 * Rules that turn the AI's factual tags into ratings. Pure functions, no AI.
 *
 * Input: what a duty says (tags + the full text of the cited lines).
 * Output: Yes / Maybe / No, a reason, and the missing fact for a Maybe.
 */
export interface Classified {
  rating: Rating;
  reason: string;
  missingFact?: string;
}

/**
 * Words that show the invoiced item is physical. The rules say industry,
 * employer type or job title alone never establish materials invoicing, so the
 * duty text itself must name the goods. If the AI tags a duty as goods but the
 * duty doesn't say so, code downgrades it to Maybe.
 */
export const GOODS_WORDS =
  /\b(products?|materials?|parts?|equipment|goods|merchandise|inventory|steel|metals?|aluminum|aluminium|stainless|pipes?|tubing|sheets?|coils?|plates?|lumber|chemicals?|supplies|components?|machinery|tools|vehicles?|units|items|freight|shipments?|shipped|shipping|deliveries|sales orders?|bill of lading|BOL|SKUs?|hardware|devices?|fuel|food|beverages?|crude|oil|petroleum|NGLs?|natural gas liquids|condensate|propane|diesel|gasoline|asphalt|cement|concrete|aggregates?|lumber|wire|valves?|fittings|pallets|commodit(?:y|ies))\b/i;

type Subject = z.infer<typeof InvoiceSubject>;
type Performer = z.infer<typeof InvoicePerformer>;

export function classifyInvoicing(subject: Subject, performer: Performer, lineText: string): Classified {
  if (performer === "oversaw_only") {
    return { rating: "No", reason: "Oversaw invoicing done by others; the rule requires the candidate to personally prepare, process or issue invoices." };
  }
  if (subject === "labor_only") return { rating: "No", reason: "Labor-only billing earns 0." };
  if (subject === "services_only") return { rating: "No", reason: "Service-only billing earns 0." };
  if (subject === "rent_or_lease_only") return { rating: "No", reason: "Rent-only billing earns 0." };

  const missing: string[] = [];
  let subjectOk = subject === "physical_goods_or_materials" || subject === "mixed_including_materials";
  if (subjectOk && !GOODS_WORDS.test(lineText)) {
    subjectOk = false;
    missing.push("the duty does not itself state that the invoices covered physical products or materials (industry or employer alone does not establish this)");
  } else if (!subjectOk) {
    missing.push("unclear whether invoices included materials or covered labor or services only");
  }
  if (performer === "unclear") missing.push("unclear whether the candidate personally prepared or issued the invoices");

  if (!missing.length) {
    return {
      rating: "Yes",
      reason: subject === "mixed_including_materials" ? "Personally invoiced customers; invoices explicitly included materials." : "Personally invoiced customers for physical products or materials.",
    };
  }
  return { rating: "Maybe", reason: "Customer invoicing is documented, but a qualifying fact is missing.", missingFact: missing.join("; ") };
}

export function classifyAr(activity: z.infer<typeof ArActivity>): Classified {
  switch (activity) {
    case "customer_account_reconciliation":
      return { rating: "Yes", reason: "Customer-account reconciliation." };
    case "cash_application":
      return { rating: "Yes", reason: "Cash application to customer accounts." };
    case "collections":
      return { rating: "Yes", reason: "Collections / past-due follow-up." };
    case "gl_or_bank_reconciliation_only":
      return { rating: "No", reason: "General ledger or bank reconciliation alone does not count as AR." };
    case "vendor_side_only":
      return { rating: "No", reason: "Vendor invoice work (AP) does not count as AR." };
    default:
      return { rating: "No", reason: "Not customer reconciliation, cash application or collections." };
  }
}

export function classifyPayroll(involvement: z.infer<typeof PayrollInvolvement>): Classified {
  switch (involvement) {
    case "direct_processing":
      return { rating: "Yes", reason: "Direct employee payroll processing." };
    case "substantive_hands_on":
      return { rating: "Yes", reason: "Substantive, hands-on payroll work." };
    case "tax_support_only":
      return { rating: "Maybe", reason: "Payroll-adjacent duty (payroll tax support).", missingFact: "no hands-on payroll processing is stated" };
    case "oversight_without_processing":
      return { rating: "Maybe", reason: "Payroll oversight.", missingFact: "oversight without clear hands-on processing" };
    default:
      return { rating: "No", reason: "Benefits or HR administration is not payroll processing." };
  }
}

export function classifyVendorAp(involvement: z.infer<typeof VendorApInvolvement>): Classified {
  if (involvement === "coding_matching_entry_review_or_approval") {
    return { rating: "Yes", reason: "Vendor invoice coding, matching, entry, review or payment approval." };
  }
  return { rating: "Maybe", reason: "AP mentioned in general terms.", missingFact: "unclear which vendor-invoice tasks the candidate performed" };
}

const ORDER: Record<Rating, number> = { Yes: 2, Maybe: 1, No: 0 };
export function stronger(a: Rating, b: Rating): boolean {
  return ORDER[a] > ORDER[b];
}
