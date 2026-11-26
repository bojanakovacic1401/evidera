import type { Snapshot } from "../../shared/contracts.ts";
import { exportAmount } from "./money.ts";

function csvCell(value: string): string {
  const safe = /^[\s]*[=+@-]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function reportCsv(snapshot: Snapshot): string {
  const header = "txId,date,party,amountRsd,currency,category,bankRef,invoiceRef,ruleRef";
  const rows = snapshot.cases
    .filter(({ assessment, confirmed }) => assessment.status === "approved" && confirmed)
    .map(({ transaction, assessment }) => {
      const [bank, invoice, rule] = assessment.evidence.map(source => `${source.fileName} · ${source.location}`);
      return [
        transaction.id, transaction.date, transaction.party,
        exportAmount(transaction.amountMinor), transaction.currency, assessment.category ?? "",
        bank ?? "", invoice ?? "", rule ?? "",
      ].map(csvCell).join(",");
    });

  return `\uFEFF${[header, ...rows].join("\r\n")}\r\n`;
}
