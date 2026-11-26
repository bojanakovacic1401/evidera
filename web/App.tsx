import { ChevronRight, CircleHelp, FileText, Moon, Plus, Sun, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, ReactNode } from "react";
import { maxInvoicePdfBytes, paymentDemoProjectId } from "../shared/contracts.ts";
import type { DemoDocument, DocumentImportResult, EvidenceRef, PaymentDemoDocument, ProjectInput, ProjectSummary, Snapshot, WorkspaceActivity } from "../shared/contracts.ts";
import { LocalizedError } from "../shared/language.ts";
import type { LocalizedText } from "../shared/language.ts";
import { api, projectApi } from "./api.ts";
import { CaseDetails, ProcessPage } from "./components/CaseDetails.tsx";
import { ActivityList, Dashboard } from "./components/Dashboard.tsx";
import { Contract, Documents } from "./components/Documents.tsx";
import { EvidenceDialog } from "./components/EvidenceDialog.tsx";
import { Expenses, expenseFilters } from "./components/Expenses.tsx";
import type { ExpenseFilter } from "./components/Expenses.tsx";
import { ProjectForm, ProjectList } from "./components/Projects.tsx";
import { Reports } from "./components/Reports.tsx";
import { Shell } from "./components/Shell.tsx";
import type { Page, Theme } from "./components/Shell.tsx";
import { BrandMark, Modal, PageTitle } from "./components/UI.tsx";
import { caseLink } from "./labels.ts";
import { readPreference, useLanguage, writePreference } from "./language.tsx";

const pages = new Set<string>(["pregled", "troskovi", "dokumenti", "ugovor", "izvestaji", "projekti", "proces", "pomoc", "podesavanja"]);
interface Route { page: Page; filter: ExpenseFilter; caseId?: string; }
const readRoute = (): Route => {
  const [raw, slug] = window.location.hash.slice(1).split("/");
  const page = pages.has(raw) ? raw as Page : "pregled";
  if (page !== "troskovi" || !slug) return { page, filter: "svi" };
  let id: string;
  try { id = decodeURIComponent(slug); } catch { return { page, filter: "svi" }; }
  const filter = expenseFilters.find(item => item.id === id);
  return filter ? { page, filter: filter.id } : { page, filter: "svi", caseId: id };
};

type Overlay = { kind: "evidence"; evidence: EvidenceRef } | { kind: "add"; amendment: boolean }
  | { kind: "projects" } | { kind: "activity" } | null;
type ImportType = "csv" | "json" | "pdf";

const paymentFixtures: { id: PaymentDemoDocument; label: LocalizedText }[] = [
  { id: "uplata-referenca", label: ["Demo račun sa pozivom na broj u izvodu", "Demo invoice with a statement reference"] },
  { id: "uplata-izbor", label: ["Demo račun za izbor između dve uplate", "Demo invoice requiring a choice between payments"] },
  { id: "uplata-duplikat", label: ["Demo račun sa mogućom dvostrukom uplatom", "Demo invoice with a possible duplicate payment"] },
  { id: "uplata-rate", label: ["Demo račun plaćen u dve rate", "Demo invoice paid in two instalments"] },
];

function messageOf(error: unknown): LocalizedText {
  if (error instanceof LocalizedError) return error.text;
  if (error instanceof Error && error.message !== "Failed to fetch") return [error.message, error.message];
  return ["Server aplikacije Evidera trenutno nije dostupan.", "The Evidera server is currently unavailable."];
}

