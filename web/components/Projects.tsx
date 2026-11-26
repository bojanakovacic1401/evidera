import { ChevronRight, ClipboardCheck, Landmark, Plus } from "lucide-react";
import { useState } from "react";
import type { ProjectInput, ProjectSummary } from "../../shared/contracts.ts";
import { percent } from "../labels.ts";
import { useLanguage } from "../language.tsx";
import { Modal, PageTitle, ProjectIcon } from "./UI.tsx";

export function ProjectList({ projects, onSelect, onCreate, disabled }: {
  projects: ProjectSummary[]; onSelect: (id: string) => void; onCreate: () => void; disabled: boolean;
}) {
  const { t, money } = useLanguage();
  return (
    <>
      <PageTitle title={t("Projekti", "Projects")} description={t("Upravljajte projektima i grantovima.", "Manage projects and grants.")}
        action={<button type="button" className="button primary" disabled={disabled} onClick={onCreate}><Plus size={17} /> {t("Novi projekat", "New project")}</button>} />
      <ul className="project-list">
        {projects.map((item, index) => (
          <li key={item.id}>
            <button type="button" className="surface project-row" disabled={disabled} onClick={() => onSelect(item.id)}>
              {index === 0 ? <ProjectIcon /> : (
                <span className="soft-icon">{item.status === "completed" ? <ClipboardCheck size={24} /> : <Landmark size={24} />}</span>
              )}
              <span className="project-copy"><strong>{t(item.grant.title, item.grant.titleEn)}</strong>
                <small>Grant: {money(item.grant.budgetMinor)} <i /> {t("Potrošeno:", "Spent:")} {percent(item.outflowMinor, item.grant.budgetMinor)}%</small>
              </span>
              <span className={`project-state ${item.status}`}>{item.status === "active" ? t("U toku", "Active") : t("Završen", "Completed")}</span>
              <ChevronRight size={22} strokeWidth={1.7} />
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

export function ProjectForm({ busy, onCreate, onClose, serverError }: {
  busy: boolean; serverError: string; onCreate: (input: ProjectInput) => Promise<boolean>; onClose: () => void;
}) {
  const { t } = useLanguage();
  const [invalidDates, setInvalidDates] = useState(false);
  return (
    <Modal title={t("Novi projekat", "New project")} onClose={onClose}>
      <form className="project-form" onSubmit={async event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const periodStart = String(data.get("periodStart"));
        const periodEnd = String(data.get("periodEnd"));
        if (periodEnd < periodStart) {
          setInvalidDates(true);
          return;
        }
        setInvalidDates(false);
        if (await onCreate({
          title: String(data.get("title")), organization: String(data.get("organization")), periodStart, periodEnd,
          budgetMinor: Math.round(Number(data.get("budget")) * 100),
        })) onClose();
      }}>
        <label>{t("Naziv projekta", "Project name")}<input name="title" required maxLength={100} placeholder={t("Naziv projekta", "Project name")} /></label>
        <label>{t("Organizacija", "Organisation")}<input name="organization" required maxLength={100} placeholder={t("Naziv organizacije", "Organisation name")} /></label>
        <label>{t("Ukupan grant (RSD)", "Total grant (RSD)")}<input type="number" name="budget" required min="0.01" max="1000000000" step="0.01" /></label>
        <div className="form-columns">
          <label>{t("Početak", "Start date")}<input type="date" name="periodStart" required /></label>
          <label>{t("Kraj", "End date")}<input type="date" name="periodEnd" required /></label>
        </div>
        {(invalidDates || serverError) && <p className="message error" role="alert">{invalidDates ? t(
          "Završni datum mora biti na dan početka ili kasnije.", "The end date must be on or after the start date.",
        ) : serverError}</p>}
        <div className="page-actions"><button type="submit" className="button primary" disabled={busy}>{t("Kreiraj projekat", "Create project")}</button></div>
      </form>
    </Modal>
  );
}
