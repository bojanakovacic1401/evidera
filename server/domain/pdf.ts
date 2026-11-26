import { fileURLToPath } from "node:url";
import type { Writable } from "node:stream";
import PDFDocument from "pdfkit";
import type { CaseView, Evidence, Snapshot } from "../../shared/contracts.ts";
import { categoryLabelsByLanguage, formatDate, formatMoney, translate } from "../../shared/language.ts";
import type { Language } from "../../shared/language.ts";

const font = fileURLToPath(new URL("../fonts/DejaVuSans.ttf", import.meta.url));

function start(output: Writable, title: string) {
  const pdf = new PDFDocument({ size: "A4", margin: 44, info: { Title: title, Author: "Evidera" } });
  pdf.pipe(output);
  pdf.font(font).fillColor("#156046").fontSize(10).text("Evidera");
  pdf.moveDown(0.8).fillColor("#102129").fontSize(20).text(title);
  pdf.moveDown(0.35);
  return pdf;
}

export function evidencePdf(title: string, fileName: string, evidence: Evidence[], output: Writable, language: Language = "sr") {
  const pdf = start(output, title);
  pdf.fontSize(10).fillColor("#536169").text(fileName);
  pdf.moveDown();
  for (const { location, locationEn, text } of evidence) {
    pdf.fontSize(9).fillColor("#156046").text(translate(language, location, locationEn));
    pdf.fontSize(10).fillColor("#102129").text(text);
    pdf.moveDown();
  }
  pdf.end();
}

function writeCase(pdf: PDFKit.PDFDocument, item: CaseView, language: Language) {
  const { transaction, assessment } = item;
  if (pdf.y > 680) pdf.addPage();
  const title = translate(language, item.title, item.titleEn);
  const category = categoryLabelsByLanguage[language][assessment.category ?? "other"];
  const date = language === "en" ? formatDate(language, transaction.date) : transaction.date;
  pdf.fontSize(11).fillColor("#102129").text(`${title} · ${formatMoney(language, transaction.amountMinor)}`);
  pdf.fontSize(9).fillColor("#536169").text(`${transaction.id} · ${date} · ${category}`);
  for (const source of assessment.evidence) {
    pdf.fontSize(8).text(`${source.fileName} · ${translate(language, source.location, source.locationEn)}`, { indent: 8 });
  }
  pdf.moveDown(0.8);
}

export function reportPdf(snapshot: Snapshot, output: Writable, language: Language = "sr") {
  const pdf = start(output, translate(language, "Nacrt izveštaja", "Draft report"));
  const { title, titleEn, organization, periodStart, periodEnd } = snapshot.grant;
  const period = language === "en" ? `${formatDate(language, periodStart)} – ${formatDate(language, periodEnd)}` : `${periodStart} – ${periodEnd}`;
  pdf.fontSize(13).text(translate(language, title, titleEn));
  pdf.fontSize(10).fillColor("#536169").text(`${organization} · ${period}`);
  pdf.moveDown();
  pdf.fontSize(12).fillColor("#156046").text(`${translate(language, "Ukupno u nacrtu", "Draft total")} ${formatMoney(language, snapshot.totals.draftMinor)}`);
  pdf.moveDown();
  const included = snapshot.cases.filter(item => item.confirmed && item.assessment.status === "approved");
  if (!included.length) pdf.fontSize(10).fillColor("#536169").text(
    translate(language, "Nema potvrđenih troškova u nacrtu.", "The draft has no confirmed expenses."),
  );
  for (const item of included) writeCase(pdf, item, language);
  pdf.end();
}
