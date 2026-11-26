import type { Assessment, Category, CategoryProposal, Evidence, Grant, InvoiceReview, ReviewActivity, Transaction } from "../../shared/contracts.ts";
import type { LocalizedText } from "../../shared/language.ts";
import type { BankRecord } from "./csv.ts";
import { evidenceRef, normalizeParty } from "./documents.ts";
import type { InvoiceSource, RuleSource } from "./documents.ts";

export interface ReviewInput {
  bank: BankRecord;
  invoices: InvoiceSource[];
  rules: RuleSource[];
  confirmedCategory?: Pick<CategoryProposal, "evidenceId" | "category">;
}

type MatchableInvoice = {
  invoice: Pick<InvoiceSource["invoice"], "transactionId" | "amountMinor" | "currency" | "party">;
  assignment?: InvoiceSource["assignment"];
};

export function matchingInvoices<T extends MatchableInvoice>(transaction: Transaction, invoices: T[]): T[] {
  return invoices.filter(({ invoice, assignment }) => (assignment ?? invoice).transactionId === transaction.id
    && (assignment ?? invoice).amountMinor === transaction.amountMinor
    && invoice.currency === transaction.currency
    && normalizeParty(invoice.party) === normalizeParty(transaction.party));
}

export function invoiceCategoryProposal(activity: ReviewActivity | null | undefined, evidenceId: string) {
  const proposal = activity?.runs.find(run => run.role === "documents" && run.stage === "initial")?.categoryProposal;
  return proposal?.evidenceId === evidenceId ? proposal : undefined;
}

export function applicableRules(rules: RuleSource[], date: string): RuleSource[] {
  return rules.filter(({ rule }) => rule.validFrom <= date && date <= rule.validTo);
}

export function activeRule(rules: RuleSource[], category: Category, date: string): RuleSource | undefined {
  const applicable = applicableRules(rules, date).filter(({ rule }) => rule.category === category);
  const base = applicable.filter(source => source.replacesAnchorId === null);
  if (base.length !== 1) return undefined;

  const amendments = applicable
    .filter(source => source.replacesAnchorId === base[0].rule.anchorId)
    .sort((a, b) => b.rule.validFrom.localeCompare(a.rule.validFrom));
  if (amendments.length > 1 && amendments[0].rule.validFrom === amendments[1].rule.validFrom) return undefined;
  return amendments[0] ?? base[0];
}

function assessment(
  status: Assessment["status"],
  [reason, reasonEn]: LocalizedText,
  sources: Evidence[],
  category: Category | null = null,
  calculation: Assessment["calculation"] = null,
  invoiceReview?: InvoiceReview,
): Assessment {
  return { status, reason, reasonEn, category, calculation, evidence: sources.map(evidenceRef), invoiceReview };
}

export function checkMovement(bank: BankRecord, grant: Grant): Assessment | null {
  const { transaction, evidence } = bank;
  if (transaction.direction === "inflow") {
    return assessment("inflow", ["Bankovni izvod beleži priliv sredstava.", "The bank statement records an inflow of funds."], [evidence]);
  }
  if (transaction.date < grant.periodStart || transaction.date > grant.periodEnd) {
    return assessment("outside_grant", ["Plaćanje je van perioda granta.", "The payment is outside the grant period."], [evidence]);
  }
  return null;
}

