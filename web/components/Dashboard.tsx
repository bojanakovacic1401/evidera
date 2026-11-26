import {
  ArrowRight, ChartNoAxesColumnIncreasing, CircleCheck, Clock3, Coins, FileText, RefreshCw, SquareCheckBig, TriangleAlert,
} from "lucide-react";
import { categories } from "../../shared/contracts.ts";
import type { Snapshot, WorkspaceActivity } from "../../shared/contracts.ts";
import { percent } from "../labels.ts";
import { useLanguage } from "../language.tsx";
import { PageTitle } from "./UI.tsx";

const palette = ["#0d5b3a", "#398b55", "#9fb980", "#c5d8b6", "#a9cbb7"];

export function ActivityList({ events, onOpen }: { events: WorkspaceActivity[]; onOpen: (event: WorkspaceActivity) => void }) {
  const { t, relativeTime } = useLanguage();
  if (!events.length) return <p className="empty-inline">{t(
    "Aktivnosti će se prikazati kada dodaš dokument ili proveriš trošak.",
    "Activity will appear when you add a document or review an expense.",
  )}</p>;
  return (
    <ul className="activity-list">
      {events.map(event => {
        const Icon = event.kind === "review" ? RefreshCw : event.kind === "draft" ? SquareCheckBig : FileText;
        return (
          <li key={event.id}>
            <button type="button" className="activity-row" onClick={() => onOpen(event)}>
              <span className="soft-icon"><Icon size={20} strokeWidth={1.8} /></span>
              <span className="activity-copy"><strong>{t(event.title, event.titleEn)}</strong>
                <small>{t(event.description, event.descriptionEn)}</small></span>
              <time dateTime={new Date(event.timestamp).toISOString()}>{relativeTime(event.timestamp)}</time>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function SpendingChart({ snapshot }: { snapshot: Snapshot }) {
  const { t, money, number, categoryLabels } = useLanguage();
  const total = snapshot.totals.outflowMinor;
  const byCategory = new Map(categories.map(category => [category, 0]));
  for (const item of snapshot.cases) {
    if (item.transaction.direction === "outflow") {
      const category = item.assessment.category ?? "other";
      byCategory.set(category, (byCategory.get(category) ?? 0) + item.transaction.amountMinor);
    }
  }
  let start = 0;
  const legend = categories.map((category, index) => {
    const amount = byCategory.get(category) ?? 0;
    const end = start + (total ? 100 * amount / total : 0);
    const slice = `${palette[index]} ${start}% ${end}%`;
    start = end;
    return { category, color: palette[index], amount, slice };
  });
  return (
    <section className="surface chart-card">
      <h2>{t("Struktura troškova", "Spending breakdown")}</h2>
      <div className="chart-layout">
        <div className="donut" style={{ background: total ? `conic-gradient(${legend.map(item => item.slice).join(", ")})` : "var(--track)" }}
          role="img" aria-label={t("Ukupni troškovi", "Total expenses") + " " + money(total)}>
          <div><strong>{number(total / 100)}</strong><span>RSD</span></div>
        </div>
        <ul className="chart-legend">
          {legend.map(({ category, color, amount }) => (
            <li key={category}><i style={{ background: color }} /><span>{categoryLabels[category]}</span><strong>{percent(amount, total)}%</strong></li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function Dashboard({ snapshot, onActivity, onOpen }: {
  snapshot: Snapshot;
  onActivity: () => void;
  onOpen: (event: WorkspaceActivity) => void;
}) {
  const { t, money } = useLanguage();
  const spend = snapshot.totals.outflowMinor;
  const grant = snapshot.grant.budgetMinor;
  const rate = percent(spend, grant);
  const approved = snapshot.cases.filter(item => item.assessment.status === "approved").length;
  const deviations = snapshot.cases.filter(item => item.assessment.status === "over_limit" || item.assessment.status === "outside_grant").length;
  const pending = snapshot.cases.filter(item => item.assessment.status === "needs_review").length;
  const metrics = [
    { label: t("Ukupan grant", "Total grant"), value: money(grant), Icon: Coins, tone: "grant" },
    { label: t("Potrošeno", "Spent"), value: money(spend), Icon: ChartNoAxesColumnIncreasing, tone: "spent" },
    { label: t("Usklađeni troškovi", "Expenses within limits"), value: approved, Icon: CircleCheck, tone: "approved", href: "#troskovi/usklađeni" },
    { label: t("Odstupanja", "Exceptions"), value: deviations, Icon: TriangleAlert, tone: "warning", href: "#troskovi/odstupanja" },
    { label: t("U proveri", "Needs review"), value: pending, Icon: Clock3, tone: "pending", href: "#troskovi/provera" },
  ];

  return (
    <>
      <PageTitle title={t("Pregled projekta", "Project overview")} description={t(
        "Status potrošnje, usklađenost sa ugovorom i naredni koraci.", "Grant spending, agreement compliance and next steps.",
      )} />
      <section className="metric-grid" aria-label={t("Sažetak projekta", "Project summary")}>
        {metrics.map(({ label, value, Icon, tone, href }) => {
          const content = (
            <>
              <Icon className="metric-icon" size={28} strokeWidth={1.9} />
              <span className="metric-label">{label}</span>
              <div className="metric-value"><strong>{value}</strong>{tone === "spent" && <b>{rate}%</b>}</div>
              {tone === "spent" && (
                <div className="progress-track" role="progressbar" aria-label={t("Potrošeni deo granta", "Share of grant spent")} aria-valuemin={0}
                  aria-valuemax={100} aria-valuenow={Math.min(rate, 100)}><i style={{ width: `${Math.min(rate, 100)}%` }} /></div>
              )}
            </>
          );
          return href ? <a className={`surface metric metric-${tone}`} href={href} key={tone}>{content}</a>
            : <div className={`surface metric metric-${tone}`} key={tone}>{content}</div>;
        })}
      </section>

      <div className="dashboard-columns">
        <SpendingChart snapshot={snapshot} />
        <section className="surface recent-card">
          <div className="section-heading">
            <h2>{t("Poslednje aktivnosti", "Recent activity")}</h2>
            <button type="button" className="text-button" onClick={onActivity}>{t("Sve aktivnosti", "All activity")} <ArrowRight size={15} /></button>
          </div>
          <ActivityList events={snapshot.activity.slice(0, 3)} onOpen={onOpen} />
        </section>
      </div>

      <section className="surface dashboard-next">
        <span className="soft-icon"><SquareCheckBig size={30} strokeWidth={1.7} /></span>
        <div>
          <h2>{t("Šta dalje?", "Next steps")}</h2>
          <p>{deviations ? t(`Imate ${deviations} odstupanja za pregled.`, `Review ${deviations} ${deviations === 1 ? "exception" : "exceptions"}.`)
            : t("Pregledajte troškove ili pripremite nacrt izveštaja.", "Review expenses or prepare a draft report.")}</p>
        </div>
        <div className="page-actions">
          <a className="button secondary" href={deviations ? "#troskovi/odstupanja" : "#troskovi"}>{t("Pregledaj troškove", "Review expenses")}</a>
          <a className="button primary" href="#izvestaji">{t("Nastavi izveštaj", "Continue report")} <ArrowRight size={17} /></a>
        </div>
      </section>
    </>
  );
}