function AddDocument({ amendment, demo, starter, paymentDemo, onClose, chooseFile, addFixture }: {
  amendment: boolean; demo: boolean; starter: boolean; paymentDemo: boolean; onClose: () => void;
  chooseFile: (type: ImportType, amendment?: boolean) => void; addFixture: (id: DemoDocument) => void;
}) {
  const { t } = useLanguage();
  return (
    <Modal title={amendment ? t("Dodaj aneks", "Add amendment") : t("Dodaj dokument", "Add document")} onClose={onClose}>
      <div className="modal-options">
        <button type="button" onClick={() => chooseFile("json", amendment)}><Upload size={20} />
          <span><strong>{amendment ? t("Uvezi aneks (JSON)", "Import amendment (JSON)")
            : t("Uvezi račun, ugovor ili aneks (JSON)", "Import invoice, agreement or amendment (JSON)")}</strong></span><ChevronRight size={18} />
        </button>
        {!amendment && <button type="button" onClick={() => chooseFile("csv")}><Upload size={20} />
          <span><strong>{t("Uvezi bankovni izvod (CSV)", "Import bank statement (CSV)")}</strong></span><ChevronRight size={18} />
        </button>}
        {!amendment && <button type="button" onClick={() => chooseFile("pdf")}><Upload size={20} />
          <span><strong>{t("Uvezi tekstualni račun (PDF)", "Import text-based invoice (PDF)")}</strong></span><ChevronRight size={18} />
        </button>}
        {!amendment && paymentDemo && paymentFixtures.map(({ id, label }) => (
          <button key={id} type="button" onClick={() => addFixture(id)}><FileText size={20} />
            <span>{t(...label)}</span><ChevronRight size={18} />
          </button>
        ))}
        {demo && (
          <>
            {!amendment && <button type="button" onClick={() => addFixture("racun-rucak")}><FileText size={20} />
              <span>{t("Dodaj demo račun za ručak", "Add demo lunch invoice")}</span><ChevronRight size={18} /></button>}
            {!amendment && starter && <>
              <button type="button" onClick={() => addFixture("racun-bez-kategorije")}><FileText size={20} />
                <span>{t("Demo račun bez kategorije", "Demo invoice without category")}</span><ChevronRight size={18} />
              </button>
              <button type="button" onClick={() => addFixture("racun-pogresna-kategorija")}><FileText size={20} />
                <span>{t("Demo račun sa kategorijom Usluge", "Demo invoice marked Services")}</span><ChevronRight size={18} />
              </button>
            </>}
            {!amendment && <button type="button" onClick={() => addFixture("racun-drugi")}><FileText size={20} />
              <span>{t("Dodaj još jedan račun za istu uplatu", "Add another invoice for the same payment")}</span><ChevronRight size={18} />
            </button>}
            <button type="button" onClick={() => addFixture("aneks-vazeci")}><FileText size={20} />
              <span>{t(`Dodaj demo aneks od ${starter ? "10.11." : "10.04."}`,
                `Add demo amendment effective ${starter ? "10 Nov" : "10 Apr"}`)}</span><ChevronRight size={18} /></button>
            <button type="button" onClick={() => addFixture("aneks-kasniji")}><FileText size={20} />
              <span>{t(`Dodaj demo aneks od ${starter ? "20.11." : "20.04."}`,
                `Add demo amendment effective ${starter ? "20 Nov" : "20 Apr"}`)}</span><ChevronRight size={18} /></button>
          </>
        )}
      </div>
    </Modal>
  );
}

