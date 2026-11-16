# SKYNET–NEXUS 0.5.2 — GitHub/Amvera staging

This is a **standalone deploy branch**. It contains the original verified source archive and a Dockerfile wrapper that extracts it during an Amvera Docker build. No secrets are stored here.

**Do not connect this branch to the existing production app without a backup of `/data/nexus` and separate authorization.** Select a dedicated staging app first; its GitHub source should be set to this branch, not `main`. Do not point an existing application at this branch before its data compatibility is checked.

## Contents
- `nexus-source.tar.gz` — complete SKYNET–NEXUS 0.5.2 project source, not an image or prebuilt release.
- `Dockerfile` — checks the source SHA-256, extracts the archive and uses the original multi-stage Docker build logic. Defaults to `/data/nexus` for persistent SQLite, fails closed on unwritable mounts, and disables Telegram and paid APIs initially.
- `amvera.yml` — Docker runtime definition: single replica, port 3000, persistent `/data`.
- `SHA256SUMS.txt` — hash for tar archive.

## Before staging deployment
1. Create **a separate test application** on Amvera. The provider might charge for its runtime; check tariff before launching.
2. Connect the private GitHub repository to that staging app. Choose the exact branch shown in the final report.
3. Configure secure environment variables using `docs/AMVERA-LAUNCH.md` **inside `nexus-source.tar.gz`**; keep credentials out of git. Required: `NEXUS_ADMIN_USER`, strong `NEXUS_ADMIN_PASSWORD`, 64-hex `NEXUS_ENCRYPTION_KEY`, and `NEXUS_PUBLIC_URL` (your new staging HTTPS origin). `DATABASE_URL=file:/data/nexus/custom.db`, `NEXUS_DATA_DIR=/data/nexus`, `NEXUS_SAFE_START=true` and `TELEGRAM_ENABLED=false` now have safe Docker defaults; set them explicitly if the hosting panel already overrides them.
4. Verify persistent directory `/data`, database, admin login and HTTPS origin; leave paid APIs disabled. Verify that Amvera mounted `/data` **with write access for UID 1000** before considering the deployment successful.
5. Run an Amvera build on the **new staging app only**. Check build/run logs, `/api/health`, auth, memory storage after restart, documents and local tools. Docker build integrity is enforced by `sha256sum -c` inside the image build.
6. Only after tests and a *separate* explicit approval plan production migration and backup.

Amvera GitHub integration: https://docs.amvera.ru/applications/git/webhooks.html
Amvera Docker: https://docs.amvera.ru/applications/configuration/docker.html

## CI and limits
There is no automated GitHub Actions workflow on this staging branch to avoid triggering unapproved hosted CI usage. The GitHub staging commit proves file transfer, **not** successful Amvera deployment, application startup, or live provider connectivity. Secrets must be inserted only in the Amvera settings, never in the repository.

## Prepared CI recipe (not enabled)
A `workflow_dispatch`-only GitHub Actions recipe is stored at `.github/workflows/validate-staging.yml`. It has **not been executed** and **does not run on push**. GitHub normally requires the workflow file on the default branch to show its manual **Run workflow** button; this staging-only file is therefore **not yet runnable from the iPhone GitHub UI**. The `main` branch was deliberately left unchanged. Enabling and running CI would require separate approval, may consume GitHub Actions minutes, and still does not replace an Amvera staging test.
