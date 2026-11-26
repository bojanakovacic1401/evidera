import type { CaseView } from "../../shared/contracts.ts";
import { formatDate, money, statusLabels } from "../labels.ts";

interface Props {
  cases: CaseView[];
  selectedId: string | undefined;
  select: (id: string) => void;
}

export function Transactions({ cases, selectedId, select }: Props) {
  return (
    <section className="panel" aria-labelledby="transactions-heading">
      <h2 id="transactions-heading">Bankovni promet</h2>
      {cases.length ? (
        <ul className="transactions">
          {cases.map(({ transaction, assessment }) => (
            <li key={transaction.id}>
              <button type="button" className="transaction" aria-pressed={selectedId === transaction.id}
                onClick={() => select(transaction.id)}>
                <span><strong>{transaction.party}</strong><small>{transaction.id} · {formatDate(transaction.date)}</small></span>
                <span className="transaction-value">
                  <strong>{transaction.direction === "inflow" ? "+" : "−"}{money(transaction.amountMinor)}</strong>
                  <small data-status={assessment.status}>{statusLabels[assessment.status]}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : <p>Učitaj demo ili uvezi CSV izvod da prikažeš transakcije.</p>}
    </section>
  );
}
