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

### Or run it as one Docker container

The root [`Dockerfile`](Dockerfile) builds the Angular UI, bundles it into the Spring Boot jar, and runs both on one port. There's no proxy and no CORS, because the UI and API share an origin:

```powershell
docker build -t network-transactions .
```

```powershell
docker run -d --name network-transactions -p 8080:8080 -v nt-data:/app/data network-transactions
```

Open http://localhost:8080. The image is multi-stage: Node 24 builds the UI, Maven with JDK 25 builds the jar, and the runtime is `eclipse-temurin:25-jre`. It runs as a non-root `app` user and has a `HEALTHCHECK` against `/api/stats/summary`. The SQLite database lives in the `/app/data` volume. Deep links such as `/transactions` are forwarded to the Angular app by `SpaController`. The CI pipeline below builds the same image as `network-transactions:latest`.

## CI/CD with Harness

A [Harness Open Source](https://developer.harness.io/docs/open-source) server runs locally in Docker (`harness/harness` image, http://localhost:3000). Its pipeline, [`.harness/pipeline.yaml`](.harness/pipeline.yaml), tests both apps, gates them on SonarQube and a NIST vulnerability scan, builds the consolidated Docker image, scans the image definition, smoke-tests the result, and publishes it to a local JFrog Container Registry. A second pipeline, `promote-to-k8s`, deploys a published image to the Docker Desktop Kubernetes cluster; see [Kubernetes](#kubernetes).

```mermaid
flowchart LR
    dev([git push]) --> harness[Harness Open Source<br/>localhost:3000]
    harness --> tests

    subgraph stage[" CI stage build-scan-package: one shared workspace "]
        direction LR
        subgraph tests[1 - Tests, in parallel]
            bt[backend-tests<br/>mvn verify<br/>JUnit + JaCoCo]
            ft[frontend-tests<br/>npm run test:coverage<br/>Vitest + V8]
        end
        subgraph scans[2 - Scans, in parallel]
            sb[sonar-backend<br/>quality gate]
            sf[sonar-frontend<br/>quality gate]
            nvd[nist-nvd-scan<br/>OWASP Dependency-Check<br/>fail at CVSS ≥ 9]
        end
        build[3 - docker-build<br/>network-transactions:latest<br/>+ ci-timestamp tag]
        si[4 - sonar-image<br/>Dockerfile IaC rules]
        smoke[5 - smoke-test<br/>run image, check UI + API]
        publish[6 - publish-jcr<br/>push :ci-timestamp + :latest]
        tests --> scans --> build --> si --> smoke --> publish
    end

    sb & sf & si -.-> sonar[(SonarQube<br/>localhost:9000)]
    nvd -.-> nist[(NIST NVD<br/>CVE database)]
    build -.-> docker[(Host Docker<br/>runnable image)]
    smoke -.-> docker
    publish -.-> jcr[(JFrog Container Registry<br/>localhost:8082/docker-local)]
```

**How it fits together:**
- **One CI stage.** Harness stages don't share files, so test, scan, build and verify run as steps of one stage that share the cloned workspace. Steps inside a `parallel` block run at the same time. The pipeline stops at the first failing step.
- **Each step runs in its own container** on your Docker (Harness has the Docker socket mounted): `maven:3.9-eclipse-temurin-25`, `node:24-alpine`, `sonarsource/sonar-scanner-cli`, and `docker:cli`.
- **Caches** for Maven (which also holds the NVD database, about 1 GB after the first update) and npm are host-path volumes, so later runs are much faster.
- **SonarQube** is reached at `http://host.docker.internal:9000`. Every scan uses `sonar.qualitygate.wait=true`, so a failed quality gate fails the pipeline.
- **The image is built on the host's Docker** through the mounted socket, so `network-transactions:latest` (plus a `ci-<timestamp>` tag) is ready to `docker run` when the pipeline finishes.
- **"Scanning the image":** SonarQube analyzes source code, not image layers. The `sonar-image` step scans the image *definition* (the `Dockerfile` and `.dockerignore`) with SonarQube's IaC Docker rules, as a third SonarQube project, `network-transactions-image`. The code inside the image is covered by the backend and frontend scans of the same commit. The Java libraries inside it are covered by the NIST scan.
- **Publishing:** only an image that passed every gate and the smoke test is pushed. The `publish-jcr` step tags it as `localhost:8082/docker-local/network-transactions:<ci-tag>` and `:latest` and pushes both to JFrog Container Registry. See [Publish to JFrog Container Registry](#publish-to-jfrog-container-registry).
- **Secrets** (`sonar_token`, `nvd_api_key`, `jfrog_user`, `jfrog_token`) are stored in the Harness space and passed to steps with `${{ secrets.get("...") }}`. They are never in the repository.

### NIST vulnerability scan of the Java libraries

[OWASP Dependency-Check](https://owasp.org/www-project-dependency-check/) matches every runtime Maven dependency of the backend (Spring Boot, Hibernate, Jackson, Tomcat, the SQLite driver and their transitive libraries) against the **NIST National Vulnerability Database (NVD)** and the CISA Known Exploited Vulnerabilities list. It's configured in `backend-springboot/pom.xml`:

| Setting | Value |
|---|---|
| Fail threshold | CVSS **≥ 9** (critical), set by the `dependency-check.failBuildOnCVSS` property; use `11` to report without failing |
| NVD API key | read from the `NVD_API_KEY` environment variable, never from a file |
| Reports | `target/dependency-check-report.html` and `.json` |
| Suppressions | [`dependency-check-suppressions.xml`](backend-springboot/dependency-check-suppressions.xml): reviewed false positives only, each with a reason and an expiry date |
| Analyzers | Java/Maven only. Sonatype OSS Index (needs its own account) and the npm analyzers are off |

Run it locally:

```powershell
cd backend-springboot; mvn dependency-check:check
```

It needs a free NVD API key. Request one at https://nvd.nist.gov/developers/request-an-api-key (with an email address), then store it as a user environment variable:

```powershell
[Environment]::SetEnvironmentVariable('NVD_API_KEY', '<your key>', 'User')
```

The first run downloads the NVD database, which takes several minutes. Later runs only fetch updates.

### Publish to JFrog Container Registry

The tested image is stored in a local **JFrog Container Registry** (JCR, the free Docker/Helm edition of Artifactory), defined in [`infra/jfrog/docker-compose.yml`](infra/jfrog/docker-compose.yml):

| | |
|---|---|
| UI | http://localhost:8082/ui/ |
| Docker repository | `docker-local` (a local Docker repository in JCR) |
| Image | `localhost:8082/docker-local/network-transactions:<tag>` |
| Database | its own PostgreSQL 16 container (`jcr-postgres`). Current Artifactory 7.x releases no longer start on the embedded database |

**Why crane instead of `docker push` and `docker pull`:** JCR serves the registry over plain HTTP on port 8082. On Docker Desktop, the daemon still insists on HTTPS for it (`remote error: tls: unrecognized name`), for `localhost` and `127.0.0.1` alike, even though `127.0.0.0/8` is on its insecure-registry list. So pushing and pulling go through [crane](https://github.com/google/go-containerregistry/tree/main/cmd/crane) (Google's registry tool, `gcr.io/go-containerregistry/crane:debug`, about 20 MB), which talks to JCR over HTTP with `--insecure`. The pipeline does the same. JCR itself, its UI and its REST API are unaffected.

One-time setup:

1. **Generate the JCR database password** into a git-ignored file, then start JCR. The first start takes about 5 minutes:
   ```powershell
   $b = New-Object byte[] 24; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); "JCR_DB_PASSWORD=$(($b | % { $_.ToString('x2') }) -join '')" | Out-File -Encoding ascii infra/jfrog/.env
   ```
   ```powershell
   docker compose -f infra/jfrog/docker-compose.yml up -d
   ```
2. **Sign in** at http://localhost:8082/ui/ and complete the onboarding: accept the licence agreement, change the default admin password, and create a **Docker** local repository named `docker-local`.
3. **Create an access token** (Administration → User Management → Access Tokens → *Generate Token*) and store it, with the user name, as user environment variables:
   ```powershell
   [Environment]::SetEnvironmentVariable('JFROG_USER', '<user>', 'User')
   ```
   ```powershell
   [Environment]::SetEnvironmentVariable('JFROG_TOKEN', '<access token>', 'User')
   ```
4. **Add both as Harness secrets** (`jfrog_user`, `jfrog_token`) by rerunning `setup` with two extra `--secret` options:
   ```powershell
   node .claude/skills/harness-pipeline-setup/scripts/harness.mjs setup --space network-transactions --repo network-transactions --pipeline build-scan-package --config .harness/pipeline.yaml --secret sonar_token=SONAR_TOKEN --secret nvd_api_key=NVD_API_KEY --secret jfrog_user=JFROG_USER --secret jfrog_token=JFROG_TOKEN
   ```

The pipeline publishes automatically. To work with the registry by hand, first load the credentials into the current PowerShell session (crane receives them as environment variables, never on the command line):

```powershell
$env:JFROG_USER = [Environment]::GetEnvironmentVariable('JFROG_USER','User'); $env:JFROG_TOKEN = [Environment]::GetEnvironmentVariable('JFROG_TOKEN','User')
```

List the tags in JFrog:

```powershell
docker run --rm -e JFROG_USER -e JFROG_TOKEN --entrypoint sh gcr.io/go-containerregistry/crane:debug -c 'echo "$JFROG_TOKEN" | crane auth login host.docker.internal:8082 -u "$JFROG_USER" --password-stdin >/dev/null && crane ls --insecure host.docker.internal:8082/docker-local/network-transactions'
```

Push a local image (here `network-transactions:latest`). The image goes through a temporary `nt.tar` in the current folder, because Windows PowerShell would corrupt a binary stream piped between two programs:

```powershell
docker save network-transactions:latest -o nt.tar; docker run --rm -e JFROG_USER -e JFROG_TOKEN -v "${PWD}:/work" --entrypoint sh gcr.io/go-containerregistry/crane:debug -c 'echo "$JFROG_TOKEN" | crane auth login host.docker.internal:8082 -u "$JFROG_USER" --password-stdin && crane push --insecure /work/nt.tar host.docker.internal:8082/docker-local/network-transactions:latest'; Remove-Item nt.tar
```

Pull the image from JFrog into Docker, then run it:

```powershell
docker run --rm -e JFROG_USER -e JFROG_TOKEN -v "${PWD}:/work" --entrypoint sh gcr.io/go-containerregistry/crane:debug -c 'echo "$JFROG_TOKEN" | crane auth login host.docker.internal:8082 -u "$JFROG_USER" --password-stdin >/dev/null && crane pull --insecure host.docker.internal:8082/docker-local/network-transactions:latest /work/nt.tar'; docker load -i nt.tar; Remove-Item nt.tar
```

`docker load` keeps the registry name, so give the image its short name before running it:

```powershell
docker tag host.docker.internal:8082/docker-local/network-transactions:latest network-transactions:latest; docker run -d --name network-transactions -p 8080:8080 -v nt-data:/app/data network-transactions:latest
```

crane prints a "credentials are stored unencrypted" warning. That refers to a file inside its own throwaway container (`--rm`), which is deleted when the command ends.

You can also browse the image in the JFrog UI: **Artifactory → Artifacts → docker-local → network-transactions**.

### Run the pipeline

One-time setup:

1. **Start Harness** (already done on this machine; the container is named `harness`):
   ```powershell
   docker run -d --name harness -p 3000:3000 -p 3022:3022 -v //var/run/docker.sock:/var/run/docker.sock -v harness-data:/data --restart unless-stopped harness/harness:latest
   ```
2. **Sign up** at http://localhost:3000. The first account becomes the admin.
3. **Create a Harness token** (your user menu → **New token**) and store it, along with the SonarQube token and the NVD key, as user environment variables:
   ```powershell
   [Environment]::SetEnvironmentVariable('HARNESS_TOKEN', '<harness token>', 'User')
   ```
4. **Create the space, repo, secrets and pipeline, and push the code to Harness** (open a new terminal first so it sees the variables):
   ```powershell
   node .claude/skills/harness-pipeline-setup/scripts/harness.mjs setup --space network-transactions --repo network-transactions --pipeline build-scan-package --config .harness/pipeline.yaml --secret sonar_token=SONAR_TOKEN --secret nvd_api_key=NVD_API_KEY
   ```

Each run:

```powershell
node .claude/skills/harness-pipeline-setup/scripts/harness.mjs push --space network-transactions --repo network-transactions
```

```powershell
node .claude/skills/harness-pipeline-setup/scripts/harness.mjs run --space network-transactions --repo network-transactions --pipeline build-scan-package
```

`run` prints a link to the execution in the Harness UI, then each step's status as it changes. If a step fails, it prints that step's last 60 log lines and exits with code 2. You can also start a run from the Harness UI: **Pipelines → build-scan-package → Run**.

Harness keeps its own copy of the repository, so the pipeline runs whatever was last **pushed to Harness**. Push to GitHub as usual, and run `push` before `run`. In Claude Code, the `/harness-pipeline-setup` project skill performs and explains all of these steps.

### Latest pipeline run

**Run #5 (2026-11-29), the first with JFrog publishing, passed all 10 steps in 2 min 26 s.** `publish-jcr` took 10 s and added `ci-20261129-171831` and `latest` to `docker-local/network-transactions`.

Run #3 (2026-11-29) passed all 9 steps in **6 min 45 s**. Runs #1 and #2 failed on the frontend SonarQube scan; the fixes are below. Run #4, with the caches warm, passed in **2 min 9 s**: the NIST scan took 8 s once the NVD database was cached, and the Docker build took 2 s because every layer was cached.

| Step | Time | Result |
|---|---|---|
| backend-tests / frontend-tests | 17 s / 15 s | 55 JUnit and 72 Vitest tests passed (run in parallel) |
| sonar-backend / sonar-frontend | 28 s / 33 s | both quality gates **passed**; 100% coverage imported from JaCoCo and lcov |
| nist-nvd-scan | 3 min 32 s | **0 known vulnerabilities** in the 41 runtime Java libraries. This first run also downloaded the NVD database into the cache |
| docker-build | 1 min 13 s | `network-transactions:latest` and `network-transactions:ci-20261129-161552` on the host |
| sonar-image | 19 s | Dockerfile quality gate **passed**, 0 issues |
| smoke-test | 8 s | the new container served the UI, a deep link and the API |

Pipeline failures found and how they were resolved:

| Run | Failed step | Cause | Fix |
|---|---|---|---|
| #1 | sonar-frontend | `Unable to create directory: /opt/sonar-scanner/.sonar/cache/_tmp`. The `sonar-scanner-cli` image runs as a non-root user, and Docker created the host cache folder as root | Removed the cache mount from the scanner steps (the scanner's download is small) |
| #2 | sonar-frontend | `Fail to create working dir: /gitness/frontend-angular/.scannerwork`. For the same reason, the non-root scanner can't write to the root-owned workspace | Scanner steps use `-Dsonar.working.directory=/tmp/scannerwork`, so the scanner only reads the source code |

When it finishes, run the new image:

```powershell
docker run -d --name network-transactions -p 8080:8080 -v nt-data:/app/data network-transactions:latest
```

## Kubernetes

### What a Kubernetes cluster is, and how Docker containers run inside it

A **Docker container** is one running copy of an image: a process with its own filesystem and network, started by `docker run`. If it crashes, it stays down. If the machine goes away, so does the container.

**Kubernetes** runs containers for you across a group of machines (a **cluster**), and keeps them in the state you describe. You don't start containers yourself. Instead, you give the cluster *desired state* in YAML, for example "one copy of this image, with this disk, reachable on this port". Kubernetes then works continuously to make reality match it.

| Concept | What it is | In this project |
|---|---|---|
| **Node** | A machine (real or virtual) that runs containers. Each node runs a **kubelet** agent and a **container runtime** (containerd), which pulls images and starts containers | Docker Desktop runs a 4-node cluster whose "machines" are themselves Docker containers (*kind*): `desktop-control-plane` and `desktop-worker`, `-worker2`, `-worker3` |
| **Control plane** | The cluster's brain: the **API server** (everything, including `kubectl`, talks to it), the **scheduler** (picks a node for each pod), controllers, and the etcd database that stores the desired state | Runs on `desktop-control-plane` at `https://desktop-control-plane:6443` (on your machine: `127.0.0.1:<port>` via the `docker-desktop` context) |
| **Pod** | The smallest unit Kubernetes runs: one or more containers that share an IP address and volumes. Pods are disposable and are replaced, not repaired | One pod with one container (`app`) from the `network-transactions` image |
| **Deployment** | Desired state for pods: which image, how many replicas, how to update. Its controller creates a **ReplicaSet** per version and replaces pods on rollout. It keeps the old ReplicaSets for rollback | `network-transactions`, 1 replica, `Recreate` updates (SQLite allows only one writer), image pinned by digest |
| **Service** | A stable name and virtual IP in front of a changing set of pods, which load-balances to the ready ones | `network-transactions`: port 80 → container 8080, plus **NodePort 30080** on every node |
| **PersistentVolumeClaim** | A request for storage that outlives pods | `network-transactions-data` (1 Gi), mounted at `/app/data` for the SQLite database |
| **Namespace** | A folder for resources, and the boundary for permissions | `network-transactions` |
| **Secret / ServiceAccount / RBAC** | Credentials, identities for automation, and rules for what each identity may do | `jfrog-pull` (registry login), `harness-deployer` (the pipeline's identity, limited to this namespace) |

What happens when the pipeline deploys a new version:

```mermaid
sequenceDiagram
    autonumber
    participant P as Harness promote pipeline
    participant API as API server<br/>(control plane)
    participant S as Scheduler
    participant K as kubelet + containerd<br/>(worker node)
    participant R as JFrog registry<br/>host.docker.internal:8082
    P->>API: kubectl apply: Deployment with image@sha256:...
    API->>API: Deployment controller creates a new ReplicaSet<br/>(Recreate: old pod stopped first)
    API->>S: new pod needs a node
    S->>API: bind pod to desktop-worker3
    API->>K: run this pod
    K->>R: pull image by digest (jfrog-pull secret, plain HTTP)
    R-->>K: image layers
    K->>K: start container: user 999, read-only root,<br/>volume /app/data, probes on /api/stats/summary
    K-->>API: startup + readiness probes pass: pod Ready
    API-->>P: rollout status: successfully rolled out
    P->>K: smoke test via Service NodePort 30080
```

Kubernetes adds three things over a plain `docker run` of the same image. It **heals**: if the container crashes, or the liveness probe fails, it's restarted; if a node disappears, the pod is scheduled elsewhere. It **rolls out** new versions and keeps the old ones, so `kubectl rollout undo` goes back. And it **separates who may do what**: the pipeline's account can manage only this app's namespace. The container itself is the same image that `docker run` uses. Kubernetes adds the stricter runtime settings from [`k8s/app.yaml`](k8s/app.yaml): a non-root user, a read-only root filesystem with a writable `/tmp`, no Linux capabilities, memory limits, and health probes.

### Promote to Kubernetes with Harness

A second pipeline, `promote-to-k8s` ([`.harness/promote.yaml`](.harness/promote.yaml)), takes an image that `build-scan-package` tested and published to JFrog, and promotes it to the Docker Desktop cluster. It doesn't rebuild anything: what gets deployed is byte-for-byte the image that passed the gates.

```mermaid
flowchart LR
    jcr[(JFrog docker-local<br/>:latest / :ci-timestamp)] --> r
    subgraph promote[" promote-to-k8s pipeline "]
        direction LR
        r[1 - resolve-image<br/>tag → sha256 digest<br/>+ ci release tag]
        c[2 - configure-nodes<br/>containerd may pull<br/>from JFrog over HTTP]
        d[3 - deploy<br/>as harness-deployer<br/>pull secret + manifests<br/>rollout status]
        s[4 - smoke-test<br/>UI + API via<br/>NodePort 30080]
        m[5 - mark-promoted<br/>JFrog tag k8s-local]
        rb[rollback<br/>only on failure:<br/>rollout undo]
        r --> c --> d --> s --> m
        d -. fails .-> rb
        s -. fails .-> rb
    end
    d --> k8s[(Kubernetes namespace<br/>network-transactions)]
    m --> jcr
```

- **Immutable:** the tag (`PROMOTE_TAG`, default `latest`) is resolved to its **digest**, and the Deployment uses `image@sha256:...`. A later push to `latest` can't change what's running. The rollout history shows which `ci-<timestamp>` release is deployed.
- **Least privilege:** the pipeline deploys as the `harness-deployer` service account, created by [`k8s/bootstrap.yaml`](k8s/bootstrap.yaml). It can manage Deployments, Services, PVCs, Secrets and read pods in the `network-transactions` namespace, and nothing else. It can't touch other namespaces or anything cluster-wide. Your admin kubeconfig never leaves your machine. The token and the cluster's CA certificate are Harness secrets (`kube_token`, `kube_ca`).
- **Registry access:** Kubernetes really pulls from JFrog, using the `jfrog-pull` image pull secret. Because JFrog serves plain HTTP, `configure-nodes` writes a containerd registry setting into each node (`/etc/containerd/certs.d/host.docker.internal:8082/hosts.toml`). This is the same fix the Docker daemon couldn't take, applied where Kubernetes pulls. It's rewritten on every run, so a Docker Desktop cluster reset doesn't break the pipeline.
- **Networking:** steps that talk to the cluster run on the nodes' Docker network (`kind`), so they reach the API server as `desktop-control-plane:6443` with full TLS verification, and the app as `desktop-control-plane:30080`.
- **Safe failure:** if the rollout or the smoke test fails, the `rollback` step (`when: failure()`) runs `kubectl rollout undo` to the previous revision.

**One-time setup** (already done on this machine):

```powershell
kubectl --context docker-desktop apply -f k8s/bootstrap.yaml
```

Store the deploy token and the cluster CA as user environment variables (nothing is printed), then add them to Harness and register the pipeline:

```powershell
$t = kubectl --context docker-desktop -n network-transactions get secret harness-deployer-token -o jsonpath='{.data.token}'; [Environment]::SetEnvironmentVariable('KUBE_DEPLOY_TOKEN', [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($t)), 'User'); [Environment]::SetEnvironmentVariable('KUBE_CA_DATA', (kubectl config view --raw --minify --context docker-desktop -o jsonpath='{.clusters[0].cluster.certificate-authority-data}'), 'User'); Remove-Variable t
```

```powershell
node .claude/skills/harness-pipeline-setup/scripts/harness.mjs setup --space network-transactions --repo network-transactions --pipeline promote-to-k8s --config .harness/promote.yaml --secret kube_token=KUBE_DEPLOY_TOKEN --secret kube_ca=KUBE_CA_DATA
```

**Promote** (after `build-scan-package` has published a new image):

```powershell
node .claude/skills/harness-pipeline-setup/scripts/harness.mjs run --space network-transactions --repo network-transactions --pipeline promote-to-k8s
```

To promote a specific older build, which also works as a rollback, change `PROMOTE_TAG` in `.harness/promote.yaml` to that `ci-<timestamp>` tag and push.

**Open the app** running in Kubernetes:

```powershell
kubectl --context docker-desktop -n network-transactions port-forward svc/network-transactions 8090:80
```

Then open http://localhost:8090. Useful commands:

```powershell
kubectl --context docker-desktop -n network-transactions get pods,svc,pvc -o wide
```

```powershell
kubectl --context docker-desktop -n network-transactions rollout history deployment/network-transactions
```

```powershell
kubectl --context docker-desktop -n network-transactions logs deployment/network-transactions --tail 50
```

**First promotion** (run #1, 2026-11-29) passed all steps in **26 s**:

| Step | Time | Result |
|---|---|---|
| resolve-image | 1 s | `latest` = release `ci-20261129-171831`, `sha256:92a1fa07…` |
| configure-nodes | 1 s | all 4 nodes configured |
| deploy | 21 s | `jfrog-pull` secret, PVC, Deployment and Service created; pod `Running` on `desktop-worker3`; change cause "promote ci-20261129-171831 via Harness" |
| smoke-test | < 1 s | UI, deep link and API OK through NodePort 30080 |
| mark-promoted | 1 s | JFrog tags now `ci-20261129-161955`, `ci-20261129-171831`, `k8s-local`, `latest` |
| rollback | skipped | nothing failed |

**Latest promotion:** after Spring Boot Actuator was added, `build-scan-package` run #6 published `ci-20261129-182004`, and `promote-to-k8s` run #3 deployed it as **revision 2** ("promote ci-20261129-182004 via Harness"). That rollout replaced the pod. The new pod serves `/actuator/prometheus`, and Prometheus scrapes it as `env="k8s"`; see [Monitoring](#monitoring-with-prometheus-and-grafana).

## Monitoring with Prometheus and Grafana

### What they do

Monitoring answers questions like "is it up?", "how busy is it?", "how much memory is it using?" and "when did that change?" with numbers recorded over time. Two open-source tools split the job:

| | **Prometheus** | **Grafana** |
|---|---|---|
| Role | Collects and stores the numbers | Shows the numbers |
| How | Every 15 s it **scrapes** (fetches over HTTP) each target's `/metrics` page: plain text lines such as `http_requests_total{status="200"} 1027`. It stores each line as a **time series** (metric name + labels → values over time) | Connects to Prometheus as a **data source**, sends it queries, and draws the results as dashboards: graphs, gauges and tables. It can also send alerts |
| Query language | **PromQL**, for example `up` (is each target reachable: 1 or 0) or `rate(http_server_requests_seconds_count[5m])` (requests per second over 5 minutes) | Uses PromQL from Prometheus. Dashboards are made of panels, each with a query |
| UI | http://localhost:9090: run queries, see **Status → Target health** | http://localhost:3001: dashboards, **Explore**, alerting |

The model is **pull-based**: Prometheus visits the targets, the targets don't push. To monitor something, it only has to serve a `/metrics` page, and you add it to `prometheus.yml`.

```mermaid
flowchart LR
    subgraph compose[" infra/monitoring - Docker Compose project 'monitoring' "]
        prom[(Prometheus<br/>localhost:9090<br/>time-series DB, 15 days)]
        graf[Grafana<br/>localhost:3001<br/>dashboards + alerts]
    end
    prom -- "scrape /metrics every 15 s" --> prom
    prom -- "scrape grafana:3000/metrics" --> graf
    prom -- "env=dev: host.docker.internal:8080<br/>/actuator/prometheus" --> dev[network-transactions<br/>dev server<br/>mvn spring-boot:run]
    prom -- "env=k8s: desktop-control-plane:30080<br/>/actuator/prometheus<br/>(via the 'kind' network)" --> k8s[network-transactions<br/>Kubernetes pod]
    graf -- "PromQL queries<br/>(data source + dashboard,<br/>auto-provisioned)" --> prom
    you([You, in the browser]) --> graf
    you --> prom
```

### How the app exposes metrics

The backend uses **Spring Boot Actuator** with the **Micrometer Prometheus registry** (`spring-boot-starter-actuator` and `micrometer-registry-prometheus` in `backend-springboot/pom.xml`). Micrometer records metrics inside the app, and Actuator publishes them in Prometheus' text format. Settings in `application.properties`:

| Setting | Effect |
|---|---|
| `management.endpoints.web.exposure.include=health,info,prometheus` | Only `/actuator/health`, `/actuator/info` and `/actuator/prometheus` are reachable over HTTP. Sensitive endpoints such as `/actuator/env`, `/actuator/beans` and `/actuator/heapdump` return 404 |
| `management.endpoint.health.probes.enabled=true` | Adds `/actuator/health/liveness` and `/actuator/health/readiness`, Kubernetes-style health groups |
| `management.metrics.tags.application=${spring.application.name}` | Every metric carries `application="network-transactions-backend"` |
| `management.metrics.distribution.percentiles-histogram.http.server.requests=true` | Request latency is recorded as a histogram (`http_server_requests_seconds_bucket`), so Prometheus can compute percentiles per endpoint |

What you get, among about 300–500 metric lines: HTTP requests by method, URI and status (`http_server_requests_seconds_*`), JVM memory, garbage collection and threads (`jvm_*`), CPU and uptime (`process_*`), and the database connection pool (`hikaricp_connections_*`). `ActuatorEndpointsTest` checks all of this, including that the sensitive endpoints stay hidden.

### The local stack

[`infra/monitoring/`](infra/monitoring) holds:

| File | What it sets up |
|---|---|
| [`docker-compose.yml`](infra/monitoring/docker-compose.yml) | `prom/prometheus` on **9090**, with a persistent `prometheus-data` volume, 15-day retention and live config reload. It's attached to the Docker Desktop Kubernetes `kind` network so it can reach the cluster nodes. `grafana/grafana` on **3001**, because 3000 is Harness, with a persistent `grafana-data` volume and sign-up disabled. Grafana's **Prometheus data source** and **dashboard provider** are provisioned automatically (inline `configs` blocks) |
| [`prometheus.yml`](infra/monitoring/prometheus.yml) | What to scrape: Prometheus itself, Grafana (`grafana:3000`), and the **network-transactions** backend at `/actuator/prometheus` in two places, told apart by an `env` label: `dev` (`host.docker.internal:8080`, the `mvn spring-boot:run` server) and `k8s` (`desktop-control-plane:30080`, the Kubernetes Service's NodePort). The Kubernetes target needs no port-forward |
| [`grafana/dashboards/network-transactions.json`](infra/monitoring/grafana/dashboards/network-transactions.json) | The **Network Transactions - Backend** dashboard, loaded into the *Network Transactions* folder |

The dashboard has an **Environment** selector (`dev`, `k8s` or both) and these panels:

| Panel | PromQL (simplified) |
|---|---|
| Up, Uptime | `up{job="network-transactions"}`, `process_uptime_seconds` |
| Requests / s (API) | `sum by (env) (rate(http_server_requests_seconds_count{uri=~"/api/.*"}[...]))` |
| 5xx error ratio | 5xx request rate ÷ all request rate (404s and other 4xx are not errors here) |
| Request rate by endpoint | `sum by (env, method, uri) (rate(http_server_requests_seconds_count[...]))` |
| Latency p95 by endpoint | `histogram_quantile(0.95, sum by (le, env, uri) (rate(http_server_requests_seconds_bucket[...])))` |
| JVM heap used / committed | `jvm_memory_used_bytes{area="heap"}`, `jvm_memory_committed_bytes{area="heap"}` |
| Process CPU | `process_cpu_usage` |
| Database connection pool | `hikaricp_connections_active`, `_pending`, `_max` |

Every panel query was checked against Prometheus with traffic on both instances. Each returned data for `dev` and `k8s`: about 4 requests per second each, a 0% 5xx ratio, p95 latencies of 5–17 ms, 50–70 MB of heap used, and 1 of 1 pool connections.

If Docker Desktop Kubernetes is turned off, the `kind` network doesn't exist and `docker compose up` fails. Remove `kind` from the prometheus service's `networks` and the `k8s` target from `prometheus.yml`.

Start, check and stop:

```powershell
docker compose -f infra/monitoring/docker-compose.yml up -d
```

```powershell
docker compose -f infra/monitoring/docker-compose.yml ps
```

```powershell
docker compose -f infra/monitoring/docker-compose.yml down
```

`down` keeps the data volumes; add `-v` to delete them too.

**First steps:**
1. Start what you want to monitor: the dev backend (`cd backend-springboot; mvn spring-boot:run`) and/or the Kubernetes deployment (the `promote-to-k8s` pipeline).
2. Open http://localhost:9090/targets. `prometheus`, `grafana` and `network-transactions` (`env` `dev` and `k8s`) should be **UP**. A target for something that isn't running shows **DOWN**.
3. In Prometheus' **Query** page, run `up`, or `sum by (env) (rate(http_server_requests_seconds_count[1m]))` for requests per second.
4. Open http://localhost:3001 and sign in as `admin` / `admin`. Grafana immediately asks you to choose a new password.
5. Open **Dashboards → Network Transactions → Network Transactions - Backend**. Use the app for a minute to see traffic appear. **Explore** runs your own PromQL queries as graphs.

You can also read the raw metrics directly: http://localhost:8080/actuator/prometheus (dev server), or http://localhost:8090/actuator/prometheus while the Kubernetes port-forward is running.

**Changing what's scraped:** edit `prometheus.yml`, then reload it without a restart:

```powershell
curl.exe -X POST http://localhost:9090/-/reload
```

Grafana reloads the dashboard file every 30 s. You can also edit the dashboard in the UI (`allowUiUpdates`), but to keep a change, export the JSON into `grafana/dashboards/`.

### The dashboard

**Dashboards → Network Transactions → Network Transactions - Backend** (direct link: http://localhost:3001/d/network-transactions), with *Environment* set to **All** and the last hour shown:

- **Up:** both instances, `dev` (the `mvn spring-boot:run` server) and `k8s` (the Kubernetes pod), are UP.
- **Uptime:** the `k8s` pod had been running about 1.4 hours, since promotion run #3, and the restarted dev server about 18 minutes.
- **Requests / s:** `k8s` shows a steady trickle even when nobody uses the app. Most of it is Kubernetes' readiness and liveness probes, which call `/api/stats/summary` every 10 s and 20 s.
- **Request rate and latency by endpoint:** the spike around 14:30 is a burst of test traffic sent to both instances. p95 latencies stay around 5–20 ms.
- **5xx error ratio:** 0% for both. The test traffic's 404s for an unknown client aren't counted as errors.
- **Lower panels:** JVM heap used and committed, process CPU (below 1%), and the SQLite connection pool (1 connection, none waiting).

![Grafana dashboard Network Transactions - Backend: dev and k8s both up, request rate, p95 latency, 5xx ratio, JVM heap, CPU and HikariCP pool panels](docs/grafana-dashboard.png)

## Frontend tests (Vitest)

### How the test setup works

The frontend uses the test runner that comes with Angular 22: the **`@angular/build:unit-test`** builder (`ng test`) running **[Vitest](https://vitest.dev/) 5** in a **jsdom** browser environment. There is no Karma, Jasmine or separate `vitest.config.ts`. The Angular CLI compiles the specs with the same esbuild pipeline as the app and hands them to Vitest.

| Piece | Where | What it does |
|---|---|---|
| Test runner | `angular.json` → `test` target, `"builder": "@angular/build:unit-test"` | Finds every `src/**/*.spec.ts`, builds them and runs them with Vitest in jsdom |
| Vitest globals | `tsconfig.spec.json` → `"types": ["vitest/globals"]` | Makes `describe`, `it`, `expect` and `vi` available without imports |
| Coverage | `angular.json` → `test.options`, plus the `@vitest/coverage-v8` dev dependency (same version as `vitest`) | V8 coverage over **every** `src/app/**/*.ts` file (`coverageInclude`), so untested files count as 0% instead of disappearing. Specs are excluded. Reporters: `lcov` (for SonarQube and the HTML report) and `text-summary` |
| Shared test helpers | `src/testing/test-helpers.ts` | Fake `matchMedia`, a fake Chart.js factory, and sample clients, transactions and hourly series. Excluded from the app build (`tsconfig.app.json`) and treated as test code by SonarQube (`sonar-project.properties`) |
| Change detection | — | The app is zoneless, so specs wait for rendering with `await fixture.whenStable()` |

Run the tests:

```powershell
cd frontend-angular; npm test
```

`npm test` (`ng test`) runs in watch mode and reruns on every save.

```powershell
cd frontend-angular; npm run test:coverage
```

This is a single run with coverage. It prints a summary and writes `coverage/network-dashboard/index.html` and `lcov.info`.

Patterns the specs use:
- **HTTP:** `provideHttpClient()` + `provideHttpClientTesting()`. Specs answer each request with `HttpTestingController.expectOne(...).flush(...)`, including error responses (`{ status: 404 }`, and `{ status: 0 }` for "backend unreachable"). `afterEach(() => http.verify())` fails a test that leaves a request unanswered.
- **Chart.js:** jsdom has no `<canvas>` drawing context, so `RequestsChart` gets its chart from an injectable `CHART_FACTORY`. Specs provide a fake that records the config and `update` / `destroy` calls. The chart config, tooltip and tick formatters, and the crosshair plugin are plain exported functions, tested directly.
- **Browser APIs jsdom lacks:** `window.matchMedia` is replaced by a controllable fake, which lets a spec trigger a light/dark switch. `window.confirm` is replaced with `vi.spyOn(window, 'confirm')`.
- **Real DOM events:** buttons, selects, the search box and form submits are driven with `click()` / `dispatchEvent(...)`, so the template's event bindings are covered too, not just the component methods.

### Frontend test suite

72 tests in 8 spec files give **100% line and branch coverage** of `src/app`. SonarQube agrees (100% lines and branches). `src/main.ts` only bootstraps the app, so it is excluded from coverage with `sonar.coverage.exclusions`.

| Spec | What it covers |
|---|---|
| `api.service.spec.ts` | every REST call: URL, method, body and query parameters (including which filters are left out); every branch of `errorMessage` |
| `format.spec.ts` | byte units up to TB, hour labels, `datetime-local` conversions, the current time (with fake timers) |
| `app.spec.ts`, `app.config.spec.ts` | navigation links, routes and redirect, providers, protocol and status lists |
| `dashboard/requests-chart.spec.ts` | theme colors from CSS variables, crosshair drawing, chart config and formatters, the real `CHART_FACTORY` (creates a Chart.js instance), the component's create / update / theme-rebuild / destroy cycle |
| `dashboard/dashboard-page.spec.ts` | summary tiles, failure rate (including 0 transactions), total and peak (including ties), the 24/48/72h buttons, the client filter select, chart/table toggle, load errors |
| `transactions/transactions-page.spec.ts` | rows, empty state, pager text; every filter control; page size and «/‹/›/» paging; sort toggling and indicators; create / edit / save errors / Cancel / backdrop close; delete with confirm yes / no / error |
| `clients/clients-page.spec.ts` | list, filter over every field (case- and whitespace-insensitive), hostname validation message, create / edit / conflict error / Cancel / backdrop close, delete with confirm yes / no / error |

### Frontend test failures found and how they were resolved

Getting from 2 tests to 72 went through these failures:

| # | Symptom | Root cause | Resolution |
|---|---|---|---|
| 1 | Coverage reported **100%** with only 2 tests | By default V8 coverage only counts files a test imports, so untested pages, services and the chart didn't appear at all | `coverageInclude: ["src/app/**/*.ts"]` in `angular.json`. The honest starting figure was 7.7% of lines locally and 10.9% in SonarQube |
| 2 | `RequestsChart` couldn't be tested: jsdom has no canvas drawing context and no `window.matchMedia` | The component called `new Chart(...)` directly and read the theme inline | **Code change:** chart creation moved behind an injectable `CHART_FACTORY`, and the config, colors and crosshair became exported pure functions (`buildChartConfig`, `readChartColors`, `crosshairPlugin`). Specs inject a fake factory and stub `matchMedia` |
| 3 | `ng build` would have failed type-checking once shared helpers sat in `src/app` (they use the test-only `vi` global) | `tsconfig.app.json` compiles every `.ts` under `src` except `*.spec.ts` | Moved the helpers to `src/testing/`, excluded that folder in `tsconfig.app.json`, included it in `tsconfig.spec.json`, and marked it as test code in `sonar-project.properties` |
| 4 | `TypeError: Cannot read properties of null (reading 'content')`, followed by `Cannot configure the test module when the test module has already been instantiated` in the next test | A dashboard spec flushed `null` as the transactions page, which crashed the component's subscriber. The uncaught error then left TestBed in a broken state for the following test | Flush a real (empty) page object |
| 5 | `Expected no open requests, found 2: GET /api/clients, GET /api/transactions` | When the summary request fails, the dashboard's `forkJoin` errors out, but the testing backend still lists the other two requests as open | The spec takes them off the open list with `http.match(...)` without answering them |
| 6 | "Client list failed" error expected but `error()` was `null` | **App quirk, not fixed:** on the transactions page, a successful page load clears `error`, which also hides an earlier "couldn't load clients" message | The spec answers in the order that shows the message and documents the quirk. Fixing it would mean separate error messages for the client list and the page |
| 7 | Lines were 100% but branches only 94% | Template event bindings (`[(ngModel)]` on the filter selects, search box and page-size select; « / » buttons; form `ngSubmit`; the dashboard client select) were only exercised by calling component methods directly | Added specs that change those controls through real DOM `change`, `input`, `keyup.enter`, `search`, `click` and `submit` events |

## Backend tests and coverage (JaCoCo)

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

### Backend test suite

62 JUnit 5 tests give **100% line, branch and instruction coverage** of the backend: 0 of 1,905 instructions, 0 of 56 branches and 0 of 261 lines missed.

| Test class | Kind | What it covers |
|---|---|---|
| `DnsClientControllerTest` | MockMvc + SQLite | `/api/clients`: list, get, create, update, delete, 404 / 409 / 400 responses, deleting a client together with its transactions, the `active` default |
| `NetworkTransactionControllerTest` | MockMvc + SQLite | `/api/transactions`: paging, sorting (including by the joined client hostname), every filter, create with and without a timestamp, update, delete, 404 / 400 responses |
| `StatsControllerTest` | MockMvc + SQLite | requests per hour (default, per client, range clamping), summary, CORS preflight allowed from `localhost:4200` and refused from other origins |
| `SpaControllerTest` | MockMvc | Angular deep links (`/transactions`, `/clients`) forward to `index.html` in the Docker image |
| `ActuatorEndpointsTest` | MockMvc | `/actuator/health` and its liveness/readiness groups are UP; `/actuator/prometheus` serves JVM, HTTP (with histograms), HikariCP and `application`-labelled metrics; `env`, `beans`, `heapdump` and `loggers` are not exposed |
| `NetworkTransactionsApplicationTests` | Spring context | seeded data, hourly buckets, starting the app through `main()` |
| `SampleDataSeederTest` | Unit (Mockito, fixed `Clock`) | skips seeding when data exists; generated clients and transactions; every protocol and status; the incident spike; weekday, night and weekend traffic weights |
| `HostnameRegexTest` | Unit | valid and invalid hostnames, and a 10,000-character input |
| `EntityAccessorsTest` | Unit | every field of both JPA entities |

The integration tests share one cached Spring context with a freshly seeded `target/test-network-transactions.db`. Each test runs in a transaction that is rolled back afterwards, so tests don't affect each other.

### Backend (JUnit) test failures found and how they were resolved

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
| Docker image definition | `network-transactions-image` | `sonarsource/sonar-scanner-cli` (CI pipeline) | `.harness/pipeline.yaml` (`sonar-image` step) | n/a (`Dockerfile` IaC rules) |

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
| Coverage | 100.0% (lines 100.0%, branches 100.0%) | |
| Duplications | 0.0% | |
| Size | 1,087 lines of code, cognitive complexity 26 | |

Top open issues (4 total):

| Severity | Type | Location | Issue |
|---|---|---|---|
| MEDIUM | MAINTAINABILITY | `src/app/transactions/transactions-page.ts:230` | Extract this nested ternary operation into an independent statement. |
| LOW | MAINTAINABILITY | `src/app/app.config.ts:11` | The signature '(): HttpFeature<HttpFeatureKind.Fetch>' of 'withFetch' is deprecated. |
| LOW | MAINTAINABILITY | `src/app/app.config.ts:1` | 'withFetch' is deprecated. |
| LOW | MAINTAINABILITY | `src/app/dashboard/dashboard-page.ts:126` | Prefer using an optional chain expression instead, as it's more concise and easier to read. |
<!-- sonar-frontend:end -->

Frontend coverage went from **10.9%** on the first scan (2 tests) to **100%** of lines and branches (72 tests); see [Frontend tests (Vitest)](#frontend-tests-vitest). The 4 code smells from the first scan remain open:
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

The SonarQube projects page with all three projects, from the Harness pipeline's scans. All three pass the quality gate with 0.0% duplication:

| Project | Size | Issues | Coverage |
|---|---|---|---|
| Backend (Spring Boot) | 912 lines (Java, XML) | none | 100% |
| Docker image (`Dockerfile`, IaC rules) | 28 lines | none | not applicable |
| Frontend (Angular) | 1.1k lines (TypeScript, CSS, HTML) | 4 maintainability code smells, listed under [Latest results: frontend](#latest-results-frontend) | 100% |

![SonarQube projects page: backend, Docker image and frontend projects all pass the quality gate; backend and frontend at 100% coverage](docs/sonarqube-report.png)

## Harness pipeline

The **Pipelines** page of the `network-transactions` repository in the local Harness Open Source UI, listing both pipelines with their latest run at the time of the screenshot: `build-scan-package` run #5 (commit `9d74e23`, about 2 minutes, the first run with JFrog publishing) and `promote-to-k8s` run #1 (commit `8153d20`, 25 s, the first promotion to Kubernetes).

![Harness Open Source Pipelines page: build-scan-package run 5 and promote-to-k8s run 1, both passed](docs/harness-build-scan-package-list.png)

Run #5 of the `build-scan-package` pipeline (commit `9d74e23`), opened in the Harness UI. It was the first run with the JFrog publish step, and all ten steps passed in 2 min 25 s: clone, the two test steps, the three scans, the Docker build, the image scan, the smoke test and `publish-jcr`. See [CI/CD with Harness](#cicd-with-harness) for how the pipeline works and how to run it.

![Harness Open Source: build-scan-package run #5, all ten steps passed in 2 minutes 25 seconds, including publishjcr](docs/harness-build-scan-package.png)

## JFrog Container Registry

The `network-transactions` Docker package in the local JFrog Container Registry (**Artifactory → Packages**). This screenshot was taken after the first push, which created the `ci-20261129-161955` and `latest` tags (2 versions). Each pipeline run adds its own `ci-<timestamp>` tag and moves `latest`. See [Publish to JFrog Container Registry](#publish-to-jfrog-container-registry) for setup, pushing and pulling.

![JFrog Container Registry: network-transactions Docker package in docker-local with 2 versions, latest ci-20261129-161955](docs/jfrog-container-registry.png)

## Harness promote-to-k8s pipeline

Run #2 of the `promote-to-k8s` pipeline (commit `89e82c3`) in the Harness UI. All six steps passed in 6 s: clone, resolve-image, configure-nodes, deploy, smoke-test and mark-promoted. The `rollback` step only runs when an earlier step fails, so it was skipped. This run was quick because the same image digest was already deployed: the Deployment didn't change, so Kubernetes had nothing to roll out. See [Promote to Kubernetes with Harness](#promote-to-kubernetes-with-harness) for how it works.

![Harness Open Source: promote-to-k8s run 2, all steps passed in 6 seconds, rollback skipped](docs/harness-promote-to-k8s-pipeline.png)
