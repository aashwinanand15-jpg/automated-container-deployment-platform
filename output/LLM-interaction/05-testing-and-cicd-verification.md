# Interaction 05 — GitHub Actions CI/CD & Automated Testing

## Prompt Used
Create `.github/workflows/deploy.yml` for automated CI/CD and write unit and end-to-end integration tests verifying Git integration, build/test gates, port resolution, and container replacement.

## AI Response Summary
- Authored `.github/workflows/deploy.yml` with `build-and-test` and `containerize-and-deploy` jobs (checkout, Node 20 setup, `npm run test:all`, Docker image builds for `sample-app` and control plane, and container `/health` smoke test).
- Added unit tests (`tests/store.test.js`, `tests/portService.test.js`, `tests/dockerService.test.js`) and full integration test (`tests/pipeline.integration.test.js`).

## Verification & Changes Applied
- Fixed keep-alive socket and child process teardown in `tests/pipeline.integration.test.js` and `src/services/dockerService.js`.
- Verified `npm.cmd run test:all` passes all 10 tests cleanly.
