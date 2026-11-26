import { readFileSync } from "node:fs";
import type { Category, Grant, OriginalDemoDocument, PaymentDemoDocument } from "../shared/contracts.ts";
import { formatMoney } from "../shared/language.ts";
import { parseDocument } from "./domain/documents.ts";

export const grant: Grant = {
  title: "Radionice za mlade",
  titleEn: "Youth workshops",
  organization: "Udruženje Most",
  periodStart: "2026-11-01",
  periodEnd: "2026-11-30",
  currency: "RSD",
  budgetMinor: 20_000_000,
};

type Fixture = OriginalDemoDocument | "ugovor" | "racun-oprema";
type DemoInvoiceVariant = "racun-bez-kategorije" | "racun-pogresna-kategorija" | "racun-drugi";

export function demoStatement() {
  return readFileSync(new URL("../data/izvod.csv", import.meta.url), "utf8");
}

export function demoDocument(id: Fixture) {
  if (id === "racun-bez-kategorije" || id === "racun-pogresna-kategorija" || id === "racun-drugi") {
    return demoInvoiceVariant(readFixture("racun-rucak"), id);
  }
  return readFixture(id);
}

function readFixture(id: Exclude<Fixture, DemoInvoiceVariant>) {
  const file = new URL(`../data/documents/${id}.json`, import.meta.url);
  return parseDocument(JSON.parse(readFileSync(file, "utf8")));
}

export function demoInvoiceVariant(invoice: ReturnType<typeof parseDocument>, variant: DemoInvoiceVariant) {
  if (invoice.kind !== "invoice") throw new Error("Expected a demo invoice.");
  const suffix = { "racun-bez-kategorije": "A", "racun-pogresna-kategorija": "B", "racun-drugi": "C" }[variant];
  const id = invoice.id + "-" + suffix;
  return parseDocument({
    ...invoice, id, fileName: `Račun_${id}.pdf`,
    category: variant === "racun-pogresna-kategorija" ? "services" : variant === "racun-drugi" ? invoice.category : undefined,
    pages: [{ page: 1, anchors: [{
      id: invoice.anchorId,
      text: `Broj računa ${id} · ${invoice.party} · Ručak za projektni tim · ${invoice.issuedOn} · ${invoice.transactionId} · ${formatMoney("sr", invoice.amountMinor)}`,
    }] }],
  });
}

const paymentExamples: Record<PaymentDemoDocument, {
  number: string;
  party: string;
  description: string;
  category: Category;
  payments: { id: string; date: string; rsd: number; reference?: string }[];
  total: number;
}> = {
  "uplata-referenca": {
    number: "BM-401", party: "Bistro Most", description: "Poslovni ručak za projektni tim", category: "representation", total: 18_000,
    payments: [{ id: "UP-101", date: "2026-11-14", rsd: 18_000, reference: "Račun: BM-401" },
      { id: "UP-102", date: "2026-11-15", rsd: 18_000 }],
  },
  "uplata-izbor": {
    number: "BP-402", party: "Bistro Park", description: "Poslovni ručak za volontere", category: "representation", total: 18_000,
    payments: [{ id: "UP-201", date: "2026-11-16", rsd: 18_000 }, { id: "UP-202", date: "2026-11-17", rsd: 18_000 }],
  },
  "uplata-duplikat": {
    number: "SP-403", party: "Studio Pribor", description: "Oprema za radionice", category: "equipment", total: 6_000,
    payments: [{ id: "UP-301", date: "2026-11-12", rsd: 6_000, reference: "SP-403" },
      { id: "UP-302", date: "2026-11-13", rsd: 6_000, reference: "SP-403" }],
  },
  "uplata-rate": {
    number: "SO-404", party: "Studio Oprema", description: "Oprema za projekat", category: "equipment", total: 12_000,
    payments: [{ id: "UP-401", date: "2026-11-18", rsd: 5_000, reference: "SO-404" },
      { id: "UP-402", date: "2026-11-21", rsd: 7_000, reference: "SO-404" }],
  },
};

export function paymentDemoStatement() {
  return [
    "id,date,direction,amount,currency,party,reference",
    "GR-UP,2026-11-01,inflow,200000.00,RSD,Fond za zajednicu,",
    ...Object.values(paymentExamples).flatMap(({ party, payments }) =>
      payments.map(({ id, date, rsd, reference }) => `${id},${date},outflow,${rsd}.00,RSD,${party},${reference ?? ""}`)),
  ].join("\n");
}

export function paymentDemoDocument(id: PaymentDemoDocument) {
  const { number, party, description, category, total } = paymentExamples[id];
  const issuedOn = "2026-11-11";
  return parseDocument({
    kind: "invoice", id: number, invoiceNumber: number, title: description, issuedOn, party, amountMinor: total * 100,
    currency: "RSD", category, anchorId: "stavka-1",
    pages: [{ page: 1, anchors: [{ id: "stavka-1",
      text: `Broj računa ${number} · ${party} · ${issuedOn} · ${description} · ${formatMoney("sr", total * 100)}`,
    }] }],
  });
}