function Support({ page, snapshot, theme, busy, onTheme, loadDemo, reset, starter }: {
  page: "pomoc" | "podesavanja"; snapshot: Snapshot; theme: Theme; busy: boolean;
  onTheme: () => void; loadDemo: () => void; reset: () => void; starter: boolean;
}) {
  const { t, language, setLanguage } = useLanguage();
  if (page === "pomoc") {
    return (
      <>
        <PageTitle title={t("Pomoć", "Help")} description={t("Uvoz, provera i priprema izveštaja.", "Import documents, review expenses and prepare a report.")} />
        <ul className="project-list support-links">
          <li><a className="surface project-row" href="#proces"><CircleHelp size={23} /> {t("Proces provere troškova", "Expense review process")} <ChevronRight size={19} /></a></li>
          <li><a className="surface project-row" href="#dokumenti"><Upload size={23} /> {t("Uvoz izvoda i dokumenata", "Import statements and documents")} <ChevronRight size={19} /></a></li>
          <li><a className="surface project-row" href="#izvestaji"><FileText size={23} /> {t("Nacrt za donatora", "Draft donor report")} <ChevronRight size={19} /></a></li>
        </ul>
        <section className="surface settings-panel"><h2>{t("Formati za uvoz", "Import formats")}</h2>
          <p>{t("Izvod koristi CSV kolone", "Statements use the CSV columns")} <code>id,date,direction,amount,currency,party</code>. {t(
            "Dodaj opcionalnu kolonu reference za poziv na broj. Primeri dokumenata su u folderu",
            "Add the optional reference column for the payment reference. Document examples are in",
          )} <code>data</code>.</p>
          <p>{t("Možeš da uvezeš i tekstualni PDF račun sa brojem računa, dobavljačem, datumom izdavanja i ukupnim iznosom u RSD.",
            "You can also import a text-based PDF invoice with the invoice number, supplier, issue date and total amount in RSD.")}</p>
        </section>
      </>
    );
  }
  return (
    <>
      <PageTitle title={t("Podešavanja", "Settings")} description={t(
        "Jezik, izgled i režim provere projekta.", "Language, appearance and project review mode.",
      )} />
      <div className="settings-grid">
        <section className="surface settings-panel">
          <h2 id="language-heading">{t("Jezik", "Language")}</h2>
          <div className="page-actions" role="group" aria-labelledby="language-heading">
            <button type="button" lang="sr-Latn" aria-pressed={language === "sr"}
              className={`button ${language === "sr" ? "primary" : "secondary"}`}
              onClick={() => setLanguage("sr")}>Srpski</button>
            <button type="button" lang="en" aria-pressed={language === "en"}
              className={`button ${language === "en" ? "primary" : "secondary"}`}
              onClick={() => setLanguage("en")}>English</button>
          </div>
        </section>
        <section className="surface settings-panel">
          <h2>{t("Tema", "Theme")}</h2>
          <button type="button" className="button secondary" onClick={onTheme}>{theme === "light" ? <Moon size={17} /> : <Sun size={17} />}
            {theme === "light" ? t("Uključi tamnu temu", "Switch to dark theme") : t("Uključi svetlu temu", "Switch to light theme")}</button>
        </section>
        <section className="surface settings-panel">
          <h2>{snapshot.ai.available ? t("AI režim je dostupan", "AI mode is available") : t("Lokalni demo", "Local demo")}</h2>
          {snapshot.ai.available ? <p>Model {snapshot.ai.model}. {t(
            "Pokreni ga u istoriji provere odabranog troška.", "Run it from the review history of an expense.",
          )}</p> : <p>{t("Za AI proveru podesi provajdera u serverskom fajlu", "To use AI reviews, configure your provider in the server file")} <code>.env</code>, {t(
            "postavi", "set",
          )} <code>NAMENSKI_AI_ENABLED=1</code> {t("i ponovo pokreni server. JigJoy koristi", "and restart the server. JigJoy uses")} <code>JIGJOY_DEPLOYMENT_URL</code> {t("i", "and")} <code>JIGJOY_API_KEY</code>.</p>}
          <a className="text-button" href="#proces">{t("Pogledaj proces provere", "See the review process")} <ChevronRight size={15} /></a>
        </section>
        <section className="surface settings-panel">
          <h2>{t("Demo podaci", "Demo data")}</h2>
          <p>{t("Promene važe dok je server pokrenut.", "Changes are saved for the current server session.")}</p>
          <div className="page-actions">
            {(starter || snapshot.projectId === paymentDemoProjectId || snapshot.projectId === "zajednica-2025"
              || snapshot.projectId === "mladi-u-akciji" || snapshot.projectId === "kultura-za-sve") &&
              <button type="button" className="button primary" disabled={busy || snapshot.demoLoaded} onClick={loadDemo}>{t("Učitaj demo", "Load demo")}</button>}
            <button type="button" className="button secondary" disabled={busy} onClick={reset}>{t("Resetuj trenutni projekat", "Reset current project")}</button>
          </div>
        </section>
      </div>
    </>
  );
}

