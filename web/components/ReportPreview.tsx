import type { Snapshot } from "../../shared/contracts.ts";
import { money } from "../labels.ts";

export function ReportPreview({ snapshot }: { snapshot: Snapshot }) {
  const confirmed = snapshot.cases.filter(item => item.assessment.status === "approved" && item.confirmed);
  return (
    <section className="panel report" aria-labelledby="report-heading">
      <div className="case-heading">
        <h2 id="report-heading">Nacrt za donatora</h2>
        <strong className="amount">{money(snapshot.totals.draftMinor)}</strong>
      </div>
      {confirmed.length ? (
        <>
          <ul className="report-list">
            {confirmed.map(({ transaction }) => (
              <li key={transaction.id}>
                <span>{transaction.id} · {transaction.party}</span><strong>{money(transaction.amountMinor)}</strong>
              </li>
            ))}
          </ul>
          <a className="button" href="/api/report.csv">Preuzmi CSV izveštaj</a>
        </>
      ) : <p>Potvrdi proverenu stavku da se pojavi u nacrtu.</p>}
    </section>
  );
}
