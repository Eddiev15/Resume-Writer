# Resume Tailor

Next.js app that fetches a job posting URL, selects modular resume/cover-letter assets with fit rationales, and exports PDFs (Playwright).

## Access the app whenever you need it

**Do not rely on Cloudflare/localtunnel from a cloud agent.** Those URLs change and break.

**Permanent setup (recommended): Render Free**

1. Put this project on GitHub (new repo, push the code).
2. [Render](https://render.com) → **New → Blueprint** → connect the repo (`render.yaml` + `Dockerfile` are already here).
3. Set secrets: `APP_USER`, `APP_PASSWORD`, `ANTHROPIC_API_KEY`.
4. Deploy. Bookmark `https://<service>.onrender.com`.
5. After each session (or before sleep), **Library → Download backup**. After a cold wake/redeploy, **Restore** if data looks empty.

Thereafter: open the Render URL in any browser — no tunnels, no `localhost`, no agent VM.

Optional later: paid Render disk if you want cloud persistence without backups.

## Local setup

```bash
npm install
npx playwright install chromium
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Optional in `.env.local`:

- `ANTHROPIC_API_KEY` / `ANTHROPIC_MODEL` — Claude selection (heuristic works without a key; default model `claude-sonnet-4-5`)
- `APP_USER` / `APP_PASSWORD` — enable basic auth locally if desired
- `DATA_DIR` — durable library root (default `./data`)
- `APPLICATIONS_DIR` — drafts/PDFs folder (default `./applications`)

## Durable memory

Locally, progress is saved on disk under `data/` and `applications/` (survives restarts).

In **Library → Durable memory**:
- **Download backup** — zip of profile, guidelines, assets, corpus, layout, uploads, and application drafts
- **Restore from backup** — reload that zip after a wipe, new machine, or Render restart

**Render Free** disk is ephemeral. Download a backup before sleep/redeploy; restore after wake if needed. A paid Render disk is optional later if you want zero-manual cloud persistence.

## Workflow

1. **Library** — upload **many** resume PDFs (and writing-guidelines markdown). Claude turns each PDF into **recyclable components**, appends an **experience corpus**, and captures **visual format** from the latest PDF.
2. **Compose** — fetch/paste a job posting, then **Run agent**. The agent builds a job profile, scours the library (≥80% fit), authors grounded gap-fillers into the library when needed, drafts with your format guide, and self-reviews.
3. **Review** — inspect rationales and fit%; approve, swap (≥80% alts), or rewrite (optional hint).
4. **Export** — download resume + cover letter PDFs (layout overrides applied). After **Approve**, optionally **Fill application** for public Greenhouse / Lever / Ashby URLs: a visible Chromium window opens, fills profile fields, uploads PDFs, and **never clicks Submit** so you can review first. Local desktop only (not on Render).

Resume PDF upload requires `ANTHROPIC_API_KEY`. Originals: `data/uploads/`; corpus: `data/context/`; format: `data/layout/`.

Fetch works best on **public** Greenhouse, Lever, Ashby, and company career pages. Login-walled LinkedIn links usually need a paste.

## Deploy on Render (Free)

Sleeps after ~15 minutes idle; first open after sleep can take **30–60 seconds** to wake. That is expected.

### One-time setup

1. Push this repo to GitHub.
2. In [Render](https://render.com): **New → Blueprint** (or Web Service) and connect the repo.
3. Use the included [`render.yaml`](render.yaml) / Docker runtime (`Dockerfile`).
4. Set env vars in the Render dashboard:
   - `APP_USER` — your login username
   - `APP_PASSWORD` — a strong password
   - `ANTHROPIC_API_KEY` — optional
   - `ANTHROPIC_MODEL=claude-sonnet-4-5` — optional
   - `APPLICATIONS_DIR=/tmp/applications` — already in `render.yaml`
5. Deploy. Open the Render URL, enter basic-auth credentials, wait through wake if cold.

Thereafter: open the URL whenever you need it — **no local terminals**.

### If fetch/PDF crashes on Free

Free instances have **512 MB RAM**. Chromium can OOM. Upgrade the same service to **Starter (~$7/mo)** — same Dockerfile, more memory.

### Notes

- Disk is ephemeral on Free: drafts/PDFs under `/tmp` and in-container `data/` can be lost on restart/deploy. Use **Library → Download backup** / **Restore**.
- `/api/health` is unauthenticated for Render health checks.
- Without `APP_USER` + `APP_PASSWORD`, the app is open (fine for local; set both on Render).

## Data you edit

- `data/profile.json` — contact, education, certifications
- `data/writing-spec.md` — resume + cover-letter voice and honesty rules
- `data/assets/*.json` — recyclable experience, bullets, summaries, skills, cover-letter blocks
- `data/context/experience-corpus.md` — accumulated resume text used as career context on generate
- `data/layout/` — active visual format guide captured from uploaded resumes
- `data/uploads/` — original uploaded PDFs / guideline copies
- `applications/` — per-draft JSON + exported PDFs (local durable default)
- `templates/` — PDF HTML/CSS layout (merged with layout overrides)

## Scripts

- `npm run dev` — development
- `npm run build` / `npm start` — production locally
- `npm run lint` — ESLint
