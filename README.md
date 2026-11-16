# SKYNET–NEXUS 0.5.2 — GitHub/Amvera staging

This is a **standalone deploy branch**. It contains the original verified source archive and a Dockerfile wrapper that extracts it during an Amvera Docker build. No secrets are stored here.

**Do not connect this branch to the existing production app without a backup of `/data/nexus` and separate authorization.** Select a dedicated staging app first; its GitHub source should be set to this branch, not `main`. Do not point an existing application at this branch before its data compatibility is checked.

## Contents
- `nexus-source.tar.gz` — complete SKYNET–NEXUS 0.5.2 project source, not an image or prebuilt release.
- `Dockerfile` — extracts archive and uses the original multi-stage Docker build logic.
- `amvera.yml` — Docker runtime definition: single replica, port 3000, persistent `/data`.
- `SHA256SUMS.txt` — hash for tar archive.

## Before staging deployment
1. Create **a separate test application** on Amvera. The provider might charge for its runtime; check tariff before launching.
2. Connect the private GitHub repository to that staging app. Choose the exact branch shown in the final report.
3. Configure secure environment variables using the guidance in the NEXUS source `docs/AMVERA-LAUNCH.md`; keep credentials out of git.
4. Verify persistent directory `/data`, database, admin login and HTTPS origin; leave paid APIs disabled.
5. Only after tests and a *separate* explicit approval plan production migration and backup.

Amvera GitHub integration: https://docs.amvera.ru/applications/git/webhooks.html
Amvera Docker: https://docs.amvera.ru/applications/configuration/docker.html