export function App() {
  const { t } = useLanguage();
  const [route, setRoute] = useState(readRoute);
  const [theme, setTheme] = useState<Theme>(() => readPreference("namenski:theme") === "dark" ? "dark" : "light");
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [projectId, setProjectId] = useState("");
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [readActivityIds, setReadActivityIds] = useState<Record<string, string>>({});
  const [error, setError] = useState<LocalizedText | null>(null);
  const [busy, setBusy] = useState<LocalizedText | null>(null);
  const [notice, setNotice] = useState<LocalizedText | null>(null);
  const [reload, setReload] = useState(0);
  const inFlight = useRef(false);
  const csvInput = useRef<HTMLInputElement>(null);
  const jsonInput = useRef<HTMLInputElement>(null);
  const pdfInput = useRef<HTMLInputElement>(null);
  const onlyAmendment = useRef(false);

  const readActivityKey = `namenski:read-activity:${projectId}`;
  const latestActivityId = snapshot?.projectId === projectId ? snapshot.activity[0]?.id : undefined;
  const activityOpen = overlay?.kind === "activity";
  const hasUnreadActivity = latestActivityId !== undefined
    && latestActivityId !== (readActivityIds[projectId] ?? readPreference(readActivityKey));

  useEffect(() => {
    if (!activityOpen || !latestActivityId || !hasUnreadActivity) return;
    setReadActivityIds(previous => ({ ...previous, [projectId]: latestActivityId }));
    writePreference(readActivityKey, latestActivityId);
  }, [activityOpen, hasUnreadActivity, latestActivityId, projectId, readActivityKey]);

  useEffect(() => {
    function onHashChange() {
      setRoute(readRoute());
      window.scrollTo(0, 0);
    }
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    writePreference("namenski:theme", theme);
  }, [theme]);

  useEffect(() => {
    const controller = new AbortController();
    api.projects(controller.signal).then(({ projects: catalog, defaultProjectId }) => {
      if (controller.signal.aborted) return;
      setProjects(catalog);
      const previous = readPreference("namenski:project");
      setProjectId(catalog.some(entry => entry.id === previous) ? previous! : defaultProjectId);
    }).catch(cause => { if (!controller.signal.aborted) setError(messageOf(cause)); });
    return () => controller.abort();
  }, [reload]);

  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    projectApi(projectId).snapshot(controller.signal).then(result => {
      if (!controller.signal.aborted) setSnapshot(result);
    }).catch(cause => { if (!controller.signal.aborted) setError(messageOf(cause)); });
    return () => controller.abort();
  }, [projectId, reload]);

  const actions = projectApi(projectId);
  const starter = projectId === "starter";
  const paymentDemo = projectId === paymentDemoProjectId;
  const fixtureAvailable = starter || projectId === "zajednica-2025";

  function navigate(href: string) { window.location.hash = href.slice(1); }
  function closeOverlay() { setOverlay(null); }
  function showEvidence(evidence: EvidenceRef) { setOverlay({ kind: "evidence", evidence }); }
  function changeTheme() { setTheme(current => current === "dark" ? "light" : "dark"); }

  function selectProject(id: string) {
    closeOverlay();
    setError(null);
    setNotice(null);
    if (id !== projectId) {
      setSnapshot(undefined);
      setProjectId(id);
      writePreference("namenski:project", id);
    }
    navigate("#pregled");
  }

  async function update(label: LocalizedText, action: () => Promise<Snapshot>, success?: LocalizedText): Promise<boolean> {
    if (inFlight.current) return false;
    inFlight.current = true;
    setBusy(label);
    setError(null);
    setNotice(null);
    try {
      const next = await action();
      setSnapshot(next);
      setProjects(items => items.map(item => item.id === next.projectId ? { ...item, outflowMinor: next.totals.outflowMinor } : item));
      if (success) setNotice(success);
      return true;
    } catch (cause) {
      setError(messageOf(cause));
      return false;
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  function chooseFile(type: ImportType, amendment = false) {
    closeOverlay();
    if (type === "csv") csvInput.current?.click();
    else if (type === "pdf") pdfInput.current?.click();
    else {
      onlyAmendment.current = amendment;
      jsonInput.current?.click();
    }
  }

  function documentImported(result: DocumentImportResult) {
    const { added, reviewedCaseIds } = result.documentImport;
    const count = reviewedCaseIds.length;
    if (!added) setNotice(["Dokument je već u projektu.", "This document is already in the project."]);
    else if (count) setNotice([
      `Dokument je dodat. Automatski provereni troškovi (${count}).`,
      `Document added. Expenses reviewed automatically (${count}).`,
    ]);
    else setNotice(["Dokument je dodat. Trenutno nema troškova za ponovnu proveru.", "Document added. No expenses need a new review."]);
    return result;
  }

  function readFile(event: ChangeEvent<HTMLInputElement>, type: ImportType) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    void update(type === "csv" ? ["Učitavanje izvoda…", "Importing statement…"] : ["Uvoz i provera dokumenta…", "Importing and reviewing document…"], async () => {
      if (file.size > (type === "pdf" ? maxInvoicePdfBytes : 256_000)) {
        throw new LocalizedError(["Dokument je prevelik za uvoz.", "This file is too large to import."]);
      }
      if (type === "pdf") return documentImported(await actions.addInvoicePdf(file));
      const text = await file.text();
      if (type === "csv") {
        const result = await actions.importStatement(text, file.name);
        setNotice(result.added ? [`Broj novih transakcija: ${result.added}.`, `New transactions (${result.added}).`]
          : ["Ovaj izvod ne sadrži nove transakcije.", "This statement contains no new transactions."]);
        return result.snapshot;
      }
      let source: unknown;
      try { source = JSON.parse(text.replace(/^\uFEFF/, "")); }
      catch { throw new LocalizedError(["Fajl ne sadrži ispravan JSON.", "This file does not contain valid JSON."]); }
      if (!source || typeof source !== "object" || Array.isArray(source)) {
        throw new LocalizedError(["Dokument mora da bude JSON objekat.", "The document must be a JSON object."]);
      }
      if (onlyAmendment.current && (!("kind" in source) || source.kind !== "amendment")) {
        throw new LocalizedError(["Izaberi JSON dokument vrste amendment.", "Choose a JSON document of kind amendment."]);
      }
      return documentImported(await actions.addDocument({ ...source, fileName: "fileName" in source ? source.fileName : file.name }));
    });
  }

  function addFixture(id: DemoDocument) {
    closeOverlay();
    void update(["Provera sa novim dokumentom…", "Reviewing the new document…"], async () => documentImported(await actions.demoDocument(id)));
  }

  async function createProject(input: ProjectInput) {
    if (inFlight.current) return false;
    inFlight.current = true;
    setBusy(["Kreiranje projekta…", "Creating project…"]);
    setError(null);
    try {
      const created = await api.createProject(input);
      setProjects(items => [...items, created]);
      selectProject(created.id);
      return true;
    } catch (cause) {
      setError(messageOf(cause));
      return false;
    } finally {
      setBusy(null);
      inFlight.current = false;
    }
  }

  if (!snapshot || snapshot.projectId !== projectId) {
    return (
      <main className="load-screen surface">
        <BrandMark /><h1>Evidera</h1>
        {error ? <><p role="alert">{t(...error)}</p><button type="button" className="button primary" onClick={() => {
          setError(null); setReload(value => value + 1);
        }}>{t("Pokušaj ponovo", "Try again")}</button></> : <p role="status">{t("Učitavanje projekta…", "Loading project…")}</p>}
      </main>
    );
  }

  const onActivity = () => setOverlay({ kind: "activity" });
  function openActivity(event: WorkspaceActivity) {
    if (event.documentId) {
      const document = snapshot!.documents.find(item => item.id === event.documentId);
      if (document?.evidence[0]) { showEvidence(document.evidence[0]); return; }
    }
    closeOverlay();
    if (event.caseId) navigate(caseLink(event.caseId));
  }

  const feedback = <>
    {error && <p role="alert" className="message error">{t(...error)}</p>}
    {!error && notice && <p role="status" className="message success">{t(...notice)}</p>}
  </>;
  const current = route.caseId ? snapshot.cases.find(item => item.transaction.id === route.caseId) : undefined;
  const paymentReview = current && snapshot.paymentReviews.find(review =>
    review.selected.includes(current.transaction.id) || (review.status !== "linked"
      && review.candidates.some(candidate => candidate.id === current.transaction.id)));
  const blocking = Boolean(busy);
  let content: ReactNode;
  const documentProps = { snapshot, onOpen: showEvidence, disabled: blocking };
  switch (route.page) {
    case "pregled": content = <Dashboard snapshot={snapshot} onActivity={onActivity} onOpen={openActivity} />; break;
    case "troskovi":
      content = <Expenses key={projectId} snapshot={snapshot} filter={route.filter} onImport={() => chooseFile("csv")} disabled={blocking} />;
      break;
    case "dokumenti":
      content = <Documents {...documentProps} demoPdf={paymentDemo ? actions.demoInvoicePdf : undefined}
        onAdd={() => setOverlay({ kind: "add", amendment: false })}
        onPaymentDecision={(invoiceId, decision) => void update(["Provera izabranih uplata…", "Reviewing selected payments…"],
          () => actions.resolvePayment(invoiceId, decision), ["Uplate su povezane sa računom.", "Payments linked to the invoice."])} />; break;
    case "ugovor":
      content = <Contract {...documentProps} onAdd={() => setOverlay({ kind: "add", amendment: true })} />; break;
    case "izvestaji":
      content = <Reports key={projectId} snapshot={snapshot} busy={blocking}
        onCommit={entries => update(["Priprema nacrta…", "Preparing draft…"], () => actions.setDraft(entries))} />;
      break;
    case "projekti":
      content = <ProjectList projects={projects.filter(item => item.id !== "starter" || starter)}
        onSelect={selectProject} onCreate={() => { setError(null); setOverlay({ kind: "projects" }); }} disabled={blocking} />;
      break;
    case "proces":
      content = <ProcessPage snapshotMode={snapshot.ai.available
        ? t("AI provera je dostupna u istoriji troška.", "AI mode is available in the expense review history.")
        : t("Aktivan je lokalni demo.", "Local demo mode is active.")} />;
      break;
    case "pomoc":
    case "podesavanja":
      content = <Support page={route.page} snapshot={snapshot} theme={theme} busy={blocking} onTheme={changeTheme}
        loadDemo={() => void update(["Učitavanje demoa…", "Loading demo…"], actions.loadDemo)}
        reset={() => {
          if (window.confirm(t("Resetovanje uklanja podatke trenutnog projekta za ovu sesiju. Želiš da nastaviš?",
            "Resetting clears the current project for this session. Continue?"))) {
            void update(["Resetovanje projekta…", "Resetting project…"], actions.reset);
          }
        }} starter={starter} />;
      break;
  }
  return (
    <>
      <a href="#glavni-sadrzaj" className="skip-link"
        onClick={event => {
          event.preventDefault();
          const main = document.getElementById("glavni-sadrzaj");
          main?.setAttribute("tabindex", "-1");
          main?.focus();
        }}>{t("Preskoči na sadržaj", "Skip to content")}</a>
      {current ? (
        <CaseDetails key={`${projectId}:${current.transaction.id}`} item={current} busy={blocking} busyMessage={busy ? t(...busy) : ""}
          aiAvailable={snapshot.ai.available} evidence={snapshot.documents.flatMap(item => item.evidence)} onEvidence={showEvidence}
          feedback={feedback} paymentReview={paymentReview} onAddInvoice={() => setOverlay({ kind: "add", amendment: false })}
          onInvoiceDecision={decision => void update(["Provera odluke…", "Reviewing decision…"],
            () => actions.resolveInvoice(current.transaction.id, decision), ["Odluka je sačuvana.", "Decision saved."])}
          onReview={mode => void update(["Provera troška je u toku…", "Reviewing expense…"], () => actions.review(current.transaction.id, mode))}
          onConfirm={() => void update(["Uvrštavanje troška…", "Adding expense…"], () => actions.confirm(current.transaction.id, current.revision),
            ["Trošak je uvršten u nacrt.", "Expense added to the draft."])}
          onExclude={() => void update(["Izostavljanje troška…", "Excluding expense…"], () => actions.exclude(current.transaction.id, current.revision),
            ["Trošak je izostavljen iz nacrta.", "Expense excluded from the draft."])}
          onSaveNote={note => update(["Čuvanje napomene…", "Saving note…"], () => actions.note(current.transaction.id, note),
            ["Napomena je sačuvana.", "Note saved."])} />
      ) : (
        <Shell page={route.page} snapshot={snapshot} projects={projects} theme={theme} busy={blocking}
          hasUnreadActivity={hasUnreadActivity && !activityOpen}
          onProject={selectProject} onTheme={changeTheme} onActivity={onActivity}>
          {feedback}
          {busy && <p role="status" className="message">{t(...busy)}</p>}
          {route.caseId && <p role="alert" className="message error">{t(
            "Traženi trošak nije pronađen u ovom projektu.", "This expense could not be found in the current project.",
          )}</p>}
          {starter && !snapshot.demoLoaded && route.page === "pregled" && (
            <div className="starter-action"><button type="button" className="button primary" disabled={blocking}
              onClick={() => void update(["Učitavanje demoa…", "Loading demo…"], actions.loadDemo)}><Plus size={18} /> {t("Učitaj demo", "Load demo")}</button></div>
          )}
          {content}
        </Shell>
      )}
      <input type="file" ref={csvInput} hidden accept=".csv,text/csv" aria-label={t("CSV izvod", "CSV statement")} onChange={event => readFile(event, "csv")} />
      <input type="file" ref={jsonInput} hidden accept=".json,application/json" aria-label={t("JSON dokument", "JSON document")} onChange={event => readFile(event, "json")} />
      <input type="file" ref={pdfInput} hidden accept=".pdf,application/pdf" aria-label={t("PDF račun", "PDF invoice")} onChange={event => readFile(event, "pdf")} />
      {overlay?.kind === "evidence" && <EvidenceDialog key={overlay.evidence.id} reference={overlay.evidence} projectId={projectId} dismiss={closeOverlay} />}
      {overlay?.kind === "add" && <AddDocument amendment={overlay.amendment} demo={fixtureAvailable}
        starter={starter} paymentDemo={paymentDemo} onClose={closeOverlay} chooseFile={chooseFile} addFixture={addFixture} />}
      {overlay?.kind === "projects" && <ProjectForm busy={blocking} serverError={error ? t(...error) : ""} onCreate={createProject} onClose={closeOverlay} />}
      {overlay?.kind === "activity" && <Modal title={t("Sve aktivnosti", "All activity")} onClose={closeOverlay}><ActivityList events={snapshot.activity} onOpen={openActivity} /></Modal>}
    </>
  );
}
