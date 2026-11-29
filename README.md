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

## Code quality (SonarQube)

The backend is analyzed by a local [SonarQube](https://www.sonarsource.com/products/sonarqube/) server running in Docker at http://localhost:9000. The scanner settings, including the JaCoCo coverage report path, are in `backend-springboot/pom.xml`.

To run a scan:

1. Start SonarQube. If you don't have it running already, use the compose file in `.claude/skills/sonarqube-scan/assets/`:
   ```powershell
   docker compose -f .claude/skills/sonarqube-scan/assets/docker-compose.yml up -d
   ```
2. Create a **User Token** in SonarQube (*My Account → Security*) and store it as an environment variable (never commit it):
   ```powershell
   [Environment]::SetEnvironmentVariable('SONAR_TOKEN', '<your token>', 'User')
   ```
3. Analyze (open a new terminal so it picks up the variable):
   ```powershell
   cd backend-springboot; mvn verify sonar:sonar
   ```
4. Refresh the results below:
   ```powershell
   node .claude/skills/sonarqube-scan/scripts/sonar-summary.mjs --report-task backend-springboot/target/sonar/report-task.txt --readme README.md
   ```

In Claude Code, the project skill `/sonarqube-scan` runs all of these steps.

### Latest results

<!-- sonar:start -->
**Quality gate: Passed** (analyzed 2026-11-29; [dashboard](http://localhost:9000/dashboard?id=network-transactions-backend), which needs the local SonarQube server)

| Area | Result | Rating |
|---|---|---|
| Reliability | 0 bugs | A |
| Security | 0 vulnerabilities | A |
| Security review | 0 hotspots | A |
| Maintainability | 0 code smells, 0 min debt | A |
| Coverage | 62.5% (lines 61.8%, branches 66.1%) | |
| Duplications | 0.0% | |
| Size | 866 lines of code, cognitive complexity 26 | |

No open issues.
<!-- sonar:end -->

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
