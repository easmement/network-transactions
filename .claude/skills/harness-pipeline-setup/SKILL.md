---
name: harness-pipeline-setup
description: Set up a CI/CD pipeline on a local Harness Open Source server (the harness/harness Docker image, formerly Gitness) that tests the code, runs SonarQube code quality scans and a NIST NVD vulnerability scan of open-source dependencies (OWASP Dependency-Check), builds a runnable Docker image, smoke-tests it, optionally publishes it to a local JFrog Container Registry, optionally promotes it to the Docker Desktop Kubernetes cluster with a second pipeline, and optionally monitors it with Prometheus + Grafana (Spring Boot Actuator metrics); then push the code, run the pipelines and report the results. Use when the user asks for a Harness pipeline, CI/CD on Harness / Gitness, pipeline security scans, NIST / NVD / CVE dependency scanning, publishing images to JFrog / Artifactory / JCR, deploying or promoting to (local) Kubernetes, Prometheus / Grafana / Actuator monitoring of the deployed app, or to (re)run a Harness pipeline.
---

# Harness Open Source CI/CD pipeline with SonarQube + NIST NVD scans

Builds on a local Docker host:
- **Harness Open Source** at `http://localhost:3000` (`harness/harness` image)
- **SonarQube** at `http://localhost:9000` (see the `sonarqube-scan` skill for configuring each project)

Files in this skill:
- `scripts/harness.mjs` - Harness REST API helper (Node 18+): `setup` (space, repo, push, secrets, pipeline),
  `push`, and `run` (trigger, follow step statuses, print failed step logs; exit 2 on failure).
- `assets/pipeline-template.yaml` - pipeline skeleton with the patterns below. Adapt the steps to the project.

Reference implementation in this repo: `.harness/pipeline.yaml`, `Dockerfile`, README "CI/CD with Harness".

## 1. Start Harness (ask first if no container exists)

```bash
docker ps --filter name=harness --format '{{.Names}} {{.Status}}'
docker run -d --name harness -p 3000:3000 -p 3022:3022 \
  -v //var/run/docker.sock:/var/run/docker.sock -v harness-data:/data \
  --restart unless-stopped harness/harness:latest      # '//' keeps Git Bash from rewriting the path
```

The Docker socket mount is required: Harness runs every pipeline step as a container on the host's Docker.
Check that `curl -s -o /dev/null -w '%{http_code}' http://localhost:3000/` returns 200.

## 2. Things only the user can do (never do these for them)

- **Sign up.** The first account created at `http://localhost:3000` becomes the admin. Never create accounts or
  type passwords for the user.
- **Harness token:** user menu -> **New token** -> stored as a user environment variable `HARNESS_TOKEN`.
- **SonarQube token:** `SONAR_TOKEN` (see the `sonarqube-scan` skill).
- **NIST NVD API key:** free, requested with an email address at https://nvd.nist.gov/developers/request-an-api-key,
  stored as `NVD_API_KEY`. Dependency-Check 13 **fails** with an empty key ("Invalid API Key, length of 0"),
  so the scan can't run without one.

Ask them to store each value without pasting it into the chat:
```powershell
[Environment]::SetEnvironmentVariable('HARNESS_TOKEN', '<token>', 'User')
```
Never print, log, or commit any of these values. When checking, print only "set" or "not set". Never use
`${VAR:-not set}` with a real variable: it prints the value when the variable is set.

## 3. Write the pipeline (`.harness/pipeline.yaml`)

