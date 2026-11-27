# Evidera

**Grant expense reviews backed by bank statements, invoices, and grant agreements.**

Evidera helps grant recipients prepare donor reports. Three Mozaik agents review the same expense concurrently. Reviewers can inspect the statement row, invoice excerpt, and agreement clause behind each finding, resolve exceptions, and choose eligible expenses for export.

[Live demo](https://evidera.onrender.com/) · [Run locally](#run-locally) · [Try the demo](#demo-walkthrough) · [See the recorded AI run](#verify-concurrency)

![Evidera project dashboard showing grant spending, approved expenses, and exceptions for Community 2025](docs/images/evidera-dashboard.png)

*Project overview for Community 2025, a bundled synthetic grant.*

## Run locally

Install **Node.js 24**, then clone the repository.

```sh
git clone https://github.com/bojanakovacic1401/evidera.git
cd evidera
```

**Windows PowerShell**

```powershell
npm.cmd ci --include=dev
npm.cmd run demo
```

**macOS or Linux**

```sh
npm ci --include=dev
npm run demo
```

Open [http://localhost:3001](http://localhost:3001). The default demo uses deterministic responses inside the Mozaik runtime and runs without API keys. Select **EN** to follow the walkthrough or **SR** for the Serbian interface.

The hosted demo shares its workspace. Use a fresh local server to reproduce the results below from the bundled data. Demo changes are held in memory for the lifetime of the server.

## Demo walkthrough

### 1. Check which spending rule applies

1. In **Community 2025 → Expenses**, open **Business lunch – project team meeting** (`ZJ-001`). The payment is **18,000 RSD** on **14 Apr 2025**. The applicable hospitality limit is **10,000 RSD**, leaving **8,000 RSD over the limit**.
2. Open **Evidence** to see the bank entry, invoice `RG-125`, and agreement clause. **Review history** shows the findings by agent.
3. In **Agreement and limits → Add amendment**, add the demo amendment effective **20 Apr**. The limit for the **14 Apr** payment stays at **10,000 RSD**.
4. Add the demo amendment effective **10 Apr**. Reopen the expense and check **What changed**. The applicable limit is now **20,000 RSD**, and the expense is eligible for the report.

### 2. Link an invoice and export a donor report

1. Switch to **Payment matching demo → Documents → Add document → Demo invoice with a statement reference**. Invoice `BM-401` links to `UP-101`. Both candidates are **18,000 RSD**, and only `UP-101` names the invoice in its statement reference.
2. Add **Demo invoice paid in two instalments** and select **Confirm instalments**. The statement shows **5,000 RSD** on `UP-401` and **7,000 RSD** on `UP-402`.
3. Open **Reports → Select all eligible expenses → Continue → Generate draft → Download PDF**. In a fresh demo, the draft totals **12,000 RSD** and cites the supporting evidence for both lines. A CSV export is also available.

The document menu includes sample invoices for two plausible payments and a possible duplicate payment. Review the candidate statement rows before confirming a match.

## How the agents work together

```mermaid
flowchart TD
    expense["Expense and source documents"] --> pay["Payment agent"]
    expense --> invoice["Invoice agent"]
    expense --> agreement["Agreement agent"]
    pay --> findings["Shared state with validated findings"]
    invoice --> findings
    agreement --> findings
    findings -->|Evidence supports a cross-check| check["Agreement agent cross-check"]
    findings -->|Otherwise| decision["Expense status and evidence"]
    check --> decision
    decision --> draft["Reviewer selects expenses for the PDF or CSV draft"]
```

| Agent | First-pass responsibility |
| --- | --- |
| Payment | Verifies the amount, currency, date, and counterparty against the statement. It also checks candidate payments against invoice references. |
| Invoice | Matches invoice evidence to the payment and can propose a category supported by an exact quote. |
| Agreement | Finds the clause or amendment in force on the payment date. After the first pass, it can cross-check the invoice finding against the source evidence. |

The runtime publishes one `case.requested` event and starts a separate loop for each agent. Their requests can be in flight together and their findings accumulate in shared state. When all three findings arrive, the agreement agent receives a follow-up cross-check if the evidence supports it.

The backend validates evidence IDs, quotes, and payment fields. It selects date-effective rules and calculates limits and balances in integer minor units. Missing or conflicting evidence can leave an expense open for review. Export uses the current revisions of the eligible expenses selected by the reviewer.

## Verify concurrency

![Recorded Claude review for ZJ-001 showing three first-pass agent timelines, evidence links, and the later agreement cross-check](docs/images/evidera-ai-review.png)

*Review history from a recorded Render run using Claude through JigJoy. The time bars are application-observed Mozaik loop intervals.*

| Loop | Start from first dispatch | Finish from first dispatch |
| --- | ---: | ---: |
| Payment | 0.00 ms | 4,096.81 ms |
| Invoice | 0.45 ms | 1,071.22 ms |
| Agreement | 0.72 ms | 1,180.64 ms |
| Agreement cross-check | 4,097.39 ms | 5,004.80 ms |

All three first-pass loops shared **1,070.51 ms** of wall-clock time in this run. The **1,179.92 ms** figure on the screen is the longest pairwise overlap. The cross-check started after the three initial loops finished.

Run `npm test` or `npm.cmd test` on Windows. Integration tests with simulated providers assert that three model requests are in flight simultaneously and that the cross-check runs afterward. The suite also covers payment matching, document import, amendment effective dates, and export selection.

[Mozaik runtime](server/mozaik/runtime.ts#L65) · [Concurrency test](tests/ai.test.ts#L162) · [Demo fixtures](server/sampleProjects.ts)

## Enable live AI reviews

1. In [JigJoy](https://app.jigjoy.ai/), deploy a Claude agent with an instruction to return one JSON object matching the schema supplied with each request. JigJoy controls the deployed model. Evidera supplies separate instructions and inputs for each Mozaik agent.
2. Copy [`.env.example`](.env.example) to `.env`. Set `NAMENSKI_AI_ENABLED=1`, keep `NAMENSKI_AI_PROVIDER=jigjoy`, and enter your full deployment `/messages` URL in `JIGJOY_DEPLOYMENT_URL` and the key in `JIGJOY_API_KEY`. Set `NAMENSKI_AI_MODEL` to the model name to display in review history. Store credentials in the ignored `.env` or your hosting provider's environment settings.
3. Restart the server. Open **Community 2025 → Expenses → Business lunch – project team meeting → Review history → Review with AI**.

For Mozaik Cloud traces, set `NAMENSKI_MOZAIK_CLOUD_ENABLED=1` along with your `MOZAIK_API_KEY` and `MOZAIK_PROJECT_ID`. The local demo and tests run without cloud tracing.

## Data and code

- **Inputs** include [UTF-8 bank statement CSV](data/izvod.csv), [structured JSON documents](data/documents), and [text-based invoice PDFs](data/demo-racun-BM-401.pdf). The CSV supports an optional `reference` column. PDF invoice import accepts documents with a text layer, up to 2 MB and 12 pages.
- **Outputs** include evidence-linked expense decisions and PDF or CSV donor-report drafts. The bundled examples use synthetic data. Use synthetic or public data for the hosted demo.
- **Source** lives in the [web interface](web), [API and workspace](server), [agents and inference adapters](server/mozaik), [rules and calculations](server/domain), and [automated tests](tests).

## Credits

Built on [Mozaik](https://www.npmjs.com/package/@mozaik-ai/core) by [JigJoy](https://jigjoy.ai/), pinned to `@mozaik-ai/core` **4.2.0**. Payment, Invoice, and Agreement are separate Mozaik participants, and their review runs and findings are coordinated through a shared `RuntimeState`. The recorded live run uses Claude through JigJoy.

[React](https://react.dev/), [Vite](https://vite.dev/), and [Express](https://expressjs.com/) power the interface, build, and API. [CSV Parse](https://csv.js.org/parse/) reads bank statements, [unpdf](https://www.npmjs.com/package/unpdf) extracts invoice text, and [PDFKit](https://pdfkit.org/) renders evidence and report PDFs.

Evidera was built for the **Agents in Finance** track of the JigJoy Black Friday AI Hackathon.
