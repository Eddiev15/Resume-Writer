# Resume Tailor

Local Next.js app that selects modular resume/cover-letter assets against a job posting, shows fit rationales, and exports PDFs with Playwright.

## Setup

```bash
npm install
npx playwright install chromium
cp .env.example .env.local
```

Optional: set `OPENAI_API_KEY` (and optionally `OPENAI_MODEL=gpt-4o`) in `.env.local` for LLM-assisted selection. Without a key, the app uses heuristic scoring.

## Run

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Workflow

1. **Compose** — paste a job posting or fetch from a URL, then generate a draft.
2. **Review** — inspect selected bullets/blocks and rationales; swap alternates or edit text.
3. **Export** — write HTML + PDF files under `applications/<draft-id>/`.

## Data you edit

- `data/profile.json` — contact, education, certifications
- `data/writing-spec.md` — voice and honesty rules
- `data/assets/*.json` — experience roles, bullets, summaries, skills, cover-letter blocks

## Scripts

- `npm run dev` — development server
- `npm run build` — production build
- `npm start` — run production server
