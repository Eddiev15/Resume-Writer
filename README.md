# Resume Tailor

Next.js app that fetches a job posting URL, selects modular resume/cover-letter assets with fit rationales, and exports PDFs (Playwright).

## Open the app

**Daily use (intended):** open your Render URL in any browser.

```text
https://<your-service>.onrender.com
```

Sign in with the `APP_USER` / `APP_PASSWORD` you set on Render. First open after idle may take 30–60 seconds on Free (cold start). That is normal.

Do **not** use Cloudflare, localtunnel, cloud-agent `localhost`, or Cursor port-forwarding for normal use — those are session-tied and break.

**After deploy:** bookmark the Render URL. Before Render sleeps or you redeploy, use **Library → Download backup**. After wake, **Restore** if the library looks empty (Free disk is ephemeral).

### One-time Render setup

1. Push this repo to GitHub (see [DEPLOY.md](DEPLOY.md)).
2. [Render](https://render.com) → **New → Blueprint** → connect the repo (`render.yaml` + `Dockerfile`).
3. Set secrets: `APP_USER`, `APP_PASSWORD`, `ANTHROPIC_API_KEY` (required for resume import / agent).
4. Deploy → copy the `*.onrender.com` URL → bookmark it.

### Local machine (optional)

```bash
cp .env.example .env.local   # set keys
npm run start:app            # builds if needed, then http://localhost:3000
```

Or for development: `npm install && npx playwright install chromium && npm run dev`.

## Durable memory

Locally, progress is saved on disk under `data/` and `applications/` (survives restarts).

In **Library → Durable memory**:
- **Download backup** — zip of profile, guidelines, assets, corpus, layout, uploads, and application drafts
- **Restore from backup** — reload that zip after a wipe, new machine, or Render restart

**Render Free** disk is ephemeral. Download a backup before sleep/redeploy; restore after wake if needed. A paid Render disk is optional later if you want zero-manual cloud persistence.

## Workflow

1. **Library** — upload **many** resume PDFs (and writing-guidelines markdown). Claude turns each PDF into **recyclable components**, appends an **experience corpus**, and captures **visual format** from the latest PDF.
2. **Compose** — fetch/paste a job posting, then **Run agent**. The agent builds a job profile, scours the library (≥80% fit), authors grounded gap-fillers into the library when needed, drafts with your format guide, QA-judges, and presents.
3. **Review** — inspect rationales and fit%; approve / unapprove, swap (≥80% alts), or rewrite (optional hint). Live layout preview matches your uploaded format guide.
4. **Export** — download resume + cover letter PDFs. After **Approve**, optionally **Fill application** for public Greenhouse / Lever / Ashby URLs (local desktop only; not on Render).

Resume PDF upload requires `ANTHROPIC_API_KEY`. Originals: `data/uploads/`; corpus: `data/context/`; format: `data/layout/`.

Fetch works best on **public** Greenhouse, Lever, Ashby, and company career pages. Login-walled LinkedIn links usually need a paste.

## Deploy on Render (Free)

See [DEPLOY.md](DEPLOY.md) for the full checklist.

Sleeps after ~15 minutes idle; first open after sleep can take **30–60 seconds** to wake.

### If fetch/PDF crashes on Free

Free instances have **512 MB RAM**. Chromium can OOM. Upgrade the same service to **Starter (~$7/mo)** — same Dockerfile, more memory.

### Notes

- Disk is ephemeral on Free: drafts/PDFs under `/tmp` and in-container `data/` can be lost on restart/deploy. Use **Library → Download backup** / **Restore**.
- `/api/health` is unauthenticated for Render health checks.
- Set both `APP_USER` and `APP_PASSWORD` on Render so the app stays private.

## Env vars

| Variable | Where | Purpose |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | Render + local | Claude import / agent |
| `ANTHROPIC_MODEL` | optional | default `claude-sonnet-4-5` |
| `APP_USER` / `APP_PASSWORD` | Render (required) | basic auth |
| `PUBLIC_APP_URL` | optional on Render | URL shown in Library (else `RENDER_EXTERNAL_URL`) |
| `DATA_DIR` | Render default `/app/data` | library root |
| `APPLICATIONS_DIR` | Render default `/app/applications` | drafts/PDFs + generate-run progress |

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

- `npm run start:app` — **easy local start** (install/build if needed → http://localhost:3000)
- `npm run dev` — development
- `npm run build` / `npm start` — production locally
- `npm run lint` — ESLint
