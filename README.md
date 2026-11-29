# Network Transactions Dashboard

A starter full-stack data dashboard for made-up network traffic:

![Network Transactions dashboard: summary tiles, requests-per-hour line chart and latest transactions](docs/dashboard.png)

| Folder | Stack | Port |
|---|---|---|
| [`backend-springboot`](backend-springboot) | Spring Boot 4.2 · Maven · Spring Data JPA · SQLite | 8080 |
| [`frontend-angular`](frontend-angular) | Angular 22 (standalone, signals) · Chart.js | 4200 |

## Run it

```powershell
cd backend-springboot; mvn spring-boot:run
```

```powershell
cd frontend-angular; npm install; npm start
```

Open http://localhost:4200. The Angular dev server sends `/api/*` to the backend through `proxy.conf.json`.

## Test coverage (JaCoCo)

The backend uses the `jacoco-maven-plugin`. Running the tests also writes an HTML coverage report:

```powershell
cd backend-springboot; mvn test
```

Then open `backend-springboot/target/site/jacoco/index.html`.

To build the full Maven project site with the JaCoCo report included (under *Project Reports*):

```powershell
cd backend-springboot; mvn test site
```

Then open `backend-springboot/target/site/index.html`. `mvn site` doesn't run the tests itself; it reports on the last test run, so keep `test` in the command.

## What's inside

- **Dashboard**: summary tiles, a **requests/hour** line chart (24/48/72h, filter by client, table view), and the latest transactions.
- **Transactions**: paged and sortable CRUD table, with filters for client, protocol, status and destination.
- **DNS Clients**: CRUD for the client hosts that send requests. Deleting a client also deletes its transactions.

## Sample data

When the backend starts with an empty database, it seeds `backend-springboot/data/network-transactions.db` with:
- 20 DNS clients such as `ws-atlas-014.hq.orbitalforge.example`.
- About 6,350 transactions over the last 72 hours to 12 destinations such as `api.cloudnimbus.example` and `ns1.resolvr.example`. Traffic follows business hours, weekends are quieter, and there is one simulated DNS-timeout spike about 30 hours ago.

The seed uses a fixed random seed, so the data is the same every time; only the timestamps move with the current time.
All names use the reserved `.example` TLD, and all IPs come from private or documentation ranges.
**To re-seed, delete the `data/` folder and restart the backend.**

## REST API

| Method | Path | Notes |
|---|---|---|
| GET/POST | `/api/clients` | list (sorted by hostname) / create |
| GET/PUT/DELETE | `/api/clients/{id}` | |
| GET/POST | `/api/transactions` | `?page=0&size=25&sort=timestamp,desc&clientId=&status=&protocol=&destination=` |
| GET/PUT/DELETE | `/api/transactions/{id}` | |
| GET | `/api/stats/requests-per-hour` | `?hours=48&clientId=`, with empty hours filled with 0 |
| GET | `/api/stats/summary` | counts, failures, bytes, average latency |
