# Evidera

**[Try the live demo](https://evidera.onrender.com/)**

Evidera reviews grant expenses by linking bank payments to invoices and checking the agreement in force on the payment date. Open the underlying evidence to review each finding and decide what goes into the donor report.

## Run locally

Use **Node.js 24**. Open a terminal in the extracted `evidera` folder or the source checkout, next to `package.json`.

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

When the server prints its address, open [Evidera on port 3001](http://127.0.0.1:3001/). The default mode uses local checks and bundled demo data. API keys are optional and enable live inference and traces through JigJoy and Mozaik Cloud.

## Verify the demo

1. Click **EN** in the top bar. Open the project selector and choose **Payment matching demo**.
2. Open **Documents → Add document → Demo invoice with a statement reference**. The **Invoice and payment matching** section shows **Payment linked** for **BM-401** and marks **UP-101** as **Linked**.
3. Open **Invoice BM-401** and the **Statement line** for **UP-101** to inspect the source documents. Open the **UP-101** expense. Its status is **Over limit** by **8,000 RSD**. **Review history** shows the agent findings and evidence.

### Export a draft from the same project

1. Return via **Back to expenses** and open **Documents**. Add **Demo invoice paid in two instalments**, then click **Confirm instalments**. The two payments add up to **12,000 RSD**.
2. Open **Reports**, tick **Select all eligible expenses**, then click **Continue → Generate draft → Download PDF**. The draft contains the two instalments and their evidence references.

Run the automated checks in a second terminal with `npm.cmd test` on Windows or `npm test` on macOS and Linux.

## Pokretanje na srpskom

Evidera povezuje bankovni izvod, račun i ugovor o grantu. Tri Mozaik agenta proveravaju plaćanje, račun i primenljivu odredbu. Korisnik otvara dokaze i potvrđuje koje stavke ulaze u nacrt izveštaja.

Potreban je Node.js 24. Otvori raspakovani folder `evidera` u VS Code-u.

Pokreni ove komande u Windows PowerShell-u.

```powershell
npm.cmd ci --include=dev
npm.cmd run demo
```

Na macOS-u ili Linux-u koristi `npm ci --include=dev` i `npm run demo`. Kada server ispiše adresu, otvori [Evidera na portu 3001](http://127.0.0.1:3001/). Za razvoj sa automatskim osvežavanjem koristi `npm.cmd run dev` na Windows-u ili `npm run dev` na macOS-u i Linux-u. Vite tada sluša na portu 5173, a Express API na portu 3001.

Na početku se učitava sintetički projekat **Zajednica 2025**. Promene i novokreirani projekti čuvaju se u memoriji dok je server pokrenut. Izveštaj možeš da preuzmeš kao PDF ili CSV.

U gornjem desnom uglu koristi dugme sa suncem ili mesecom za promenu teme i dugmad **SR / EN** za jezik. Pregledač pamti izbor, a PDF izveštaj koristi izabrani jezik. Tekst dokumenata prikazuje se u izvornom jeziku.

## Demo u projektu Zajednica 2025

1. U **Pregledu projekta** pogledaj budžet od 3.000.000 RSD, potrošnju od 1.260.000 RSD i 15 usklađenih troškova, tri odstupanja i dve stavke u proveri.
2. Klikni **Pregledaj troškove** i otvori **Poslovni ručak – sastanak projektnog tima**. Stavka od 18.000 RSD prekoračuje limit za 8.000 RSD. U detaljima otvori red izvoda, račun RG-125 i član ugovora.
3. U **Ugovor i limiti → Dodaj aneks** probaj aneks od 20.04, pa aneks od 10.04. Plaćanje je bilo 14.04.2025. Drugi aneks povećava važeći limit na 20.000 RSD i pokreće ponovnu proveru.
4. Na trošku otvori **Šta se promenilo** da uporediš status i limit pre i posle uvoza. Otvori odredbu iz kartice, pa klikni **Uvrsti u nacrt izveštaja**. U **Izveštaji** pregledaj izbor i generiši nacrt. PDF i CSV sadrže samo potvrđene, usklađene troškove.
5. Otvori **Istorija provere** za vremenske intervale, izvore svakog nalaza i međusobnu proveru.

Originalni scenario je dostupan iz izbora projekta pod **Radionice za mlade**. Klikni **Učitaj demo**, dodaj račun u detaljima troška TX-003 i probaj anekse od 20.11. i 10.11. Nakon potvrde, originalni demo nacrt iznosi 48.000 RSD.

### Demo predloga kategorije i izbora računa

1. U projektu **Radionice za mlade** učitaj demo i otvori trošak **TX-003**. U pregledaču se prikazuje koji račun treba dodati.
2. U **Dodaj račun** izaberi **Demo račun sa kategorijom Usluge**. Agent iz opisa predlaže **Reprezentaciju** i vraća doslovan citat. Agent za ugovor proverava predlog, a kartica **Neslaganje kategorije** daje link do računa i važeće odredbe. Za isti tok sa praznim poljem izaberi **Demo račun bez kategorije** u sveže učitanom projektu.
3. Klikni **Potvrdi kategoriju** da vidiš prekoračenje od 8.000 RSD. Dodaj demo aneks od 10.11. da nova provera prikaže limit od 20.000 RSD.
4. U okviru **Dokumenti → Dodaj dokument** dodaj drugi račun za istu uplatu. Ako uplata ima više podudarnih računa, otvori dokaze, pa izaberi broj odgovarajućeg računa. Potvrdi kategoriju kad je na izabranom računu prazna ili se razlikuje od potkrepljenog predloga.

U lokalnom demou predlog kategorije koristi obrasce za opise iz probnih računa. U AI režimu agent predlaže kategoriju prema sadržaju računa, a backend proverava citat, uparivanje sa izvodom i potvrdu agenta za ugovor.

## Demo uparivanja računa i uplata

U izboru projekta otvori **Demo uparivanja uplata → Dokumenti → Dodaj dokument**. Rezultati se prikazuju na karticama **Uparivanje računa i uplata**. Broj računa otvara dokaz iz računa, a **Red izvoda** prikazuje originalni CSV red.

| Demo račun | Očekivani rezultat |
| --- | --- |
| **Sa pozivom na broj u izvodu** | Račun BM-401 od 18.000 RSD automatski se povezuje sa UP-101. Samo ta uplata ima broj računa u pozivu na broj. U detalju troška ugovor pokazuje prekoračenje od 8.000 RSD. |
| **Za izbor između dve uplate** | Račun BP-402 čeka odluku. Otvori dokaze za UP-201 i UP-202 pa izaberi jednu uplatu. |
| **Sa mogućom dvostrukom uplatom** | Isti broj SP-403 je u redovima UP-301 i UP-302. Obe uplate su od po 6.000 RSD. Možeš da potvrdiš jednu uplatu celog iznosa. |
| **Plaćen u dve rate** | Izvod za SO-404 pokazuje 5.000 RSD na UP-401 i 7.000 RSD na UP-402. Klikni **Potvrdi plaćanje na rate** da proveriš oba troška. Ukupno u nacrt može da uđe 12.000 RSD posle potvrde tih stavki. |

Za ponavljanje scenarija u **Podešavanjima** resetuj samo demo projekat, pa klikni **Učitaj demo**.

### Uvoz sopstvenih računa

CSV izvodi podržavaju opcionu kolonu `reference` na kraju zaglavlja `id,date,direction,amount,currency,party`. JSON račun može da izostavi `transactionId`. Koristi `invoiceNumber` za broj dokumenta u izvodu. Kada to polje izostaviš, Evidera koristi `id` računa.

Na ekranu **Dokumenti** izaberi **Uvezi tekstualni račun (PDF)**. Podržani PDF računi do 2 MB i 12 strana imaju tekstualni sloj i označena polja za broj računa, dobavljača, datum izdavanja i ukupan iznos u RSD. U demo projektu možeš da preuzmeš **Probni PDF** za BM-401 i uvezeš ga u sveže učitan demo. Posle uvoza otvori dokaz za izvod ili račun i pregledaj originalni PDF. Ako je kategorija prazna, potvrdi predlog u detalju troška da dobiješ obračun.

## AI provera preko JigJoy-a

Lokalni demo koristi Mozaik događaje i lokalno određene nalaze. Za Claude model poveži Evidera sa agentom objavljenim u JigJoy-u.

1. Prijavi se na JigJoy. Napravi agenta **Evidera Claude**, izaberi **claude-sonnet-5-5** pod **Included with JigJoy** i reci mu da obrađuje podatke iz zahteva i vraća jedan JSON objekat prema dostavljenoj šemi. [Otvori JigJoy](https://app.jigjoy.ai/)
2. U **Deployments** objavi agenta i kopiraj punu adresu iz njegovog TypeScript primera. Adresa se završava sa `/messages`. [JigJoy uputstvo o deploymentu](https://jigjoy.ai/changelog)
3. U **API Keys → New key** napravi ključ za pozivanje JigJoy agenata. U folderu `evidera`, pored `package.json`, napravi `.env` ili ažuriraj postojeći. Upiši vrednosti za adresu i ključ.

```dotenv
PORT=3001
NAMENSKI_AI_ENABLED=1
NAMENSKI_AI_PROVIDER=jigjoy
NAMENSKI_AI_MODEL=claude-sonnet-5-5
JIGJOY_DEPLOYMENT_URL=https://api.app.jigjoy.ai/v1/agents/ID_DEPLOYMENTA/messages
JIGJOY_API_KEY=OVDE_JIGJOY_KLJUC
```

JigJoy određuje koji Claude model radi u deploymentu. Vrednost `NAMENSKI_AI_MODEL` prikazuje se u istoriji provere. Serverski `.env` je isključen iz Gita. Za probu koristi postojeće sintetičke podatke.

Ponovo pokreni Evidera. Otvori **Pregledaj troškove → Poslovni ručak – sastanak projektnog tima → Istorija provere → Proveri AI modelom**. U rezultatu se prikazuju tri početna izvršavanja i vreme njihovog preklapanja. Kada nalazi o računu i ugovoru odgovaraju izvorima, agent ugovora izvršava međusobnu proveru. Backend validira svaki vraćeni ID i obračunava limit u parama. Izostanak odgovora ili neispravan nalaz ostavlja trošak u proveri.

Dodavanje računa ili aneksa automatski pokreće proveru pogođenih troškova u podešenom AI režimu. U lokalnom demou isti tok koristi lokalne agente. Ako Plaćanje prijavi neslaganje, u istoriji provere vidiš koje polje treba pregledati. Za rad bez eksternog modela postavi `NAMENSKI_AI_ENABLED=0`. OpenAI adapter se aktivira sa `NAMENSKI_AI_PROVIDER=openai` i `OPENAI_API_KEY`.

### Mozaik Cloud

U svom Mozaik Cloud projektu na JigJoy-u kopiraj `MOZAIK_API_KEY` i `MOZAIK_PROJECT_ID` i dodaj ih u isti `.env`, zajedno sa `NAMENSKI_MOZAIK_CLOUD_ENABLED=1`. Posle restarta pokreni proveru troška da vidiš izvršavanja agenata. Možeš koristiti i uparivanje uređaja sa `npx.cmd @mozaik-ai/cloud-sdk pair`. U tom slučaju koristi isti prekidač i ostavi `MOZAIK_API_KEY` izvan `.env` kako bi SDK koristio upareni ključ. [Dokumentacija za Mozaik Cloud SDK](https://www.npmjs.com/package/@mozaik-ai/cloud-sdk)

Za prikaz uparivanja uživo uključi AI i Mozaik Cloud u `.env`, pa u demo projektu dodaj **Demo račun sa pozivom na broj u izvodu**. U terminalu otvori Mozaik link za izvršavanje uparivanja i provere UP-101. Agent za plaćanje proverava kandidate, a račun i ugovor se zatim proveravaju za datum odabrane uplate.

## Uvoz i izvoz

- Izvod koristi UTF-8 CSV sa kolonama `id,date,direction,amount,currency,party`. Datum je u ISO formatu, valuta je RSD, a smer `inflow` ili `outflow`. Iznosi su pozitivni i imaju decimalnu tačku. Ponovljen identičan red se preskače. Konfliktni ID odbija uvoz.
- Računi, ugovor i aneksi koriste strukturirani JSON iz primera u `data/documents/`. Iznosi u JSON dokumentima su u parama. Na računu je `category` opciona, a odlomak na koji pokazuje `anchorId` treba da sadrži opis troška. PDF pregledi probnih dokumenata koriste iste redove i odlomke koje aplikacija koristi kao dokaze.
- Nacrt može da sadrži usklađene troškove koje je korisnik izabrao za aktuelne revizije. PDF i CSV navode lokacije izvora.

## Struktura i provere

| Folder | Sadržaj |
| --- | --- |
| `server/domain` | CSV, dokumenti, važeća odredba, računanje limita, CSV i PDF izvoz |
| `server/mozaik` | Uloge, paralelan rad, međusobna provera i AI adapter |
| `server` | Express API, projekti i stanje sesije |
| `web` | Pregled projekta, troškovi, dokumenti, limiti, izveštaji i teme |
| `shared` | Tipovi zahteva, nalaza, dokaza i radnog prostora |
| `tests` | Pravila, prolaz kroz API i AI integracija sa simuliranim odgovorima |

```powershell
npm.cmd test
npm.cmd run build
```


