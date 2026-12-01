# Interaction 03 — Pipeline Backend & Orchestration Services

## Prompt Used
Implement the backend orchestration services for Git cloning/pulling, automated npm testing, Dockerfile detection/generation, port conflict resolution, old container replacement, and health probing.

## AI Response Summary
- Built `src/utils/execHelper.js` for safe parameterized child process execution without shell injection, handling `npm.cmd` on Windows.
- Implemented `src/services/gitService.js` with local bare repo seeding (`data/sample-repo.git`) and simulated developer commits (`createSimulatedCommit`).
- Implemented `src/services/portService.js` to stop/remove older container versions first, then probe TCP port availability and reassign free ports on external conflicts.
- Implemented `src/services/pipelineService.js` with `EventEmitter` stage/log streaming.

## Verification & Changes Applied
- Tested `npm.cmd` execution on Windows PowerShell where `npm.ps1` is blocked by execution policy.
- Updated `dockerService.js` to await child process exit and destroy stdio streams cleanly during container replacement and shutdown.
