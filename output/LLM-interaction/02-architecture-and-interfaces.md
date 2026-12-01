# Interaction 02 — Architecture & Component Interfaces

## Prompt Used
Design the Assessment-2 architecture separating UI, Persistence, and Business Logic, including REST API endpoints, SSE event contracts, and Docker/Git component interfaces.

## AI Response Summary
- Defined the layered architecture in `output/Assessemnt-2.md`:
  - **UI:** `index.html` consuming REST endpoints and `/api/events` SSE stream.
  - **Logic:** Modular services (`gitService`, `buildService`, `dockerService`, `portService`, `monitorService`, `pipelineService`).
  - **Persistence:** File-based JSON store (`src/services/store.js` -> `data/state.json`) and local bare Git repo (`data/sample-repo.git`).
- Specified API endpoints (`/api/deploy`, `/api/git/simulate-push`, `/api/webhook/github`, `/api/containers`, `/api/events`).

## Verification & Changes Applied
- Confirmed exact Assessment-2 artifact naming (`output/Assessemnt-2.md`) and added Mermaid architecture diagram.
