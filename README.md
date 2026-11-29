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

### Test suite

52 JUnit 5 tests give **100% line, branch and instruction coverage** of the backend: 0 of 1,900 instructions, 0 of 56 branches and 0 of 259 lines missed.

| Test class | Kind | What it covers |
|---|---|---|
| `DnsClientControllerTest` | MockMvc + SQLite | `/api/clients`: list, get, create, update, delete, 404 / 409 / 400 responses, deleting a client together with its transactions, the `active` default |
| `NetworkTransactionControllerTest` | MockMvc + SQLite | `/api/transactions`: paging, sorting (including by the joined client hostname), every filter, create with and without a timestamp, update, delete, 404 / 400 responses |
| `StatsControllerTest` | MockMvc + SQLite | requests per hour (default, per client, range clamping), summary, CORS preflight allowed from `localhost:4200` and refused from other origins |
| `NetworkTransactionsApplicationTests` | Spring context | seeded data, hourly buckets, starting the app through `main()` |
| `SampleDataSeederTest` | Unit (Mockito, fixed `Clock`) | skips seeding when data exists; generated clients and transactions; every protocol and status; the incident spike; weekday, night and weekend traffic weights |
| `HostnameRegexTest` | Unit | valid and invalid hostnames, and a 10,000-character input |
| `EntityAccessorsTest` | Unit | every field of both JPA entities |

The integration tests share one cached Spring context with a freshly seeded `target/test-network-transactions.db`. Each test runs in a transaction that is rolled back afterwards, so tests don't affect each other.

### JUnit test failures found and how they were resolved

The first run of the new tests had **7 failures out of 52**. Two of them exposed real bugs in the application. Later steps also turned up a hidden 30-second stall and three new SonarQube issues in the test code:

| # | Symptom | Root cause | Resolution |
|---|---|---|---|
| 1 | `NullPointerException: "t" is null` in `TransactionDto.from` (4 tests); `GET /api/transactions/1` returned 404; the summary showed 0 failures | **App bug.** With `ddl-auto=create`/`create-drop`, Hibernate's SQLite dialect wrote the `network_transaction.id` column *with no type*. Only `id integer primary key` makes SQLite generate ids, so every transaction was saved with a `NULL` id and read back as `null`. The dev database worked only because it had been created with `ddl-auto=update`, which writes `id integer`. | Added an explicit [`schema.sql`](backend-springboot/src/main/resources/schema.sql) with `id integer primary key`, applied on every start (`spring.sql.init.mode=always`, `ddl-auto=none`). It uses `CREATE ... IF NOT EXISTS`, so existing databases keep working. |
| 2 | After deleting a client, `GET` on one of its transactions still returned 200 | **App bug.** `deleteByClientId` is a bulk JPQL delete, which bypasses Hibernate's first-level cache, so the deleted transactions could still be read from the cache within the same transaction. | `@Modifying(flushAutomatically = true, clearAutomatically = true)` on `NetworkTransactionRepository.deleteByClientId`. |
| 3 | The `main()` test took about 38 s, and the log showed `HikariPool-2 - Connection is not available, request timed out after 30001ms` | **Test setup.** The test ran inside the base class's rolled-back test transaction. While that transaction was active, the connection used to run `schema.sql` stayed bound to it, so Hibernate waited for the only connection in the pool. | That one test runs outside a transaction: `@Transactional(propagation = NOT_SUPPORTED)`. The test class now takes about 8 s, down from about 38 s. |
| 4 | The SonarQube quality gate failed on 3 new issues (`new_violations`) | **Test code.** The tests pulled `"id"` out of JSON responses with regexes such as `(?s).*"id":(\d+).*`, which can backtrack badly on large input. | Replaced them with `JsonPath.read(body, "$.id")`. |

## Code quality (SonarQube)

