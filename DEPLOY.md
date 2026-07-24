# Deploy Resume Tailor to Render (permanent URL)

Goal: open **one bookmark** whenever you need the app — no tunnels, no Cursor ports.

## Prerequisites

- GitHub account + empty repository (public or private)
- [Render](https://render.com) account (Free is fine)

## A. Put the code on GitHub

From a machine with this project and git remotes configured:

```bash
git remote add origin https://github.com/<you>/<repo>.git   # once
git push -u origin HEAD
```

Or create the repo in GitHub’s UI, then push.

If you give the cloud agent a **GitHub repo URL** or **`GH_TOKEN`**, it can push from the agent environment.

## B. Create the Render service

1. Open [Render Dashboard](https://dashboard.render.com) → **New** → **Blueprint**.
2. Connect the GitHub repo that contains this project.
3. Confirm it detects [`render.yaml`](render.yaml) (Docker web service `resume-tailor`).
4. Apply the blueprint.

## C. Set secrets (required)

In the service → **Environment**:

| Key | Value |
| --- | --- |
| `APP_USER` | your login username |
| `APP_PASSWORD` | a strong password |
| `ANTHROPIC_API_KEY` | your Anthropic key |

Already set by blueprint (leave as-is unless you know you need to change them):

- `NODE_ENV=production`
- `DATA_DIR=/app/data`
- `APPLICATIONS_DIR=/app/applications`
- `ANTHROPIC_MODEL=claude-sonnet-4-5`

Notes on Free tier:

- Cold starts / sleep can interrupt a generate that is still running. Generate progress is persisted to disk so a **finished** draft can still be recovered after a process bounce; an interrupted mid-flight run cannot resume and will ask you to generate again.
- Prefer keeping the tab open while Compose runs so polling keeps the service awake.

Optional:

- `PUBLIC_APP_URL=https://<your-service>.onrender.com` — forces Library to show this link

## D. Deploy and bookmark

1. Wait for the first deploy to go **Live**.
2. Open `https://<service-name>.onrender.com`.
3. Enter basic-auth credentials (`APP_USER` / `APP_PASSWORD`).
4. **Bookmark that URL** — that is how you start the app forever.
5. In the app: **Library → Download backup** and keep the zip somewhere safe.

## E. After Free-tier sleep / redeploy

1. Open the same bookmark (cold start 30–60s).
2. If roles/bullets look empty or wrong: **Library → Restore from backup**.

## Local fallback (your laptop)

```bash
cp .env.example .env.local   # fill keys
npm run start:app            # http://localhost:3000
```

## Verify

- `GET /api/health` returns `{ "ok": true }` (no auth).
- Home page prompts for basic auth when `APP_USER` + `APP_PASSWORD` are set.
- Library shows your permanent URL when `PUBLIC_APP_URL` or `RENDER_EXTERNAL_URL` is present.
