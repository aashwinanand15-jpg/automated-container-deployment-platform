# Project Requirements and Problem Analysis
**Course:** CBCA321  
**Topic #25:** Automated Container Deployment Platform (ACDP)

---

## 1. Problem Understanding (Input, Processing, Output)
Manual software deployment requires developers to pull code, install dependencies, execute tests, write Dockerfiles, tag images, stop conflicting containers, and verify runtime health manually. This is error-prone and slow.

- **Inputs:**
  - Git repository URL (or local Git repository) and target branch
  - Deployment trigger (Dashboard button, simulated `git push`, or GitHub webhook payload)
  - Target host port and container port mapping
- **Processing Components:**
  1. **Git Integration Service:** Clones or pulls the latest commit and extracts commit metadata (SHA, author, message).
  2. **Build & Test Service:** Detects project runtime, installs dependencies, and executes automated tests before packaging.
  3. **Containerization Service:** Validates or auto-generates a `Dockerfile` and builds a version-tagged container image.
  4. **Port & Deployment Orchestrator:** Stops/replaces prior container versions, resolves host port conflicts, starts the new service, and verifies `/health`.
- **Outputs:**
  - Running containerized web application accessible on the mapped localhost port
  - Real-time Server-Sent Events (SSE) stage progress and streaming logs on the web dashboard
  - Persistent deployment history and container health telemetry

---

## 2. Actors / Stakeholders
| Stakeholder | Contribution | Expectations |
| :--- | :--- | :--- |
| **Application Developer** | Pushes code commits to Git repository | Fast, automated build, test, and zero-effort container redeployment |
| **DevOps / Platform Operator** | Configures ports, triggers deployments, inspects logs | Clear visibility into stage failures, port conflict resolution, and container health |
| **End User / Evaluator** | Accesses the deployed web application & dashboard | High availability, clean UI, accurate health status, and live logs |
| **CI/CD Runner (GitHub Actions)** | Runs automated tests and builds images on `push` | Reproducible builds and deterministic exit codes |

---

## 3. Applications Used & Associations
- **Git CLI:** Fetches source code and commit metadata from remote or local bare repositories.
- **Node.js & npm:** Executes the ACDP control plane, runs automated unit/integration tests, and serves the sample application.
- **Docker Engine / Docker CLI:** Builds container images from `Dockerfile` and runs isolated containers with port mapping.
- **GitHub Actions:** Executes cloud CI/CD pipeline (`.github/workflows/deploy.yml`) on every repository push or pull request.
- **Web Browser:** Renders `index.html` dashboard and streams live pipeline events over SSE.

---

## 4. Functional and Non-Functional Properties
### Functional Properties
- Clone/pull Git repositories and extract commit metadata.
- Trigger deployments manually, via simulated `git push`, or via GitHub `push` webhook (`POST /api/webhook/github`).
- Run automated tests (`npm test`) and abort deployment if tests fail.
- Auto-generate a `Dockerfile` if missing, and tag images using app version + commit short SHA.
- Replace older containers cleanly, resolve port conflicts, and run live `/health` probes.
- Stream pipeline stage updates and build/runtime logs to `index.html`.

### Non-Functional Properties
- **Reliability:** Graceful simulation fallback mode when Docker Desktop is unavailable so demos remain functional.
- **Security:** Parameterized child process invocations (`spawn`) without unsanitized shell interpolation; repository URL validation.
- **Observability:** Timestamped stage logs, container runtime logs, and health latency monitoring.
- **Cross-Platform Portability:** Works smoothly on Windows (PowerShell / `npm.cmd`), WSL Ubuntu, and Linux CI runners.

---

## 5. System Components & Interactions
1. **Web Dashboard (`index.html`)** communicates via HTTP REST + SSE (`/api/events`) with the **Express Control Plane (`src/server.js`)**.
2. **Pipeline Service (`src/services/pipelineService.js`)** orchestrates `gitService`, `buildService`, `dockerService`, `portService`, and `monitorService` sequentially.
3. **Store (`src/services/store.js`)** persists deployment records and container metadata to `data/state.json`.

---

## 6. Technology Stack
- **Backend & Orchestrator:** Node.js 20+, Express 4
- **Frontend:** Vanilla HTML5, CSS3, ES6 JavaScript, Server-Sent Events (SSE)
- **Containerization:** Docker Engine, Dockerfile (`node:20-alpine`)
- **Version Control & CI/CD:** Git, GitHub Actions (`.github/workflows/deploy.yml`)
- **Testing:** Node.js built-in test runner (`node --test`)
- **Persistence:** Local JSON state store (`data/state.json`)

---

## 7. Assumptions & Proposed Modifications
- **Simulation Fallback Mode:** Because some lab/evaluation environments may not have Docker Desktop running continuously, ACDP automatically detects Docker daemon availability and falls back to a tracked Simulation Mode that still executes real Git pulls, real tests, Dockerfile parsing, and live local HTTP deployment on the mapped port while clearly labeling the runtime mode.
- **Local Bare Git Repository Seeding:** To allow live demos even without internet access, ACDP seeds `data/sample-repo.git` from `sample-app/` so genuine `git clone`, `git commit`, and `git push` workflows execute locally.