Both apps are analyzed by a local [SonarQube](https://www.sonarsource.com/products/sonarqube/) server running in Docker at http://localhost:9000, each as its own SonarQube project:

| App | SonarQube project key | Scanner | Settings | Coverage from |
|---|---|---|---|---|
| Backend | `network-transactions-backend` | `sonar-maven-plugin` | `backend-springboot/pom.xml` | JaCoCo XML |
| Frontend | `network-transactions-frontend` | SonarScanner CLI (`@sonar/scan` npm package) | `frontend-angular/sonar-project.properties` | Vitest + V8 `lcov.info` |

To run a scan:

1. Start SonarQube. If you don't have it running already, use the compose file in `.claude/skills/sonarqube-scan/assets/`:
   ```powershell
   docker compose -f .claude/skills/sonarqube-scan/assets/docker-compose.yml up -d
   ```
2. Create a **User Token** in SonarQube (*My Account → Security*) and store it as an environment variable (never commit it):
   ```powershell
   [Environment]::SetEnvironmentVariable('SONAR_TOKEN', '<your token>', 'User')
   ```
3. Analyze (open a new terminal so it picks up the variable). Both commands run the tests first, so coverage is fresh:
   ```powershell
   cd backend-springboot; mvn verify sonar:sonar
   ```
   ```powershell
   cd frontend-angular; npm run sonar
   ```
   The first frontend scan downloads the scanner engine from the SonarQube server, so it takes a little longer.
4. Refresh the results below:
   ```powershell
   node .claude/skills/sonarqube-scan/scripts/sonar-summary.mjs --report-task backend-springboot/target/sonar/report-task.txt --readme README.md
   ```
   ```powershell
   node .claude/skills/sonarqube-scan/scripts/sonar-summary.mjs --report-task frontend-angular/.scannerwork/report-task.txt --readme README.md --marker sonar-frontend
   ```

In Claude Code, the project skill `/sonarqube-scan` runs all of these steps for either app.

Frontend coverage on its own (no SonarQube needed): `cd frontend-angular; npm run test:coverage`. It prints a summary and writes an HTML report to `frontend-angular/coverage/network-dashboard/index.html`. Every file under `src/app` is counted, including files no test imports.

### Latest results: backend

<!-- sonar:start -->
**Quality gate: Passed** (analyzed 2026-11-29; [dashboard](http://localhost:9000/dashboard?id=network-transactions-backend), which needs the local SonarQube server)

| Area | Result | Rating |
|---|---|---|
| Reliability | 0 bugs | A |
| Security | 0 vulnerabilities | A |
| Security review | 0 hotspots | A |
| Maintainability | 0 code smells, 0 min debt | A |
| Coverage | 100.0% (lines 100.0%, branches 100.0%) | |
| Duplications | 0.0% | |
| Size | 871 lines of code, cognitive complexity 26 | |

No open issues.
<!-- sonar:end -->

### Latest results: frontend

<!-- sonar-frontend:start -->
**Quality gate: Passed** (analyzed 2026-11-29; [dashboard](http://localhost:9000/dashboard?id=network-transactions-frontend), which needs the local SonarQube server)

| Area | Result | Rating |
|---|---|---|
| Reliability | 0 bugs | A |
| Security | 0 vulnerabilities | A |
| Security review | 0 hotspots | A |
| Maintainability | 4 code smells, 40 min debt | A |
| Coverage | 10.9% (lines 7.5%, branches 21.1%) | |
| Duplications | 0.0% | |
| Size | 1,063 lines of code, cognitive complexity 26 | |

Top open issues (4 total):

| Severity | Type | Location | Issue |
|---|---|---|---|
| MEDIUM | MAINTAINABILITY | `src/app/transactions/transactions-page.ts:230` | Extract this nested ternary operation into an independent statement. |
| LOW | MAINTAINABILITY | `src/app/app.config.ts:11` | The signature '(): HttpFeature<HttpFeatureKind.Fetch>' of 'withFetch' is deprecated. |
| LOW | MAINTAINABILITY | `src/app/app.config.ts:1` | 'withFetch' is deprecated. |
| LOW | MAINTAINABILITY | `src/app/dashboard/dashboard-page.ts:126` | Prefer using an optional chain expression instead, as it's more concise and easier to read. |
<!-- sonar-frontend:end -->

The first frontend scan (2026-11-29) is a baseline; nothing has been fixed yet. It passed the quality gate with no bugs or vulnerabilities and 4 minor code smells. Coverage is low because the frontend has only 2 unit tests so far. Next steps:
- **Tests:** add component and service tests (for example, `ApiService` with `HttpTestingController`, and the dashboard, transactions and clients pages) to raise coverage.
- **Code smells:**
  - `withFetch()` in `app.config.ts` is deprecated in Angular 22, where fetch is the default, so the call can be removed.
  - Simplify one nested ternary in `transactions-page.ts`.
  - Use an optional chain in `dashboard-page.ts`.

### Code quality issue resolution

The first SonarQube scan (2026-11-29) passed the quality gate but found **42 open issues**, and reliability was rated **C**. A follow-up change resolved all of them:

| Metric | First scan | After fixes |
|---|---|---|
| Reliability | 9 bugs (C) | 0 bugs (A) |
| Security | 0 vulnerabilities, 24 low-severity security issues (A) | 0 (A) |
| Maintainability | 33 code smells, 1.5 d debt (A) | 0 code smells (A) |
| Coverage | 62.0% | 62.5% |
| Tests | 1 | 13 |

What was fixed:

| Rule | Issue | Fix |
|---|---|---|
| `java:S2184` (7) | `int + int` additions stored in a `long`, which could overflow (byte counts and dates in the seeder) | Made one operand `long` (`40L + random.nextInt(60)`) |
| `java:S8688` (4) | `LocalDateTime.now()` with no explicit time zone | Added a `Clock` bean ([TimeConfig.java](backend-springboot/src/main/java/com/jvodev/networktransactions/config/TimeConfig.java)) and injected it into the services and the seeder. `DnsClient.createdAt` is now set by the service instead of a `@PrePersist` hook. Tests can swap in a fixed clock |
| `java:S8700` | Duration computed between two `LocalDateTime`s with no time zone | The seeder computes its time window from the configured hours (`hours * 3600L`) |
| `java:S5998` | Hostname validation regex could overflow the stack on very long input | Switched to possessive quantifiers (`?+`, `*+`) in [Dtos.java](backend-springboot/src/main/java/com/jvodev/networktransactions/web/dto/Dtos.java); added [HostnameRegexTest](backend-springboot/src/test/java/com/jvodev/networktransactions/web/dto/HostnameRegexTest.java), which covers valid and invalid names and a 10,000-character input |
| `java:S1192` (6) | Department and location names repeated in the sample data | Moved into constants |
| `java:S3358` | Nested ternary operator | Moved into its own variable |
| `java:S2140` | `(long) (nextDouble() * n)` used to pick a random number | Replaced with `random.nextLong(n)` |
| `java:S1313` (24) | Hardcoded IP addresses | **Accepted, not changed:** these are the seeder's made-up sample IPs, all in private or documentation-only ranges (RFC 1918 / RFC 5737). The rule is turned off only for the `seed` package, through `sonar.issue.ignore.multicriteria` in `pom.xml` |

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

## SonarQube report

The SonarQube dashboard for the backend, after the code quality fixes and the move to 100% test coverage:

![SonarQube report for the backend: quality gate passed, 100% coverage, no issues](docs/sonarqube-report.png)
