# Automated Container Deployment Platform (ACDP)

**CBCA321 — Topic #25**

ACDP is an end-to-end DevOps orchestration platform that automates pulling source code from Git, installing dependencies, executing automated tests, building versioned Docker images, resolving port conflicts, replacing older container versions, deploying live services, and streaming real-time pipeline & container health telemetry to a web dashboard.

---

## Architecture & Workflow

```text
Git Push / Webhook / Dashboard Trigger
   │
   ▼
[1. Git Pull]        ──► git clone / fetch / reset + commit SHA extraction
   │
   ▼
[2. Build & Test]    ──► npm install + npm test (aborts pipeline on test failure)
   │
   ▼
[3. Docker Build]    ──► detect/generate Dockerfile + docker build -t <app>:v<ver>-<sha>
   │
   ▼
[4. Container Deploy]──► stop old container, resolve port conflicts, docker run, probe /health
```

- **Docker Engine Mode:** When Docker Desktop / Docker CLI is running, ACDP executes real `docker build`, `docker run`, `docker rm -f`, and `docker logs` commands.
- **Automatic Simulation Fallback Mode:** If Docker Desktop is stopped or not installed on the demo machine, ACDP automatically switches to Simulation Mode—still executing genuine `git clone/pull`, `npm test`, `Dockerfile` parsing, and launching the built service on the mapped local port (`http://localhost:4000`) so `/health` and the live app remain fully testable.

---

## Folder Structure

```text
automated-container-deployment-platform/
├── .github/workflows/deploy.yml   # GitHub Actions CI/CD workflow
├── Dockerfile                     # Container image for ACDP Control Plane
├── docker-compose.yml             # Docker Compose setup (mounts Docker socket)
├── index.html                     # Real-time Web Dashboard (SSE + REST)
├── package.json                   # Control plane dependencies & test scripts
├── sample-app/                    # Sample containerized Node.js web app + tests
│   ├── Dockerfile
│   ├── package.json
│   ├── server.js
│   └── test/app.test.js
├── scripts/
│   ├── deploy.ps1                 # Windows PowerShell deploy helper
│   └── deploy.sh                  # WSL Ubuntu / Bash deploy helper
├── src/
│   ├── config.js
│   ├── server.js                  # Express API + SSE server
│   ├── services/
│   │   ├── buildService.js
│   │   ├── dockerService.js
│   │   ├── gitService.js
│   │   ├── monitorService.js
│   │   ├── pipelineService.js
│   │   ├── portService.js
│   │   └── store.js
│   └── utils/execHelper.js
├── tests/                         # Unit & end-to-end integration tests
└── output/                        # CBCA321 assessment artifacts
    ├── Requirements-Analysis.md
    ├── Assessemnt-2.md
    └── LLM-interaction/README.md
```

---

## Quickstart on Windows (PowerShell / WSL Ubuntu)

### Prerequisites
- **Node.js 20+** (`node --version`)
- **Git** (`git --version`)
- **Docker Desktop** (optional for Simulation Mode; required for real Docker containers)

> **Windows PowerShell Note:** If `npm` fails with `running scripts is disabled on this system`, use `npm.cmd` (or run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once).

### 1. Install Dependencies & Run Tests
```powershell
cd automated-container-deployment-platform
npm.cmd install
npm.cmd run test:all
```

### 2. Start the ACDP Control Plane & Web Dashboard
```powershell
npm.cmd start
```
Open **http://localhost:3000** in your browser.

### 3. CLI Helpers (PowerShell / WSL Ubuntu)
- **PowerShell:**
  ```powershell
  .\scripts\deploy.ps1
  .\scripts\deploy.ps1 -SimulatePush   # Bumps version, commits to Git, triggers deploy
  ```
- **WSL Ubuntu / Bash:**
  ```bash
  chmod +x scripts/deploy.sh
  ./scripts/deploy.sh
  ```

---

## Live Evaluation Walkthrough (Professor Demo Script)
1. **Show Project & CI/CD Setup:** Walk through `.github/workflows/deploy.yml`, `sample-app/Dockerfile`, and `src/services/`.
2. **Open Dashboard (`http://localhost:3000`):** Point out the runtime badge (`Docker Engine` or `Simulation Mode`) and `Live Stream Connected` indicator.
3. **Trigger Initial Deployment:** Click **Deploy Now** (`local-sample` on port `4000`). Watch the 4 stages (`Git Pull` → `Build & Test` → `Docker Build` → `Container Deploy`) turn green in real time with streaming logs.
4. **Verify Live Container:** Click the `http://localhost:4000` link in **Managed Containers & Live Health** to open the deployed sample app and its `/health` endpoint.
5. **Demonstrate Automated Redeployment on Commit:** Click **Simulate Git Push & Deploy** (or **Trigger GitHub Webhook**). ACDP creates a new Git commit (`v1.0.x`), pulls the update, runs tests, builds a new tagged image, automatically stops/replaces the previous container, and brings up the new version on port `4000`.
6. **Inspect Runtime Logs & History:** Switch to the **Container Runtime Logs** tab and click rows in **Deployment History** to show persisted stage logs.

---

## REST API & SSE Endpoints
- `GET /api/health` — Platform & Docker runtime status
- `GET /api/events` — Server-Sent Events stream (`deployment:started`, `stage:updated`, `log`, `deployment:finished`, `container:updated`)
- `POST /api/deploy` — Trigger a deployment pipeline
- `POST /api/git/simulate-push` — Create a new commit in the sample Git repo and trigger deployment
- `POST /api/webhook/github` — GitHub `push` webhook receiver
- `GET /api/deployments` / `GET /api/deployments/:id` — Deployment history and logs
- `GET /api/containers` — List containers with live `/health` probe results
- `GET /api/containers/:name/logs` — Fetch container stdout/stderr logs
- `POST /api/containers/:name/stop` / `DELETE /api/containers/:name` — Stop or remove a container

---

## Key Learnings
- **Process Safety & Cross-Platform Tooling:** Using `spawn` with argument arrays instead of shell string concatenation prevents command injection on repository URLs, while explicitly handling `npm.cmd` avoids Windows PowerShell execution policy failures.
- **Idempotent Deployments & Port Management:** Replacing an older container requires stopping/removing any container bound to the target port *before* probing port availability; probing afterward cleanly catches external port collisions and reassigns a free port.
- **Event-Driven Observability:** Combining `EventEmitter` with Server-Sent Events (SSE) provides lightweight, zero-dependency real-time log and stage streaming to `index.html`.
- **Fail-Fast Quality Gates:** Running automated unit tests (`npm test`) prior to `docker build` guarantees broken builds never produce container images or replace healthy running services.