export function checkExpense(
  { bank, invoices, rules, confirmedCategory }: ReviewInput,
  activity: ReviewActivity,
  spent: Map<Category, number>,
): Assessment {
  const { transaction, evidence } = bank;
  const sources = [evidence];
  const matches = matchingInvoices(transaction, invoices);
  const match = matches.length === 1 ? matches[0] : undefined;
  const declared = match?.invoice.category ?? null;
  const proposal = match && invoiceCategoryProposal(activity, match.evidence.id);
  const decision = confirmedCategory && match?.evidence.id === confirmedCategory.evidenceId ? confirmedCategory : undefined;
  const confirmed = Boolean(proposal && decision?.category === proposal.category);
  const proposedRule = proposal && activeRule(rules, proposal.category, transaction.date);
  const recordedCategory = decision?.category ?? declared;
  const category = proposal && proposal.category !== recordedCategory ? null : recordedCategory;
  const ruleSource = category && activeRule(rules, category, transaction.date);
  const usedBeforeMinor = category ? spent.get(category) ?? 0 : 0;
  const { amountMinor } = transaction;
  const usedAfterMinor = usedBeforeMinor + amountMinor;

  // The ledger follows source documents even if an AI review is unavailable.
  if (category && ruleSource?.rule.allowed) spent.set(category, usedAfterMinor);

  const agentCited = (role: "bank" | "documents" | "agreement", id: string) =>
    activity.runs.some(run => run.role === role && run.stage === "initial" && run.evidenceIds.includes(id));
  const missingFinding = (reason: LocalizedText, context: Evidence[], invoiceReview?: InvoiceReview) => {
    const failed = activity.runs.find(run => run.issue);
    const description: LocalizedText = failed?.issue === "unavailable"
      ? ["AI provera nije završena. Pokušaj ponovo.", "The AI review was interrupted. Try again."]
      : failed?.issue === "invalid"
        ? [failed.diagnostic ?? "Nalaz agenta se ne poklapa sa izvorom. Pokušaj ponovo.",
          failed.diagnosticEn ?? "The agent's finding does not match the source. Try again."]
      : reason;
    return assessment("needs_review", description, context, category, null, invoiceReview);
  };

  if (matches.length > 1) {
    const choices = matches.map(({ invoice, evidence }) => ({
      id: invoice.id, title: invoice.title, issuedOn: invoice.issuedOn, evidence: evidenceRef(evidence),
    }));
    return assessment("needs_review", ["Pronađeno je više računa koji odgovaraju plaćanju.", "More than one invoice matches the payment."],
      [...sources, ...matches.map(candidate => candidate.evidence)], null, null, { kind: "multiple", choices });
  }
  if (!match) {
    return assessment("needs_review",
      invoices.length ? ["Račun se ne poklapa sa iznosom, valutom ili dobavljačem iz izvoda.",
        "The invoice does not match the amount, currency or supplier on the statement."]
        : ["Nedostaje račun za ovo plaćanje.", "The invoice for this payment is missing."],
      [...sources, ...invoices.map(invoice => invoice.evidence)], null, null, { kind: invoices.length ? "mismatch" : "missing" });
  }
  sources.push(match.evidence);
  const invoice = evidenceRef(match.evidence);
  if (!agentCited("bank", evidence.id)) {
    return missingFinding(["Provera izvoda nije vratila dokaz za ovu transakciju.", "The statement review did not verify evidence for this transaction."], sources);
  }
  if (!agentCited("documents", match.evidence.id)) {
    return missingFinding(["Provera dokumenata nije potvrdila vezu sa računom.", "The document review did not confirm the invoice match."], sources);
  }
  if (!proposal) {
    return missingFinding(["Opis računa ne daje dovoljno dokaza za kategoriju.", "The invoice description does not support a category."],
      sources, { kind: "unclear", invoice });
  }

  const unverified: InvoiceReview = { kind: "category", invoice, proposal, declared, state: "unverified" };
  if (!proposedRule || !agentCited("agreement", proposedRule.evidence.id)) {
    return missingFinding(["Za predloženu kategoriju i datum nema jednoznačno potvrđene odredbe.",
      "No single clause has been confirmed for the proposed category and date."], sources, unverified);
  }
  sources.push(proposedRule.evidence);
  const crossCheck = activity.runs.find(run => run.stage === "cross_check");
  if (!crossCheck?.evidenceIds.includes(proposedRule.evidence.id) || !crossCheck.evidenceIds.includes(match.evidence.id)) {
    return missingFinding(["Međusobna provera agenata nije potvrdila račun i važeće pravilo.",
      "The agents' cross-check did not confirm the invoice and the applicable rule."], sources, unverified);
  }

  const review: InvoiceReview = {
    ...unverified, state: confirmed ? "confirmed" : !decision && declared === proposal.category ? "verified" : "confirm",
    clause: evidenceRef(proposedRule.evidence),
  };
  if (review.state === "confirm") {
    return assessment("needs_review", declared
      ? ["Upisana kategorija ne odgovara opisu računa. Pregledaj dokaze i potvrdi predlog.",
        "The entered category differs from the invoice description. Review the evidence and confirm the proposal."]
      : ["Kategorija nedostaje na računu. Pregledaj dokaze i potvrdi predlog.",
        "The invoice has no category. Review the evidence and confirm the proposal."], sources, null, null, review);
  }

  const { allowed, limitMinor } = proposedRule.rule;
  if (!allowed) {
    return assessment("outside_grant", ["Ugovor isključuje ovu kategoriju troška.",
      "The agreement excludes this expense category."], sources, proposal.category, null, review);
  }

  if (limitMinor === null) {
    return assessment("approved", ["Račun odgovara izvodu, a ugovor dozvoljava ovu kategoriju.",
      "The invoice matches the statement and the agreement allows this category."], sources, proposal.category, null, review);
  }

  const remainingBefore = Math.max(0, limitMinor - usedBeforeMinor);
  const calculation = {
    amountMinor,
    usedBeforeMinor,
    limitMinor,
    overMinor: Math.max(0, amountMinor - remainingBefore),
    remainingMinor: Math.max(0, limitMinor - usedAfterMinor),
  };
  return calculation.overMinor > 0
    ? assessment("over_limit", ["Trošak premašuje preostali limit kategorije.",
      "The expense is above the remaining limit for this category."], sources, proposal.category, calculation, review)
    : assessment("approved", ["Račun odgovara izvodu i trošak je u okviru važećeg limita.",
      "The invoice matches the statement and the expense is within the applicable limit."], sources, proposal.category, calculation, review);
}
