# Project Assessment-2 Deliverable

## 1. Finalized Project Title & Brief Description
**Title:** Automated Container Deployment Platform (ACDP)  
**Brief Description:** ACDP is an end-to-end DevOps orchestration platform that pulls application source code from a Git repository, installs dependencies, runs automated tests, builds a version-tagged Docker image (auto-generating a `Dockerfile` if absent), resolves port conflicts while replacing older container versions, deploys the containerized service on a mapped host port, and monitors live container health and logs through an interactive web dashboard and GitHub Actions CI/CD workflow.

---

## 2. Major Components (UI, Persistence, Logic)
- **UI (Presentation Layer):**
  - `index.html`: Single-page DevOps dashboard with deployment trigger form, simulated Git push/webhook triggers, real-time 4-stage pipeline tracker (`Git Pull → Build & Test → Docker Build → Container Deploy`), live container health cards, tabbed pipeline/runtime log terminal, and deployment history table.
- **Persistence (Data Layer):**
  - `src/services/store.js` & `data/state.json`: Persists deployment history, stage timestamps, structured stage logs, and managed container metadata (IDs, ports, image tags, health status).
  - `data/sample-repo.git`: Local bare Git repository seeded from `sample-app/` for reproducible offline/online Git operations.
- **Logic (Business & Orchestration Layer):**
  - `src/services/gitService.js`: Git clone/pull, commit metadata extraction, and simulated developer push.
  - `src/services/buildService.js`: Runtime detection, dependency install, and automated test execution.
  - `src/services/dockerService.js`: Docker runtime detection, `Dockerfile` auto-generation, image building, container execution, and Simulation Fallback Engine.
  - `src/services/portService.js`: TCP port availability probing, automatic old-container replacement, and port conflict reassignment.
  - `src/services/monitorService.js`: Live HTTP `/health` probing and container status synchronization.
  - `src/services/pipelineService.js`: Event-driven 4-stage pipeline state machine broadcasting SSE updates.

---

## 3. System Architecture
```mermaid
flowchart LR
    User["Developer / Evaluator"] -->|"Web UI / Webhook"| UI["Web Dashboard (index.html)"]
    GH["GitHub Push / CI"] -->|".github/workflows/deploy.yml"| CI["GitHub Actions Runner"]
    UI -->|"REST + SSE (/api/events)"| API["Express Control Plane (src/server.js)"]
    API --> Pipe["Pipeline Orchestrator"]
    Pipe -->|"Stage 1"| Git["Git Service (git clone/pull)"]
    Pipe -->|"Stage 2"| Build["Build & Test Service (npm test)"]
    Pipe -->|"Stage 3"| Docker["Docker Service (Dockerfile + docker build)"]
    Pipe -->|"Stage 4"| Port["Port Conflict & Container Replace"]
    Port --> Runtime["Docker Container / Sim Process (:4000)"]
    Pipe --> Store["JSON Persistence (data/state.json)"]
    Monitor["Health Monitor (/health)"] -->|"HTTP Probe"| Runtime
```

---

## 4. Minimal Set of Core Features (Deliverable Scope)
1. **Git Integration:** Clone/pull from local or remote Git repositories and support simulated commit/push + GitHub webhook triggers.
2. **Automated Build & Test Gate:** Run `npm install` and `npm test`; block containerization if tests fail.
3. **Docker Packaging:** Detect or generate `Dockerfile` and build version-tagged images (`<app>:v<ver>-<sha>`).
4. **Automated Deployment & Conflict Handling:** Stop/remove old container versions, resolve occupied host ports, and deploy on mapped port.
5. **Real-Time Monitoring & Logging:** Stream live pipeline stage updates and logs via SSE and inspect container `/health`.

---

## 5. Benefiting Users
- **Students & Course Evaluators:** Can visually trace every DevOps lifecycle stage from commit to running container in one interface.
- **Developers:** Eliminates repetitive manual `git pull`, `docker build`, `docker rm`, and `docker run` commands.
- **Small DevOps Teams:** Provides lightweight self-hosted deployment automation with built-in health verification.

---

## 6. Components of the First Deliverable
- `src/server.js` (Express API + SSE Server)
- `src/services/*` (`gitService`, `buildService`, `dockerService`, `portService`, `monitorService`, `pipelineService`, `store`)
- `index.html` (Interactive Dashboard)
- `sample-app/` (Containerized Node.js Web Service + Tests + `Dockerfile`)
- `.github/workflows/deploy.yml` (GitHub Actions CI/CD Workflow)
- `tests/*.test.js` (Automated Unit & Integration Tests)

---

## 7. Component Interfaces
| Component | Interface / Endpoints | Input | Output |
| :--- | :--- | :--- | :--- |
| **Control Plane API** | `POST /api/deploy` | `{ appName, repoUrl, branch, hostPort }` | `202 Accepted` + Deployment JSON |
| **Git Webhook** | `POST /api/webhook/github` | GitHub `push` payload + `X-GitHub-Event` | Triggers pipeline, returns `202` |
| **Git Push Simulator** | `POST /api/git/simulate-push` | `{ appName, message, autoDeploy }` | Bumps version, commits, triggers deploy |
| **Live Event Stream** | `GET /api/events` | SSE subscription | Events: `deployment:started`, `stage:updated`, `log`, `deployment:finished` |
| **Container Monitor** | `GET /api/containers`, `GET /api/containers/:name/logs`, `POST /api/containers/:name/stop` | Container name | Health status, latency, runtime logs |
| **Sample App** | `GET /`, `GET /health`, `GET /api/info` | HTTP GET | HTML UI & JSON health check (`200 OK`) |

---

## 8. Technology Stack
- **Programming Language:** JavaScript (Node.js v20+ / v24)
- **Web Framework:** Express.js (`^4.21.2`)
- **Database / Persistence:** File-based JSON State Store (`data/state.json`)
- **Container Runtime:** Docker Desktop / Docker CLI (with automatic Simulation Mode fallback)
- **CI/CD & VCS:** Git CLI & GitHub Actions
- **Testing Framework:** Node.js built-in Test Runner (`node:test`) & `node:assert/strict`
