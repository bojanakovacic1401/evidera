import { CsvError } from "csv-parse";
import { parse } from "csv-parse/sync";
import { z } from "zod";
import type { Evidence, Transaction } from "../../shared/contracts.ts";
import { InputError } from "./errors.ts";
import { parseAmountMinor } from "./money.ts";

export const statementHeaders = ["id", "date", "direction", "amount", "currency", "party"];
export const sourceIdSchema = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/);
export const maxTransactions = 500;

const statementRow = z.object({
  id: sourceIdSchema,
  date: z.iso.date(),
  direction: z.enum(["inflow", "outflow"]),
  amountMinor: z.number().int().positive(),
  currency: z.literal("RSD"),
  party: z.string().min(1).max(160).regex(/^[^\r\n]+$/),
  reference: z.string().min(1).max(160).regex(/^[^\u0000-\u001f]+$/).optional(),
});

export interface BankRecord {
  transaction: Transaction;
  evidence: Evidence;
}

interface ParsedRow {
  record: string[];
  raw: string;
  info: { lines: number };
}

export function parseStatement(csvText: string, fileName = "izvod.csv"): BankRecord[] {
  let rows: ParsedRow[];
  try {
    rows = parse(csvText, {
      bom: true,
      info: true,
      raw: true,
      skip_empty_lines: true,
      trim: true,
      max_record_size: 2_048,
    }) as unknown as ParsedRow[]; // The raw/info options wrap each parsed record.
  } catch (error) {
    const line = error instanceof CsvError ? error.lines : undefined;
    throw new InputError(line
      ? [`CSV izvod ima neispravan format (red ${line}).`, `The CSV statement is malformed (line ${line}).`]
      : ["CSV izvod ima neispravan format.", "The CSV statement is malformed."]);
  }

  const headers = rows[0]?.record;
  const hasReference = headers?.length === statementHeaders.length + 1 && headers.at(-1) === "reference";
  if (headers?.length !== statementHeaders.length + Number(hasReference) || !statementHeaders.every((name, index) => headers[index] === name)) {
    const header = statementHeaders.join(",");
    throw new InputError([`Koristi CSV zaglavlje ${header} ili ${header},reference.`,
      `Use the CSV header ${header} or ${header},reference.`]);
  }
  if (rows.length < 2 || rows.length > maxTransactions + 1) {
    throw new InputError([`Izvod mora da ima između 1 i ${maxTransactions} transakcija.`,
      `The statement must contain between 1 and ${maxTransactions} transactions.`]);
  }

  return rows.slice(1).map(({ record, raw, info }) => {
    const [id, date, direction, amount, currency, party, reference] = record;
    const row = statementRow.safeParse({
      id, date, direction, amountMinor: parseAmountMinor(amount), currency, party, ...(reference ? { reference } : {}),
    });
    if (!row.success) {
      const field = String(row.error.issues[0]?.path[0] ?? "");
      throw new InputError([`Neispravna vrednost u redu ${info.lines} (${field}).`, `Invalid value on line ${info.lines} (${field}).`]);
    }

    return {
      transaction: row.data,
      evidence: {
        id: `bank:${id}`,
        kind: "bank",
        fileName,
        location: `Red ${info.lines}`,
        locationEn: `Line ${info.lines}`,
        text: raw.replace(/^[\r\n]+|[\r\n]+$/g, ""),
      },
    };
  });
}

export function mergeStatement(existing: Map<string, BankRecord>, imported: BankRecord[]) {
  const next = new Map(existing);
  for (const row of imported) {
    const id = row.transaction.id;
    const previous = next.get(id);
    if (!previous) {
      next.set(id, row);
    } else if (JSON.stringify(previous.transaction) !== JSON.stringify(row.transaction)) {
      throw new InputError([`Transakcija ${id} već postoji sa drugačijim podacima.`, `Transaction ${id} already exists with different data.`], 409);
    }
  }
  if (next.size > maxTransactions) {
    throw new InputError([`Radni prostor može da sadrži do ${maxTransactions} transakcija.`,
      `The workspace can contain up to ${maxTransactions} transactions.`]);
  }
  return next;
}