Harness Open Source pipeline facts (from the docs and the running instance's `/openapi.yaml`):
- `kind: pipeline` -> `spec.stages[]` with `type: ci` -> `spec.steps[]`. Step types: `run`, `plugin`,
  `background`, `parallel`. Steps run in order; wrap steps in `type: parallel` to run them together.
- **Stages share no files.** Keep test -> scan -> build -> verify in **one stage**; the workspace (the repo
  root) is shared between the steps of a stage.
- Run step: `container` (an image, or `{image, privileged, network, network_mode, pull}`), `script`, `envs`,
  `shell`, and `mount: [{name, path}]`.
- Stage `volumes`: `type: host` with `spec.path` (a Docker host path; used for caches and
  `/var/run/docker.sock`), or `type: temp`.
- Secrets: `${{ secrets.get("name") }}` in `envs`. Secrets are created in the space (step 4).
- Step containers reach host services through `http://host.docker.internal:<port>` (Docker Desktop).
- Conditions: `when: failure()`, `when: build.event == "manual"`, etc.

Recommended steps (see `assets/pipeline-template.yaml`):
1. **Tests with coverage**, in parallel per app. Maven: `mvn -B -ntp verify` (JaCoCo); npm: `npm ci` plus a coverage script (lcov).
2. **Scans**, in parallel:
   - SonarQube per project with `-Dsonar.host.url=$SONAR_HOST_URL -Dsonar.qualitygate.wait=true`, so a failed
     quality gate fails the pipeline. Maven: `mvn sonar:sonar`; others: the `sonarsource/sonar-scanner-cli` image.
   - **NIST NVD scan:** `mvn dependency-check:check` (OWASP Dependency-Check Maven plugin, configured in the
     pom with `nvdApiKeyEnvironmentVariable=NVD_API_KEY`, `failBuildOnCVSS` and a suppression file; OSS Index
     disabled unless the user has OSS Index credentials). For npm-only projects, run the
     `owasp/dependency-check` image or use `npm audit` (GitHub Advisory Database, not NIST).
3. **Docker build** with `docker:cli` and the host socket mounted, so the image stays runnable on the host.
4. **SonarQube scan of the image definition.** SonarQube can't scan a built image's binary layers. It analyzes
   the Dockerfile with its IaC Docker rules (`-Dsonar.sources=Dockerfile,.dockerignore`, its own project key).
5. **Smoke test:** `docker run` the new image on a spare port, wait for the health endpoint at
   `host.docker.internal:<port>`, check the UI and API, then `docker rm -f`.

Mount host-path caches for `/root/.m2` (this also holds the NVD database, about 1 GB after the first update)
and npm. Without them, every run downloads everything again. **Don't** mount a host cache into
`sonarsource/sonar-scanner-cli` steps. That image runs as a non-root user, and Docker creates missing host
folders as root, so the scanner fails with `Unable to create directory: /opt/sonar-scanner/.sonar/cache/_tmp`.
The scanner's download is small, so skip the cache. Host-path caches work for images that run as root
(`maven`, `node`). For the same reason, the scanner can't create `.scannerwork` in the root-owned workspace.
Always pass `-Dsonar.working.directory=/tmp/scannerwork` to `sonar-scanner-cli` steps.

### Optional: publish to a local JFrog Container Registry (JCR)

Reference: `infra/jfrog/docker-compose.yml` and the `publish-jcr` step in `.harness/pipeline.yaml`.
- **JCR needs PostgreSQL.** Current Artifactory 7.x (`releases-docker.jfrog.io/jfrog/artifactory-jcr`) refuses
  to start on its embedded database ("Cannot start the application with a database other than PostgreSQL").
  Run it with a `postgres` service, and set `JF_SHARED_DATABASE_TYPE/DRIVER/URL/USERNAME/PASSWORD`. Generate the
  DB password into a git-ignored `.env` and never print it.
- **Set `JF_JFCONNECT_ENABLED=false`.** JCR doesn't ship the JFrog Connect service, but it's enabled by default.
  Entitlement lookups then fail with `UNIMPLEMENTED` once a second, and the UI never gets past its loading screen.
- The first start takes about 5 minutes. Check `/router/api/v1/system/health` (every service `HEALTHY`) and that
  `/ui/login/` renders.
- **User-only steps:** first login, accepting the EULA, changing the admin password, creating a Docker local
  repository (the wizard's **Docker** option creates `docker-local`), and generating an access token
  (`JFROG_USER`, `JFROG_TOKEN`). Then pass `--secret jfrog_user=JFROG_USER --secret jfrog_token=JFROG_TOKEN`
  to `setup`. To check the token without printing it:
  `curl -H "Authorization: Bearer $T" http://localhost:8082/artifactory/api/repositories?packageType=docker`.
- **Don't use `docker push` or `docker pull` against it on Docker Desktop.** The daemon insists on HTTPS for the
  HTTP-only registry (`tls: unrecognized name`), even though `127.0.0.0/8` is on its insecure list. Use crane
  (`gcr.io/go-containerregistry/crane:debug`, about 20 MB; get the user's OK before the first pull) with `--insecure` at
  `host.docker.internal:8082`. In the pipeline, stream it: `docker save IMG | docker run -i ... crane:debug sh -c
  'cat > /tmp/i.tar && crane auth login ... --password-stdin && crane push --insecure /tmp/i.tar TARGET'`.
  In Windows PowerShell, go through a file instead (`docker save -o`, then a volume mount), because PowerShell
  corrupts binary pipes between programs. `docker load` of a crane-pulled tar keeps the registry name, so
  `docker tag` it back.

### Optional: promote to local Kubernetes (Docker Desktop) with a second pipeline

Reference: `.harness/promote.yaml`, `k8s/bootstrap.yaml`, `k8s/app.yaml`, README "Kubernetes". Keep build and
promotion as **separate pipelines**: promotion deploys an image that was already tested and published, and never rebuilds.

1. **Inspect the cluster first:** `kubectl config get-contexts`, `kubectl get nodes -o wide`.
   - Node names `desktop-control-plane` / `desktop-worker*` with runtime `containerd` mean the cluster is **kind-based**: nodes
     are Docker containers on the `kind` network, each with its own containerd, so it can't see images in the host's
     Docker. A single node `docker-desktop` means kubeadm mode (shared images). Adapt the flow to the mode.
   - The host kubeconfig points at `https://127.0.0.1:<port>`, which a step container can't reach. Run kubectl steps
     with `container: {image: alpine/kubectl:<server version>, network: kind}` and use
     `https://desktop-control-plane:6443`. That name is in the API server certificate's SANs, so TLS verification
     works. Check with `openssl x509 -ext subjectAltName` on `/etc/kubernetes/pki/apiserver.crt` inside the node.
     Use an image with a shell: `registry.k8s.io/kubectl` has none.
2. **Deploy identity (ask the user; creating identities needs their OK).** Recommend a namespace-scoped
   ServiceAccount + Role + RoleBinding, plus a `kubernetes.io/service-account-token` Secret (`k8s/bootstrap.yaml`),
   applied once with the admin context. Verify with `kubectl auth can-i ... --as=system:serviceaccount:<ns>:<sa>`:
   yes in its namespace, no for other namespaces, nodes and clusterrolebindings. Store the token and the CA
   (`certificate-authority-data`) as user variables **without printing them** (PowerShell: read, decode, then
   `SetEnvironmentVariable`), then `setup --secret kube_token=KUBE_DEPLOY_TOKEN --secret kube_ca=KUBE_CA_DATA`.
   In the step, write the kubeconfig and the dockerconfigjson pull secret with `printf` from environment variables,
   never as command-line arguments.
3. **Image pull from an HTTP-only registry (JFrog JCR).** Kind nodes' containerd has
   `config_path = /etc/containerd/certs.d`. A `configure-nodes` step (`docker:cli` + socket) writes
   `/etc/containerd/certs.d/host.docker.internal:8082/hosts.toml` (`server = "http://..."`,
   `capabilities = ["pull","resolve"]`) into every node with `docker exec`. No restart is needed, and rerunning it
   each time survives cluster resets. Nodes reach JFrog at `host.docker.internal:8082`. Check with
   `curl http://host.docker.internal:8082/v2/` from a node, which should return 401.
4. **Pipeline shape:**
   - resolve the tag to a digest (crane), and deploy `image@sha256:...`
   - `sed` the image and `kubernetes.io/change-cause` into the manifest
   - `kubectl rollout status`
   - smoke-test through the NodePort on the `kind` network
   - tag the deployed digest in the registry (for example `k8s-local`)
   - a `when: failure()` step that runs `kubectl rollout undo` when there's a previous revision
5. **Manifests for a single-writer app (SQLite):** `replicas: 1`, `strategy: Recreate`, an RWO PVC (the default
   storage class is `standard`, local-path). Set `runAsUser`/`fsGroup` to the image's user, a read-only root
   filesystem with an `emptyDir` at `/tmp`, `drop: [ALL]`, startup, readiness and liveness probes, and
   `imagePullSecrets`. Validate with `kubectl apply --dry-run=server` before the first run. Users open the app with
   `kubectl port-forward svc/<name> <port>:80`.

### Optional: monitor the deployed app with Prometheus + Grafana

Reference: `infra/monitoring/` (`docker-compose.yml`, `prometheus.yml`, `grafana/dashboards/*.json`), README "Monitoring".
1. **Make the app expose metrics** (Spring Boot): add `spring-boot-starter-actuator` and
   `io.micrometer:micrometer-registry-prometheus` (versions are managed by Boot). In `application.properties`, set
   `management.endpoints.web.exposure.include=health,info,prometheus`. Never expose `*`: `env`, `heapdump` and `beans` leak secrets.
   Also set `management.endpoint.health.probes.enabled=true`, `management.metrics.tags.application=${spring.application.name}`,
   and `management.metrics.distribution.percentiles-histogram.http.server.requests=true` (for p95 latency).
   Add a MockMvc test for `/actuator/prometheus`, plus 404s for the sensitive endpoints. Spring Boot disables metric
   exporters in tests, so set `management.prometheus.metrics.export.enabled=true` in the shared `@SpringBootTest`
   properties.
2. **Stack:** run `prom/prometheus` and `grafana/grafana` in one Compose project. Check free ports first (Harness
   uses 3000, so Grafana goes on 3001). Provision the Grafana data source (with a fixed `uid`) and a dashboard provider
   with inline Compose `configs:` blocks, and mount the dashboard JSON folder read-only. Validate with
   `docker compose config -q` and `promtool check config` (`--entrypoint promtool` on the Prometheus image).
3. **Targets:** scrape the dev server at `host.docker.internal:<port>`. For a Docker Desktop **kind** cluster,
   attach Prometheus to the external `kind` network and scrape the Service's NodePort on
   `desktop-control-plane:<nodePort>`, so no port-forward is needed. Tell the instances apart with an `env` label
   per target. If Kubernetes is off, the `kind` network is missing and `compose up` fails, so document that.
   After editing, reload with `POST /-/reload` (needs `--web.enable-lifecycle`).
4. **Check like a user would:** send traffic, wait for every target in `/api/v1/targets` to be `up`, then run **every
   dashboard panel query** through `/api/v1/query`, replacing `$env` with `.*` and `$__rate_interval` with `1m`.
   Each should return series. Watch for misleading queries: summing `jvm_memory_max_bytes` across heap pools
   over-counts, so use `jvm_memory_committed_bytes`. A series without the new labels after a config change is
   a stale leftover, gone within 5 minutes. Check `docker logs grafana` for
   "finished to provision dashboards". Grafana's API needs the user's login, so don't use the admin password yourself.
5. A rollout replaces the pod and breaks any running `kubectl port-forward`, so restart it after promotions.

## 4. Configure Harness and run

From the repo root (commit first: the pipeline runs what is **pushed to Harness**, not the working tree):

```bash
node <skill-dir>/scripts/harness.mjs setup --space <space> --repo <repo> --pipeline <id> \
  --config .harness/pipeline.yaml --secret sonar_token=SONAR_TOKEN --secret nvd_api_key=NVD_API_KEY
node <skill-dir>/scripts/harness.mjs run --space <space> --repo <repo> --pipeline <id>
```

- `setup` is idempotent. It creates what is missing, updates secrets, and pushes `HEAD`.
- After later commits, run `push` and then `run`. Harness keeps its own copy of the repo. Keep pushing to GitHub as usual;
  Harness is an extra remote.
- Run `run` in the background (the first run downloads images, dependencies and the NVD database).
- `run` prints a link to the execution and each step's status changes. For failed steps it prints the
  last 60 log lines. Diagnose from those logs; don't rerun blindly.

## 5. Report back

Report the result per step, the SonarQube quality gates (use the `sonarqube-scan` skill's summary script per
project), the NIST NVD findings (vulnerable dependencies and highest CVSS score from
`target/dependency-check-report.json`), and the image tag that was built. When the NVD scan fails on a CVE:
offer to upgrade the dependency first, and suppress the finding (with a reason and an expiry date) only if
the user confirms it doesn't apply.
