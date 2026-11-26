import { categoryLabels, paymentDemoProjectId } from "../shared/contracts.ts";
import type { Category, Grant, OriginalDemoDocument, ProjectSummary } from "../shared/contracts.ts";
import type { LocalizedText } from "../shared/language.ts";
import { demoDocument, demoInvoiceVariant, grant as starterGrant, paymentDemoStatement } from "./demo.ts";
import { parseStatement } from "./domain/csv.ts";
import type { BankRecord } from "./domain/csv.ts";
import { parseDocument } from "./domain/documents.ts";
import type { SourceDocument } from "./domain/documents.ts";

export const primaryProjectId = "zajednica-2025";

export const starterProject: ProjectSummary = {
  id: "starter", grant: starterGrant, status: "active", outflowMinor: 0,
};

interface Sample extends ProjectSummary {
  rows: BankRecord[];
  documents: SourceDocument[];
  titles: Record<string, LocalizedText>;
}

interface Expense {
  id: string;
  day: string;
  amount: number;
  party: string;
  category: Category;
  title: LocalizedText;
  receipt?: string;
}

const projectGrant = ([title, titleEn]: LocalizedText, budget: number): Grant => ({
  title, titleEn, budgetMinor: budget * 100, currency: "RSD", organization: "Udruženje Most",
  periodStart: "2025-01-01", periodEnd: "2025-12-31",
});

const lunch: Expense = {
  id: "ZJ-001", day: "2025-04-14", amount: 18_000, party: "Bistro Most",
  category: "representation", title: ["Poslovni ručak – sastanak projektnog tima", "Business lunch – project team meeting"], receipt: "RG-125",
};

function invoice(expense: Expense, id: string): SourceDocument {
  return parseDocument({
    id, kind: "invoice", title: expense.title[0], fileName: `Račun_${id}.pdf`,
    transactionId: expense.id, issuedOn: expense.day, party: expense.party, amountMinor: expense.amount * 100,
    currency: "RSD", category: expense.category, anchorId: "stavka-1",
    pages: [{ page: 1, anchors: [{
      id: "stavka-1", text: `${expense.party} · ${expense.title[0]}\n${expense.day} · ${expense.id}\n${categoryLabels[expense.category]} · ${expense.amount.toLocaleString("sr-Latn-RS")} RSD`,
    }] }],
  });
}

const baseLimits: Record<Category, number> = {
  representation: 10_000, equipment: 1_200_000, services: 800_000, travel: 200_000, other: 250_000,
};

function agreement(grant: Grant) {
  const entries = (Object.keys(baseLimits) as Category[]).map((category, index) => ({
    category, anchorId: `clan-${index + 2}`, limit: baseLimits[category],
  }));
  return parseDocument({
    id: "UG-2025", kind: "agreement", title: "Ugovor o finansiranju projekta", fileName: "Ugovor.pdf",
    pages: [{ page: 1, anchors: [
      { id: "clan-1", text: `${grant.title} · Odobreni budžet ${(grant.budgetMinor / 100).toLocaleString("sr-Latn-RS")} RSD. Period od ${grant.periodStart} do ${grant.periodEnd}.` },
      ...entries.map(({ category, anchorId, limit }) => ({
        id: anchorId, text: `Kategorija ${categoryLabels[category]}. Dozvoljeni troškovi uz račun i dokaz o plaćanju, do ukupno ${limit.toLocaleString("sr-Latn-RS")} RSD.`,
      })),
    ] }],
    rules: entries.map(({ category, anchorId, limit }) => ({
      category, anchorId, allowed: true, validFrom: grant.periodStart, validTo: grant.periodEnd, limitMinor: limit * 100,
    })),
  });
}

function amendment(id: string, start: string, category: Category, replacesAnchorId: string, amount: number) {
  const anchorId = "izmena-limita";
  return parseDocument({
    id, kind: "amendment", agreementId: "UG-2025", title: `Aneks ugovora od ${start}`,
    fileName: `Aneks_${id.slice(2)}.pdf`,
    pages: [{ page: 1, anchors: [{
      id: anchorId,
      text: `Od ${start} do 2025-12-31 menja se odredba ${replacesAnchorId} ugovora UG-2025. Ukupan limit kategorije ${categoryLabels[category]} je ${amount.toLocaleString("sr-Latn-RS")} RSD.`,
    }] }],
    rules: [{ category, validFrom: start, validTo: "2025-12-31", allowed: true, limitMinor: amount * 100, anchorId, replacesAnchorId }],
  });
}

function group(category: Category, values: number[], [use, useEn]: LocalizedText, party: string, prefix: string, start: number): Expense[] {
  return values.map((amount, index) => ({
    id: `${prefix}-${start + index}`, day: `2025-04-${String(index + 3).padStart(2, "0")}`, amount,
    category, party, title: [`${use} ${index + 1}`, `${useEn} ${index + 1}`], receipt: `${prefix}-${start + index}`,
  }));
}

