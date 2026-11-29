---
name: sonarqube-scan
description: Run a SonarQube code quality analysis (bugs, vulnerabilities, code smells, coverage, duplication, quality gate) of a Maven/Java project against a local SonarQube server in Docker, then summarize the results and optionally write them into the README. Use when the user asks for a SonarQube / Sonar scan, code quality analysis, static analysis report, quality gate check, or to refresh the Sonar results in the README.
---

# SonarQube scan (local Docker)

Analyzes a Maven project with `sonar-maven-plugin` against SonarQube at `http://localhost:9000`
(override with `SONAR_HOST_URL`), including JaCoCo coverage, and produces a Markdown summary.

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

Rules:
- Never guess, try, or type a SonarQube password (including the default `admin`/`admin`), and never
  log into the UI on the user's behalf.
- Never echo, print, or commit the token. Pass it via the environment, as below.
- If there's no token, stop and ask the user to create one:
  SonarQube -> avatar (top right) -> **My Account -> Security -> Generate Tokens**,
  type **User Token**. Then store it as a user environment variable (Windows):
  ```powershell
  [Environment]::SetEnvironmentVariable('SONAR_TOKEN', '<paste token>', 'User')
  ```
  Ask them not to paste the token into the chat.

## 3. Configure the project (once)

In the project's `pom.xml`, check for the following and add anything missing:
- `<properties>`: `sonar.host.url`, `sonar.projectKey`, `sonar.projectName`, and
  `sonar.coverage.jacoco.xmlReportPaths` = `${project.build.directory}/site/jacoco/jacoco.xml`.
- `<pluginManagement>`: `org.sonarsource.scanner.maven:sonar-maven-plugin` with a pinned version
  (latest is in `https://repo1.maven.org/maven2/org/sonarsource/scanner/maven/sonar-maven-plugin/maven-metadata.xml`).
- `jacoco-maven-plugin` with `prepare-agent`, plus `report` bound to `test` or `verify`. Without it the
  coverage reads 0%.

## 4. Run the analysis

From the Maven project directory, with the token in the environment only:

```bash
TOKEN="${SONAR_TOKEN:-$(powershell -NoProfile -Command "[Environment]::GetEnvironmentVariable('SONAR_TOKEN','User')" | tr -d '\r')}"
SONAR_TOKEN="$TOKEN" mvn -B verify sonar:sonar
```

The scanner reads `SONAR_TOKEN` from the environment. Use `verify`, not just `sonar:sonar`, so the tests
and the JaCoCo XML are fresh. Run it in the background if it may take more than about 2 minutes. If the build fails,
fix or report the failure; don't analyze stale output.

## 5. Summarize

```bash
SONAR_TOKEN="$TOKEN" node <skill-dir>/scripts/sonar-summary.mjs \
  --report-task target/sonar/report-task.txt \
  [--readme ../README.md]
```

- It waits for the Compute Engine task, then prints Markdown with the quality gate, ratings, issue counts,
  coverage, duplication, size, technical debt, and the top issues.
- With `--readme`, it replaces the block between `<!-- sonar:start -->` and `<!-- sonar:end -->`.
  If those markers aren't there, add a `## Code quality (SonarQube)` section containing them first,
  with a short how-to-run note *outside* the markers so it survives refreshes.
- Exit code 2 means the quality gate failed. Still report the results.

## 6. Report back

Tell the user the quality gate status and the headline numbers. Name the few most important issues
with `file:line` links, and give the dashboard URL: `<host>/dashboard?id=<projectKey>`. Offer to fix
the top issues; don't fix them unasked.
