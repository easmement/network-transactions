---
name: sonarqube-scan
description: Run a SonarQube code quality analysis (bugs, vulnerabilities, code smells, coverage, duplication, quality gate) of a Maven/Java project or an npm (Angular/TypeScript/JavaScript) project against a local SonarQube server in Docker, then summarize the results and optionally write them into the README. Use when the user asks for a SonarQube / Sonar scan, code quality analysis, static analysis report, quality gate check, or to refresh the Sonar results in the README.
---

# SonarQube scan (local Docker)

Analyzes a project against SonarQube at `http://localhost:9000` (override with `SONAR_HOST_URL`), including
test coverage, and produces a Markdown summary. Two project kinds are supported:

| Project kind (detect by) | Scanner | Coverage | Report task file |
|---|---|---|---|
| Maven (`pom.xml`) | `sonar-maven-plugin` | JaCoCo XML | `target/sonar/report-task.txt` |
| npm (`package.json`, e.g. Angular) | SonarScanner CLI via the `@sonar/scan` npm package | lcov (Vitest/Karma/Jest) | `.scannerwork/report-task.txt` |

In a repo with several projects, scan each project from its own directory, as its own SonarQube project.

Files in this skill:
- `scripts/sonar-summary.mjs` - waits for the server-side analysis to finish, fetches the quality gate,
  measures and top issues, and prints Markdown (or writes it into a README between markers). Node 18+.
- `assets/docker-compose.yml` - SonarQube Community + PostgreSQL, only for when no server is running.

## 1. Make sure SonarQube is up

```bash
docker ps --format '{{.Names}} {{.Image}} {{.Ports}}'
curl -s http://localhost:9000/api/system/status      # want "status":"UP"
```

- If a container already exposes port 9000, **use it**; don't start a second one.
- If none is running, ask the user before starting one, then:
  `docker compose -f <skill-dir>/assets/docker-compose.yml up -d` and poll `/api/system/status`
  until `UP` (first start takes 1-3 minutes). On Linux hosts, Elasticsearch may need
  `vm.max_map_count >= 524288`.

## 2. Get a token (never a password)

The analysis and the Web API need a **user token** (`squ_...`). Look for it in this order:
1. `SONAR_TOKEN` in the environment.
2. On Windows, the user-level variable (new values don't reach already-running processes):
   `powershell -NoProfile -Command "[Environment]::GetEnvironmentVariable('SONAR_TOKEN','User')"`

```bash
TOKEN="${SONAR_TOKEN:-$(powershell -NoProfile -Command "[Environment]::GetEnvironmentVariable('SONAR_TOKEN','User')" | tr -d '\r')}"
```

Rules:
- Never guess, try, or type a SonarQube password (including the default `admin`/`admin`), and never
  log into the UI on the user's behalf.
- Never echo, print, or commit the token. Pass it through the environment only, as below. Never write it into
  `pom.xml` or `sonar-project.properties`. When checking whether it's set, print only "set"/"not set".
- If there's no token, stop and ask the user to create one:
  SonarQube -> avatar (top right) -> **My Account -> Security -> Generate Tokens**,
  type **User Token**. Then store it as a user environment variable (Windows):
  ```powershell
  [Environment]::SetEnvironmentVariable('SONAR_TOKEN', '<paste token>', 'User')
  ```
  Ask them not to paste the token into the chat.

## 3. Configure the project (once)

### Maven

In the project's `pom.xml`, check for the following and add anything missing:
- `<properties>`: `sonar.host.url`, `sonar.projectKey`, `sonar.projectName`, and
  `sonar.coverage.jacoco.xmlReportPaths` = `${project.build.directory}/site/jacoco/jacoco.xml`.
- `<pluginManagement>`: `org.sonarsource.scanner.maven:sonar-maven-plugin` with a pinned version
  (latest is in `https://repo1.maven.org/maven2/org/sonarsource/scanner/maven/sonar-maven-plugin/maven-metadata.xml`).
- `jacoco-maven-plugin` with `prepare-agent`, plus `report` bound to `test` or `verify`. Without it the
  coverage reads 0%.

### npm / Angular

1. Dev dependencies: `@sonar/scan` (the scanner; its binary is `sonar-scanner-npm`) and a coverage provider
   for the test runner. For Angular's Vitest-based `@angular/build:unit-test`, use `@vitest/coverage-v8`
   at the **same version as `vitest`** (`npm ls vitest`).
2. Coverage over **all** source files, not only the ones the tests import. Otherwise untested files are missing
   and the local coverage number is misleadingly high. In `angular.json` under the `test` target's `options`:
   ```json
   "coverageInclude": ["src/app/**/*.ts"],
   "coverageExclude": ["src/**/*.spec.ts"],
   "coverageReporters": ["lcov", "text-summary"]
   ```
   Run `ng test --watch=false --coverage` once to find where `lcov.info` lands
   (for Angular: `coverage/<project-name>/lcov.info`).
3. `sonar-project.properties` in the project root:
   ```properties
   sonar.projectKey=<key>
   sonar.projectName=<name>
   sonar.host.url=http://localhost:9000
   sonar.sources=src
   sonar.tests=src
   sonar.test.inclusions=src/**/*.spec.ts
   sonar.exclusions=src/**/*.spec.ts
   sonar.sourceEncoding=UTF-8
   sonar.javascript.lcov.reportPaths=coverage/<project-name>/lcov.info
   ```
   Keep `sonar.exclusions` for spec files, so they aren't indexed as both source and test files.
4. npm scripts: `"test:coverage": "ng test --watch=false --coverage"` and
   `"sonar": "npm run test:coverage && sonar-scanner-npm"`.
5. Add `.scannerwork/` (and `/coverage` if missing) to `.gitignore`.

## 4. Run the analysis

From the project directory, with the token in the environment only:

```bash
SONAR_TOKEN="$TOKEN" mvn -B verify sonar:sonar      # Maven
SONAR_TOKEN="$TOKEN" npm run sonar                  # npm
```

Both scanners read `SONAR_TOKEN` from the environment. Always run the tests in the same command, so the
coverage report is fresh: Maven `verify` regenerates the JaCoCo XML, and the npm `sonar` script runs `test:coverage` first.
Run it in the background if it may take more than about 2 minutes. If the build or tests fail, fix or report the
failure; don't analyze stale output. On its first run the npm scanner downloads its engine and a JRE from the
server, which takes longer.

## 5. Summarize

```bash
SONAR_TOKEN="$TOKEN" node <skill-dir>/scripts/sonar-summary.mjs \
  --report-task <report task file from the table above> \
  [--readme ../README.md] [--marker sonar-frontend]
```

- It waits for the Compute Engine task, then prints Markdown with the quality gate, ratings, issue counts,
  coverage, duplication, size, technical debt, and the top issues.
- With `--readme`, it replaces the block between `<!-- <marker>:start -->` and `<!-- <marker>:end -->`.
  `--marker` defaults to `sonar`. Use a distinct marker per project when one README holds several
  (this repo: `sonar` = backend, `sonar-frontend` = frontend).
  If the markers aren't there, add a section containing them first, with a short how-to-run note
  *outside* the markers so it survives refreshes.
- Exit code 2 means the quality gate failed. Still report the results.
- It shows only the 10 most severe open issues. When the total is higher, list the rest with
  `/api/issues/search?componentKeys=<key>&resolved=false&ps=100` before reporting.

## 6. Report back

Tell the user the quality gate status and the headline numbers. Name the few most important issues
with `file:line` links, and give the dashboard URL: `<host>/dashboard?id=<projectKey>`. Offer to fix
the top issues; don't fix them unasked.
