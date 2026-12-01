# Interaction 01 — Problem Analysis & Requirements

## Prompt Used
Analyze the CBCA321 Project Topic #25 (Automated Container Deployment Platform) and Project Requirements/Assessment guidelines to define problem boundaries, stakeholders, functional/non-functional properties, and technology stack.

## AI Response Summary
- Structured the 7-perspective requirements analysis in `output/Requirements-Analysis.md`.
- Identified inputs (Git repository URL, branch, webhook/manual triggers, port mappings), 4 processing stages (`Git Pull`, `Build & Test`, `Docker Build`, `Container Deploy`), and outputs (live service on localhost port, real-time SSE dashboard, persisted history).
- Selected a Node.js + Express backend with a lightweight Node.js `sample-app` and automatic Docker Simulation Fallback Mode.

## Verification & Changes Applied
- Reviewed against the CBCA321 Topic #25 brief and Assessment-2 rubric checklist.
- Committed `output/Requirements-Analysis.md`, `output/Assessemnt-2.md`, and `README.md` as the initial documentation baseline.