const communityExpenses: Expense[] = [
  ...group("equipment", [72_000, 66_000, 82_000, 55_000, 68_000, 98_000], ["Oprema za radionice", "Workshop equipment"], "Studio Oprema", "OP", 101),
  ...group("services", [85_000, 90_000, 80_000, 95_000], ["Usluge za program", "Programme services"], "Studio Program", "US", 101),
  ...group("travel", [42_600, 49_000, 47_000], ["Prevoz učesnika", "Participant transport"], "Most prevoz", "PUT", 101),
  ...group("other", [47_000, 32_000], ["Materijal za učesnike", "Participant materials"], "Centar Most", "MAT", 101),
  lunch,
  { ...lunch, id: "ZJ-002", day: "2025-04-16", amount: 84_000, title: ["Radni sastanak sa partnerima", "Working meeting with partners"], receipt: "RG-126" },
  { ...lunch, id: "ZJ-003", day: "2025-04-19", amount: 74_400, title: ["Prijem projektnog tima", "Project team reception"], receipt: "RG-127" },
  { id: "ZJ-004", day: "2025-04-21", amount: 35_000, party: "Most servis", category: "other", title: ["Servis opreme", "Equipment maintenance"] },
  { id: "ZJ-005", day: "2025-04-22", amount: 40_000, party: "Atelje Centar", category: "other", title: ["Materijal za završnu radionicu", "Final workshop materials"] },
];

function sample(id: string, title: LocalizedText, budget: number, expenses: Expense[], status: ProjectSummary["status"] = "active"): Sample {
  const grant = projectGrant(title, budget);
  const header = "id,date,direction,amount,currency,party";
  const statement = [
    header, `GR-001,2025-04-01,inflow,${budget}.00,RSD,Fond za zajednicu`,
    ...expenses.map(e => `${e.id},${e.day},outflow,${e.amount}.00,RSD,${e.party}`),
  ].join("\n");
  const documents = [agreement(grant), ...expenses.flatMap(e => e.receipt ? [invoice(e, e.receipt)] : [])];
  if (id === primaryProjectId) documents.push(amendment("A-1", "2025-04-13", "travel", "clan-5", 240_000));
  return {
    id, grant, status, outflowMinor: expenses.reduce((sum, e) => sum + e.amount * 100, 0),
    rows: parseStatement(statement, "Bankovni izvod.pdf"), documents,
    titles: Object.fromEntries(expenses.map(e => [e.id, e.title])),
  };
}

const paymentRows = parseStatement(paymentDemoStatement(), "demo-uplate.csv");
const paymentSample: Sample = {
  id: paymentDemoProjectId, status: "active", rows: paymentRows, titles: {},
  grant: { ...starterGrant, title: "Demo uparivanja uplata", titleEn: "Payment matching demo" },
  documents: [demoDocument("ugovor")],
  outflowMinor: paymentRows.reduce((sum, row) => sum + (row.transaction.direction === "outflow" ? row.transaction.amountMinor : 0), 0),
};

export const sampleProjects = [
  sample(primaryProjectId, ["Zajednica 2025", "Community 2025"], 3_000_000, communityExpenses),
  sample("mladi-u-akciji", ["Mladi u akciji", "Youth in Action"], 1_500_000, [
    ...group("equipment", [280_000, 270_000], ["Oprema za obuku", "Training equipment"], "Studio Oprema", "MA-OP", 1),
    ...group("services", [230_000, 240_000], ["Mentorske usluge", "Mentoring services"], "Studio Program", "MA-US", 1),
  ]),
  sample("kultura-za-sve", ["Kultura za sve", "Culture for All"], 1_200_000, [
    ...group("equipment", [360_000, 360_000], ["Oprema za događaj", "Event equipment"], "Studio Oprema", "KS-OP", 1),
    ...group("services", [230_000, 250_000], ["Organizacija događaja", "Event organisation"], "Studio Program", "KS-US", 1),
  ], "completed"),
  paymentSample,
];

export function sampleFixture(id: OriginalDemoDocument) {
  switch (id) {
    case "racun-rucak": return invoice(lunch, "RG-125");
    case "racun-bez-kategorije":
    case "racun-pogresna-kategorija":
    case "racun-drugi": return demoInvoiceVariant(invoice(lunch, "RG-125"), id);
    case "aneks-vazeci": return amendment("A-2", "2025-04-10", "representation", "clan-2", 20_000);
    case "aneks-kasniji": return amendment("A-3", "2025-04-20", "representation", "clan-2", 20_000);
  }
}
