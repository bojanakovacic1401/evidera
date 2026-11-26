import type { PaymentReview } from "../../shared/contracts.ts";
import type { BankRecord } from "./csv.ts";
import { invoiceNumber, normalizeParty } from "./documents.ts";
import type { Invoice } from "./documents.ts";

export type PaymentInvoice = Pick<Invoice, "id" | "invoiceNumber" | "transactionId" | "amountMinor" | "currency" | "party" | "issuedOn">;

export function referencesInvoice(reference: string | undefined, number: string): boolean {
  if (!reference) return false;
  const normalize = (value: string) => value.normalize("NFC").trim().toLocaleUpperCase("sr-Latn");
  const literal = normalize(reference);
  const expected = normalize(number);
  if (literal === expected) return true;
  const labeled = /^(?:RAČUN|RACUN|FAKTURA|INVOICE)(?:\s+(?:BR\.?|BROJ|NO\.?))?(?:\s*[:#]\s*|\s+)(.+)$/u.exec(literal);
  return labeled?.[1] === expected;
}

export function paymentCandidates(invoice: PaymentInvoice, rows: BankRecord[]) {
  const party = normalizeParty(invoice.party);
  const number = invoiceNumber(invoice);
  return rows.filter(({ transaction: tx }) => tx.direction === "outflow"
    && tx.currency === invoice.currency && normalizeParty(tx.party) === party
    && (tx.amountMinor === invoice.amountMinor || (tx.amountMinor < invoice.amountMinor
      && (tx.id === invoice.transactionId || referencesInvoice(tx.reference, number)))));
}

export function uniqueReferencedPayment(invoice: PaymentInvoice, candidates: BankRecord[]) {
  if (invoice.transactionId) return undefined;
  const references = candidates.filter(row => referencesInvoice(row.transaction.reference, invoiceNumber(invoice)));
  return references.length === 1 && references[0].transaction.amountMinor === invoice.amountMinor ? references[0] : undefined;
}

export function reviewPaymentOptions(invoice: PaymentInvoice, candidates: BankRecord[]) {
  const number = invoiceNumber(invoice);
  const claims = candidates.filter(({ transaction }) =>
    transaction.id === invoice.transactionId || referencesInvoice(transaction.reference, number));
  const sum = (items: BankRecord[]) => items.reduce((total, row) => total + row.transaction.amountMinor, 0);
  const portions = claims.filter(row => row.transaction.amountMinor < invoice.amountMinor);
  const installmentIds = portions.length >= 2 && sum(portions) === invoice.amountMinor
    ? portions.map(row => row.transaction.id) : [];

  let status: PaymentReview["status"] = "needs_choice";
  if (!candidates.length) status = "unmatched";
  else if (sum(claims) > invoice.amountMinor) status = "duplicate";
  else if (installmentIds.length) status = "installments";
  return { status, installmentIds };
}
