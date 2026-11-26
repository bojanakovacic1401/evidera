import { createHash } from "node:crypto";
import { getDocumentProxy } from "unpdf";
import { maxInvoicePdfBytes } from "../../shared/contracts.ts";
import { normalizeParty, parseDocument } from "./documents.ts";
import { InputError } from "./errors.ts";
import { parseAmountMinor } from "./money.ts";

const maxPages = 12;
const maxPageText = 20_000;

const label = (names: string) => new RegExp("^(?:" + names + ")(?:\\s*[:#]\\s*|\\s+)(.+)$", "i");
const labels = {
  number: label("broj računa|broj fakture|invoice (?:number|no\\.?)"),
  party: label("dobavljač|izdavalac|supplier"),
  date: label("datum izdavanja|datum računa|invoice date"),
  total: label("ukupno za uplatu|iznos za uplatu|ukupno sa PDV-om|total due|amount due"),
  simplerTotal: /^ukupno\s*:\s*(.+)$/i,
  currency: label("valuta|currency"),
  description: label("opis stavke|opis|description"),
};

function invalidPdf() {
  return new InputError(["Izaberi čitljiv, nezaštićen PDF račun.", "Choose a readable invoice PDF without password protection."]);
}

async function pdfLines(contents: Uint8Array) {
  if (contents.byteLength > maxInvoicePdfBytes) throw new InputError(["PDF je veći od 2 MB.", "The PDF is larger than 2 MB."], 413);
  if (new TextDecoder().decode(contents.subarray(0, 5)) !== "%PDF-") throw invalidPdf();
  const document = await getDocumentProxy(Uint8Array.from(contents), {
    stopAtErrors: true, maxImageSize: 16_777_216, disableFontFace: true, useSystemFonts: false,
  }).catch(() => { throw invalidPdf(); });
  try {
    if (document.numPages > maxPages) {
      throw new InputError(["Podržani su PDF računi do 12 strana.", "Invoice PDFs can have up to 12 pages."]);
    }
    const pages: string[][] = [];
    for (let i = 1; i <= document.numPages; i++) {
      const page = await document.getPage(i);
      const { items } = await page.getTextContent();
      const lines: string[] = [];
      let line = "";
      let y: number | undefined;
      let size = 0;
      for (const item of items) {
        if (!("str" in item)) continue;
        size += item.str.length;
        if (size > maxPageText) throw new InputError(["PDF strana sadrži previše teksta.", "A PDF page contains too much text."]);
        const baseline = item.transform[5];
        if (line && y !== undefined && Math.abs(y - baseline) > 2) {
          lines.push(line.trim());
          line = "";
        }
        if (item.str.trim()) line += (line ? " " : "") + item.str.trim();
        y = baseline;
        if (item.hasEOL && line) {
          lines.push(line);
          line = "";
        }
      }
      if (line) lines.push(line);
      pages.push(lines.map(text => text.normalize("NFC")));
    }
    return pages;
  } catch (error) {
    if (error instanceof InputError) throw error;
    throw invalidPdf();
  } finally {
    await document.loadingTask.destroy();
  }
}

function field(pattern: RegExp, lines: string[]) {
  const values = new Set(lines.flatMap(line => {
    const match = pattern.exec(line);
    return match ? [match[1].trim()] : [];
  }));
  return values.size === 1 ? [...values][0] : undefined;
}

function dateFromPdf(value: string) {
  const local = /^(\d{1,2})\.(\d{1,2})\.(\d{4})\.?$/.exec(value.replace(/\s/g, ""));
  if (!local) return value;
  const [, day, month, year] = local;
  return year + "-" + month.padStart(2, "0") + "-" + day.padStart(2, "0");
}

function amountFromPdf(value: string, currency?: string): number | null {
  const rsd = /^(?:RSD|DIN\.?)\s*|\s*(?:RSD|DIN\.?)$/gi;
  const number = value.replace(rsd, "");
  if ((currency && !/^(?:RSD|DIN\.?)$/i.test(currency)) || (number === value && !currency)) return null;
  const compact = number.replace(/\s/g, "");
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(compact)) {
    return parseAmountMinor(compact.replaceAll(".", "").replace(",", "."));
  }
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(compact)) {
    return parseAmountMinor(compact.replaceAll(",", ""));
  }
  return parseAmountMinor(compact.replace(",", "."));
}

function sourcePages(extracted: string[][]) {
  return extracted.flatMap((lines, pageIndex) => {
    const chunks: string[] = [];
    let chunk = "";
    for (const line of lines) {
      if (chunk && chunk.length + line.length + 1 > 2_000) {
        chunks.push(chunk);
        chunk = "";
      }
      if (line.length > 2_000) throw new InputError(["PDF sadrži red duži od 2.000 znakova.", "A PDF line is longer than 2,000 characters."]);
      chunk += (chunk ? "\n" : "") + line;
    }
    if (chunk) chunks.push(chunk);
    return chunks.length ? [{ page: pageIndex + 1, anchors: chunks.map((text, index) => ({ id: "p" + (pageIndex + 1) + "-" + (index + 1), text })) }] : [];
  });
}

export async function parseInvoicePdf(contents: Uint8Array, fileName: string) {
  const extracted = await pdfLines(contents);
  const lines = extracted.flat();
  if (!lines.length) throw new InputError(["PDF nema tekstualni sloj. Uvezi tekstualni PDF ili JSON račun.",
    "The PDF has no text layer. Import a text-based PDF or a JSON invoice."]);

  const number = field(labels.number, lines);
  const party = field(labels.party, lines);
  const issueDate = field(labels.date, lines);
  const exactTotals = lines.filter(line => labels.total.test(line));
  const total = exactTotals.length ? field(labels.total, exactTotals) : field(labels.simplerTotal, lines);
  const amountMinor = total && amountFromPdf(total, field(labels.currency, lines));
  if (!number || !party || !issueDate || !amountMinor) {
    throw new InputError(["U PDF-u su potrebna jednoznačna polja Broj računa, Dobavljač, Datum izdavanja i Ukupno sa valutom RSD.",
      "The PDF needs unambiguous Invoice number, Supplier, Invoice date and Total due in RSD fields."]);
  }

  const issuedOn = dateFromPdf(issueDate);
  const key = JSON.stringify([normalizeParty(party), number.toLocaleUpperCase("sr-Latn"), issuedOn.slice(0, 4)]);
  const id = "pdf-" + createHash("sha256").update(key).digest("hex").slice(0, 24);
  const pages = sourcePages(extracted);
  const anchors = pages.flatMap(page => page.anchors);
  const description = field(labels.description, lines);
  const anchor = anchors.find(candidate => description && candidate.text.includes(description)) ?? anchors[0];
  return parseDocument({
    kind: "invoice", id, invoiceNumber: number, title: description?.slice(0, 160) ?? number, fileName, issuedOn,
    party, amountMinor, currency: "RSD", pages, anchorId: anchor.id,
  });
}
