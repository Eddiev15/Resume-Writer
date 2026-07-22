"use client";

import { useMemo, useState } from "react";
import styles from "./page.module.css";
import type {
  ApplicationDraft,
  SelectedBlock,
  SelectedBullet,
} from "@/lib/types";

type Step = "compose" | "review" | "export";

type BlockPath =
  | { section: "summary" }
  | { section: "skills" }
  | { section: "cover"; part: "opener" | "closer" }
  | { section: "cover"; part: "proof"; index: number };

async function readJson<T>(res: Response): Promise<T> {
  const data = await res.json();
  if (!res.ok) {
    throw new Error(
      typeof data?.error === "string" ? data.error : "Request failed",
    );
  }
  return data as T;
}

function BlockCard({
  title,
  block,
  onSwap,
  onEdit,
}: {
  title: string;
  block: SelectedBlock;
  onSwap: (nextBlockId: string) => void;
  onEdit: (text: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(block.text);

  return (
    <article className={styles.card}>
      <div className={styles.cardHead}>
        <h3>{title}</h3>
        <span className={styles.score}>fit {block.fitScore}</span>
      </div>
      {editing ? (
        <textarea
          className={styles.textarea}
          value={text}
          rows={5}
          onChange={(e) => setText(e.target.value)}
        />
      ) : (
        <p className={styles.bodyText}>{block.text}</p>
      )}
      <p className={styles.rationale}>
        <strong>Why:</strong> {block.whyChosen}
      </p>
      {block.whyNotOthers ? (
        <p className={styles.rationaleMuted}>{block.whyNotOthers}</p>
      ) : null}
      <div className={styles.row}>
        {editing ? (
          <>
            <button
              type="button"
              className={styles.btn}
              onClick={() => {
                onEdit(text);
                setEditing(false);
              }}
            >
              Save text
            </button>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnGhost}`}
              onClick={() => {
                setText(block.text);
                setEditing(false);
              }}
            >
              Cancel
            </button>
          </>
        ) : (
          <button
            type="button"
            className={`${styles.btn} ${styles.btnGhost}`}
            onClick={() => setEditing(true)}
          >
            Edit text
          </button>
        )}
      </div>
      {block.alternates.length > 0 ? (
        <div className={styles.alts}>
          <p className={styles.altsLabel}>Alternates</p>
          {block.alternates.map((alt) => (
            <div key={alt.blockId} className={styles.altRow}>
              <p>{alt.text}</p>
              <button
                type="button"
                className={styles.btn}
                onClick={() => onSwap(alt.blockId)}
              >
                Use (fit {alt.fitScore})
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </article>
  );
}

function BulletCard({
  bullet,
  onSwap,
  onEdit,
}: {
  bullet: SelectedBullet;
  onSwap: (nextBulletId: string) => void;
  onEdit: (text: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(bullet.text);

  return (
    <article className={styles.card}>
      <div className={styles.cardHead}>
        <h4>Bullet</h4>
        <span className={styles.score}>fit {bullet.fitScore}</span>
      </div>
      {editing ? (
        <textarea
          className={styles.textarea}
          value={text}
          rows={4}
          onChange={(e) => setText(e.target.value)}
        />
      ) : (
        <p className={styles.bodyText}>{bullet.text}</p>
      )}
      <p className={styles.rationale}>
        <strong>Why:</strong> {bullet.whyChosen}
      </p>
      <div className={styles.row}>
        {editing ? (
          <>
            <button
              type="button"
              className={styles.btn}
              onClick={() => {
                onEdit(text);
                setEditing(false);
              }}
            >
              Save text
            </button>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnGhost}`}
              onClick={() => {
                setText(bullet.text);
                setEditing(false);
              }}
            >
              Cancel
            </button>
          </>
        ) : (
          <button
            type="button"
            className={`${styles.btn} ${styles.btnGhost}`}
            onClick={() => setEditing(true)}
          >
            Edit text
          </button>
        )}
      </div>
      {bullet.alternates.length > 0 ? (
        <div className={styles.alts}>
          <p className={styles.altsLabel}>Alternates</p>
          {bullet.alternates.map((alt) => (
            <div key={alt.bulletId} className={styles.altRow}>
              <p>{alt.text}</p>
              <button
                type="button"
                className={styles.btn}
                onClick={() => onSwap(alt.bulletId)}
              >
                Use (fit {alt.fitScore})
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </article>
  );
}

export default function HomePage() {
  const [step, setStep] = useState<Step>("compose");
  const [url, setUrl] = useState("");
  const [postingText, setPostingText] = useState("");
  const [company, setCompany] = useState("");
  const [roleTitle, setRoleTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [intakeMethod, setIntakeMethod] = useState<
    "paste" | "fetch" | "browser"
  >("paste");
  const [sourceUrl, setSourceUrl] = useState<string | undefined>();
  const [draft, setDraft] = useState<ApplicationDraft | null>(null);
  const [mode, setMode] = useState<"llm" | "heuristic" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exportLinks, setExportLinks] = useState<{
    resumePdf?: string;
    coverPdf?: string;
  } | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const steps = useMemo(
    () =>
      [
        { id: "compose" as const, label: "1. Compose" },
        { id: "review" as const, label: "2. Review" },
        { id: "export" as const, label: "3. Export" },
      ] as const,
    [],
  );

  async function fetchPosting() {
    setBusy(true);
    setError(null);
    setWarning(null);
    try {
      const data = await readJson<{
        text: string;
        title: string;
        company: string;
        method: "fetch" | "browser";
        sourceUrl: string;
        warning?: string;
      }>(
        await fetch("/api/fetch-posting", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url }),
        }),
      );
      setPostingText(data.text);
      setIntakeMethod(data.method);
      setSourceUrl(data.sourceUrl);
      if (data.title && !roleTitle) setRoleTitle(data.title);
      if (data.company && !company) setCompany(data.company);
      if (data.warning) setWarning(data.warning);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function generate() {
    setBusy(true);
    setError(null);
    setExportLinks(null);
    try {
      const data = await readJson<{
        draft: ApplicationDraft;
        mode: "llm" | "heuristic";
      }>(
        await fetch("/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            postingText,
            company,
            roleTitle,
            notes,
            sourceUrl,
            intakeMethod: sourceUrl ? intakeMethod : "paste",
          }),
        }),
      );
      setDraft(data.draft);
      setMode(data.mode);
      setStep("review");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function mutateDraft(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const data = await readJson<{ draft: ApplicationDraft }>(
        await fetch("/api/draft", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
      );
      setDraft(data.draft);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function runExport() {
    if (!draft) return;
    setBusy(true);
    setError(null);
    try {
      const data = await readJson<{
        resumePdf: string;
        coverPdf: string;
      }>(
        await fetch("/api/export", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: draft.id, file: "both" }),
        }),
      );
      setExportLinks(data);
      setStep("export");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.shell}>
      <header className={styles.hero}>
        <p className={styles.kicker}>Resume Tailor</p>
        <h1>Compose · Review · Export</h1>
        <p className={styles.lede}>
          Select modular resume and cover-letter assets against a job posting,
          with fit rationales and PDF export.
        </p>
      </header>

      <nav className={styles.steps} aria-label="Workflow">
        {steps.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`${styles.btn} ${styles.stepBtn} ${
              step === s.id ? styles.stepActive : ""
            }`}
            onClick={() => setStep(s.id)}
            disabled={s.id !== "compose" && !draft}
          >
            {s.label}
          </button>
        ))}
      </nav>

      {error ? <p className={styles.error}>{error}</p> : null}
      {warning ? <p className={styles.warning}>{warning}</p> : null}
      {busy ? <p className={styles.status}>Working…</p> : null}

      {step === "compose" ? (
        <section className={styles.panel}>
          <h2>Job intake</h2>
          <label className={styles.label}>
            Job URL (optional)
            <div className={styles.row}>
              <input
                className={styles.input}
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://…"
              />
              <button
                type="button"
                className={styles.btn}
                onClick={fetchPosting}
                disabled={busy || !url}
              >
                Fetch posting
              </button>
            </div>
          </label>

          <label className={styles.label}>
            Posting text
            <textarea
              className={styles.textarea}
              rows={12}
              value={postingText}
              onChange={(e) => {
                setPostingText(e.target.value);
                if (!sourceUrl) setIntakeMethod("paste");
              }}
              placeholder="Paste the job description here…"
            />
          </label>

          <div className={styles.grid2}>
            <label className={styles.label}>
              Company
              <input
                className={styles.input}
                value={company}
                onChange={(e) => setCompany(e.target.value)}
              />
            </label>
            <label className={styles.label}>
              Role title
              <input
                className={styles.input}
                value={roleTitle}
                onChange={(e) => setRoleTitle(e.target.value)}
              />
            </label>
          </div>

          <label className={styles.label}>
            Notes
            <textarea
              className={styles.textarea}
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Anything the tailor should prioritize…"
            />
          </label>

          <div className={styles.row}>
            <button
              type="button"
              className={styles.btn}
              onClick={generate}
              disabled={busy || postingText.trim().length < 40}
            >
              Generate draft
            </button>
          </div>
        </section>
      ) : null}

      {step === "review" && draft ? (
        <section className={styles.panel}>
          <div className={styles.reviewHead}>
            <div>
              <h2>
                {draft.roleTitle || "Role"} · {draft.company || "Company"}
              </h2>
              <p className={styles.meta}>
                Draft {draft.id} · mode {mode ?? "—"} · themes{" "}
                {draft.signals.themes.join(", ") || "none"}
              </p>
            </div>
            <button
              type="button"
              className={styles.btn}
              onClick={runExport}
              disabled={busy}
            >
              Export PDFs
            </button>
          </div>

          <h3 className={styles.sectionTitle}>Summary</h3>
          <BlockCard
            title="Professional summary"
            block={draft.summary}
            onSwap={(nextBlockId) =>
              mutateDraft({
                action: "swapBlock",
                id: draft.id,
                path: { section: "summary" } satisfies BlockPath,
                nextBlockId,
              })
            }
            onEdit={(text) =>
              mutateDraft({
                action: "editBlock",
                id: draft.id,
                path: { section: "summary" },
                text,
              })
            }
          />

          <h3 className={styles.sectionTitle}>Skills</h3>
          <BlockCard
            title="Skills"
            block={draft.skills}
            onSwap={(nextBlockId) =>
              mutateDraft({
                action: "swapBlock",
                id: draft.id,
                path: { section: "skills" },
                nextBlockId,
              })
            }
            onEdit={(text) =>
              mutateDraft({
                action: "editBlock",
                id: draft.id,
                path: { section: "skills" },
                text,
              })
            }
          />

          <h3 className={styles.sectionTitle}>Experience</h3>
          {draft.experience.map((role) => (
            <div key={role.roleId} className={styles.roleBlock}>
              <h4>
                {role.title} · {role.company}
              </h4>
              {role.bullets.map((bullet) => (
                <BulletCard
                  key={bullet.bulletId}
                  bullet={bullet}
                  onSwap={(nextBulletId) =>
                    mutateDraft({
                      action: "swapBullet",
                      id: draft.id,
                      roleId: role.roleId,
                      currentBulletId: bullet.bulletId,
                      nextBulletId,
                    })
                  }
                  onEdit={(text) =>
                    mutateDraft({
                      action: "editBullet",
                      id: draft.id,
                      roleId: role.roleId,
                      bulletId: bullet.bulletId,
                      text,
                    })
                  }
                />
              ))}
            </div>
          ))}

          <h3 className={styles.sectionTitle}>Cover letter</h3>
          <BlockCard
            title="Opener"
            block={draft.coverLetter.opener}
            onSwap={(nextBlockId) =>
              mutateDraft({
                action: "swapBlock",
                id: draft.id,
                path: { section: "cover", part: "opener" },
                nextBlockId,
              })
            }
            onEdit={(text) =>
              mutateDraft({
                action: "editBlock",
                id: draft.id,
                path: { section: "cover", part: "opener" },
                text,
              })
            }
          />
          {draft.coverLetter.proof.map((block, index) => (
            <BlockCard
              key={block.blockId}
              title={`Proof ${index + 1}`}
              block={block}
              onSwap={(nextBlockId) =>
                mutateDraft({
                  action: "swapBlock",
                  id: draft.id,
                  path: { section: "cover", part: "proof", index },
                  nextBlockId,
                })
              }
              onEdit={(text) =>
                mutateDraft({
                  action: "editBlock",
                  id: draft.id,
                  path: { section: "cover", part: "proof", index },
                  text,
                })
              }
            />
          ))}
          <BlockCard
            title="Closer"
            block={draft.coverLetter.closer}
            onSwap={(nextBlockId) =>
              mutateDraft({
                action: "swapBlock",
                id: draft.id,
                path: { section: "cover", part: "closer" },
                nextBlockId,
              })
            }
            onEdit={(text) =>
              mutateDraft({
                action: "editBlock",
                id: draft.id,
                path: { section: "cover", part: "closer" },
                text,
              })
            }
          />
        </section>
      ) : null}

      {step === "export" && draft ? (
        <section className={styles.panel}>
          <h2>Export</h2>
          <p className={styles.meta}>
            Application folder: <code>applications/{draft.id}</code>
          </p>
          <div className={styles.row}>
            <button
              type="button"
              className={styles.btn}
              onClick={runExport}
              disabled={busy}
            >
              Regenerate PDFs
            </button>
            {exportLinks?.resumePdf ? (
              <a className={styles.btn} href={exportLinks.resumePdf}>
                Download resume PDF
              </a>
            ) : null}
            {exportLinks?.coverPdf ? (
              <a className={styles.btn} href={exportLinks.coverPdf}>
                Download cover letter PDF
              </a>
            ) : null}
          </div>
        </section>
      ) : null}
    </div>
  );
}
