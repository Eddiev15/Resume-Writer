"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { LibraryPanel } from "@/components/LibraryPanel";
import styles from "./page.module.css";
import type {
  ApplicationDraft,
  SelectedBlock,
  SelectedBullet,
} from "@/lib/types";

type Step = "library" | "compose" | "review" | "export";

type BlockPath =
  | { section: "summary" }
  | { section: "skills" }
  | { section: "cover"; part: "opener" | "closer" }
  | { section: "cover"; part: "proof"; index: number };

const COMPOSE_STORAGE_KEY = "resume-tailor:compose";
const FETCH_CLIENT_TIMEOUT_MS = 60000;

type ComposePersist = {
  url: string;
  postingText: string;
  company: string;
  roleTitle: string;
  notes: string;
  sourceUrl?: string;
  intakeMethod: "paste" | "fetch" | "browser";
};

function normalizeJobUrlClient(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("Enter a job URL first");
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^\/\//.test(trimmed)) return `https:${trimmed}`;
  return `https://${trimmed}`;
}

function loadComposePersist(): ComposePersist {
  if (typeof window === "undefined") {
    return {
      url: "",
      postingText: "",
      company: "",
      roleTitle: "",
      notes: "",
      intakeMethod: "paste",
    };
  }
  try {
    const raw = sessionStorage.getItem(COMPOSE_STORAGE_KEY);
    if (!raw) {
      return {
        url: "",
        postingText: "",
        company: "",
        roleTitle: "",
        notes: "",
        intakeMethod: "paste",
      };
    }
    const saved = JSON.parse(raw) as Partial<ComposePersist>;
    return {
      url: saved.url ?? "",
      postingText: saved.postingText ?? "",
      company: saved.company ?? "",
      roleTitle: saved.roleTitle ?? "",
      notes: saved.notes ?? "",
      sourceUrl: saved.sourceUrl,
      intakeMethod: saved.intakeMethod ?? "paste",
    };
  } catch {
    return {
      url: "",
      postingText: "",
      company: "",
      roleTitle: "",
      notes: "",
      intakeMethod: "paste",
    };
  }
}

function cleanFetchedTitle(raw: string): string {
  let t = raw.trim();
  t = t.replace(
    /\s*[\|–—\-]\s*(Greenhouse|Lever|Ashby|Workday|LinkedIn|Jobs?|Careers).*$/i,
    "",
  );
  t = t.replace(/\s+at\s+.+$/i, "");
  t = t.replace(/\s+/g, " ").trim();
  return t.slice(0, 120);
}

async function readJson<T>(res: Response): Promise<T> {
  const data = await res.json();
  if (!res.ok) {
    throw new Error(
      typeof data?.error === "string" ? data.error : "Request failed",
    );
  }
  return data as T;
}

function fitLabel(block: { fitPercent?: number; fitScore: number }): string {
  if (typeof block.fitPercent === "number" && block.fitPercent > 0) {
    return `${block.fitPercent}%`;
  }
  return `score ${block.fitScore}`;
}

function BlockCard({
  title,
  block,
  onSwap,
  onEdit,
  onApprove,
  onUnapprove,
  onRewrite,
}: {
  title: string;
  block: SelectedBlock;
  onSwap: (nextBlockId: string) => void;
  onEdit: (text: string) => void;
  onApprove: () => void;
  onUnapprove: () => void;
  onRewrite: (hint?: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(block.text);
  const [hint, setHint] = useState("");
  const [showRewrite, setShowRewrite] = useState(false);
  const locked = block.approved || block.locked;

  return (
    <article className={styles.card}>
      <div className={styles.cardHead}>
        <h3>{title}</h3>
        <span className={styles.score}>
          {fitLabel(block)}
          {block.origin === "authored" ? " · authored" : " · library"}
          {block.approved ? " · approved" : ""}
        </span>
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
          <>
            {locked ? (
              <button
                type="button"
                className={`${styles.btn} ${styles.btnGhost}`}
                onClick={onUnapprove}
              >
                Unapprove
              </button>
            ) : (
              <button
                type="button"
                className={styles.btn}
                onClick={onApprove}
              >
                Approve
              </button>
            )}
            <button
              type="button"
              className={`${styles.btn} ${styles.btnGhost}`}
              onClick={() => setEditing(true)}
              disabled={locked}
            >
              Edit text
            </button>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnGhost}`}
              onClick={() => setShowRewrite((v) => !v)}
              disabled={locked}
            >
              Rewrite
            </button>
          </>
        )}
      </div>
      {showRewrite ? (
        <div className={styles.rewriteBox}>
          <label className={styles.label}>
            Optional suggestion
            <input
              className={styles.input}
              value={hint}
              onChange={(e) => setHint(e.target.value)}
              placeholder="e.g. emphasize platform leadership"
            />
          </label>
          <button
            type="button"
            className={styles.btn}
            onClick={() => {
              onRewrite(hint.trim() || undefined);
              setShowRewrite(false);
              setHint("");
            }}
          >
            Run rewrite
          </button>
        </div>
      ) : null}
      {block.alternates.length > 0 ? (
        <div className={styles.alts}>
          <p className={styles.altsLabel}>Alternates (≥80% when available)</p>
          {block.alternates.map((alt) => (
            <div key={alt.blockId} className={styles.altRow}>
              <p>{alt.text}</p>
              <button
                type="button"
                className={styles.btn}
                onClick={() => onSwap(alt.blockId)}
                disabled={locked}
              >
                Use ({fitLabel(alt)})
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
  onApprove,
  onUnapprove,
  onRewrite,
}: {
  bullet: SelectedBullet;
  onSwap: (nextBulletId: string) => void;
  onEdit: (text: string) => void;
  onApprove: () => void;
  onUnapprove: () => void;
  onRewrite: (hint?: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(bullet.text);
  const [hint, setHint] = useState("");
  const [showRewrite, setShowRewrite] = useState(false);
  const locked = bullet.approved || bullet.locked;

  return (
    <article className={styles.card}>
      <div className={styles.cardHead}>
        <h4>Bullet</h4>
        <span className={styles.score}>
          {fitLabel(bullet)}
          {bullet.origin === "authored" ? " · authored" : " · library"}
          {bullet.approved ? " · approved" : ""}
        </span>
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
          <>
            {locked ? (
              <button
                type="button"
                className={`${styles.btn} ${styles.btnGhost}`}
                onClick={onUnapprove}
              >
                Unapprove
              </button>
            ) : (
              <button
                type="button"
                className={styles.btn}
                onClick={onApprove}
              >
                Approve
              </button>
            )}
            <button
              type="button"
              className={`${styles.btn} ${styles.btnGhost}`}
              onClick={() => setEditing(true)}
              disabled={locked}
            >
              Edit text
            </button>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnGhost}`}
              onClick={() => setShowRewrite((v) => !v)}
              disabled={locked}
            >
              Rewrite
            </button>
          </>
        )}
      </div>
      {showRewrite ? (
        <div className={styles.rewriteBox}>
          <label className={styles.label}>
            Optional suggestion
            <input
              className={styles.input}
              value={hint}
              onChange={(e) => setHint(e.target.value)}
              placeholder="Optional direction for rewrite"
            />
          </label>
          <button
            type="button"
            className={styles.btn}
            onClick={() => {
              onRewrite(hint.trim() || undefined);
              setShowRewrite(false);
              setHint("");
            }}
          >
            Run rewrite
          </button>
        </div>
      ) : null}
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
                disabled={locked}
              >
                Use ({fitLabel(alt)})
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </article>
  );
}

export default function HomePage() {
  const [step, setStep] = useState<Step>("library");
  const [url, setUrl] = useState(() => loadComposePersist().url);
  const [postingText, setPostingText] = useState(
    () => loadComposePersist().postingText,
  );
  const [company, setCompany] = useState(() => loadComposePersist().company);
  const [roleTitle, setRoleTitle] = useState(
    () => loadComposePersist().roleTitle,
  );
  const [notes, setNotes] = useState(() => loadComposePersist().notes);
  const [intakeMethod, setIntakeMethod] = useState<
    "paste" | "fetch" | "browser"
  >(() => loadComposePersist().intakeMethod);
  const [sourceUrl, setSourceUrl] = useState<string | undefined>(
    () => loadComposePersist().sourceUrl,
  );
  const [draft, setDraft] = useState<ApplicationDraft | null>(null);
  const [mode, setMode] = useState<"llm" | "heuristic" | "agent" | null>(null);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [previewLayoutSource, setPreviewLayoutSource] = useState<string | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exportLinks, setExportLinks] = useState<{
    resumePdf?: string;
    coverPdf?: string;
  } | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [applySession, setApplySession] = useState<{
    id: string;
    status: string;
    provider?: string;
    applyUrl?: string;
    filled?: string[];
    uploaded?: string[];
    warnings?: string[];
    error?: string;
  } | null>(null);
  const [applyCaps, setApplyCaps] = useState<{
    canRunHeaded: boolean;
    reason: string | null;
    supportedAts: boolean;
    provider: string | null;
  } | null>(null);
  const [agentProgress, setAgentProgress] = useState<{
    percent: number;
    currentLabel: string;
    steps: { id: string; label: string; status: string; detail?: string }[];
  } | null>(null);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const generatePollRef = useRef<number | null>(null);

  const steps = useMemo(
    () =>
      [
        { id: "library" as const, label: "1. Library" },
        { id: "compose" as const, label: "2. Compose" },
        { id: "review" as const, label: "3. Review" },
        { id: "export" as const, label: "4. Export" },
      ] as const,
    [],
  );

  useEffect(() => {
    return () => {
      if (generatePollRef.current) {
        window.clearInterval(generatePollRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const payload: ComposePersist = {
      url,
      postingText,
      company,
      roleTitle,
      notes,
      sourceUrl,
      intakeMethod,
    };
    try {
      sessionStorage.setItem(COMPOSE_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // storage full / private mode
    }
  }, [url, postingText, company, roleTitle, notes, sourceUrl, intakeMethod]);

  useEffect(() => {
    if (step !== "review" || !draft?.id) {
      setPreviewHtml(null);
      setPreviewLayoutSource(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      fetch(`/api/draft/preview?id=${encodeURIComponent(draft.id)}`)
        .then((r) => r.json())
        .then((data) => {
          if (cancelled) return;
          if (typeof data.html === "string") {
            setPreviewHtml(data.html);
            setPreviewLayoutSource(
              typeof data.layoutSource === "string" ? data.layoutSource : null,
            );
          }
        })
        .catch(() => {
          if (!cancelled) setPreviewHtml(null);
        });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [step, draft]);

  useEffect(() => {
    const sourceUrl = draft?.sourceUrl;
    const timer = window.setTimeout(() => {
      if (!sourceUrl) {
        setApplyCaps(null);
        return;
      }
      fetch(`/api/apply/capabilities?url=${encodeURIComponent(sourceUrl)}`)
        .then((r) => r.json())
        .then((data) => {
          setApplyCaps({
            canRunHeaded: Boolean(data.canRunHeaded),
            reason: data.reason ?? null,
            supportedAts: Boolean(data.supportedAts),
            provider: data.provider ?? null,
          });
        })
        .catch(() => setApplyCaps(null));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [draft?.sourceUrl, draft?.approved]);

  useEffect(() => {
    if (!applySession?.id) return;
    if (
      applySession.status === "ready_for_review" ||
      applySession.status === "error" ||
      applySession.status === "closed"
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      fetch(`/api/apply/status?sessionId=${encodeURIComponent(applySession.id)}`)
        .then((r) => r.json())
        .then((data) => {
          if (data.session) setApplySession(data.session);
        })
        .catch(() => undefined);
    }, 1500);
    return () => window.clearInterval(timer);
  }, [applySession?.id, applySession?.status]);

  function cancelFetch() {
    fetchAbortRef.current?.abort();
    fetchAbortRef.current = null;
    setFetching(false);
    setStatus(null);
    setError("Fetch cancelled. Your URL was kept — try again or paste the posting.");
  }

  async function fetchPosting() {
    let normalized: string;
    try {
      normalized = normalizeJobUrlClient(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return;
    }

    setUrl(normalized);
    setFetching(true);
    setError(null);
    setWarning(null);
    setStatus("Fetching job posting… (first wake after sleep can take up to a minute)");

    fetchAbortRef.current?.abort();
    const controller = new AbortController();
    fetchAbortRef.current = controller;
    const timer = setTimeout(() => controller.abort(), FETCH_CLIENT_TIMEOUT_MS);

    try {
      const data = await readJson<{
        text: string;
        title: string;
        company: string;
        method: "fetch" | "browser";
        sourceUrl: string;
        warning?: string;
        ok?: boolean;
      }>(
        await fetch("/api/fetch-posting", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: normalized }),
          signal: controller.signal,
        }),
      );
      // Never wipe the URL — keep normalized value
      setUrl(data.sourceUrl || normalized);
      if (data.text) setPostingText(data.text);
      setIntakeMethod(data.method);
      setSourceUrl(data.sourceUrl || normalized);
      // Always apply fetched title/company when present (overwrite stale guesses)
      if (data.title?.trim()) setRoleTitle(cleanFetchedTitle(data.title));
      if (data.company?.trim()) setCompany(data.company.trim());
      if (data.warning) {
        setWarning(data.warning);
      } else {
        setWarning(null);
      }
      setStatus(
        data.text && data.text.length >= 40
          ? `Fetched via ${data.method}. Review the text, then generate.`
          : `Fetch returned little text via ${data.method}. Edit or paste if needed.`,
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setError(
          "Fetch timed out or was cancelled. URL kept — retry, use a public ATS link (Greenhouse/Lever/Ashby), or paste the posting.",
        );
      } else {
        setError(err instanceof Error ? err.message : String(err));
      }
      setStatus(null);
    } finally {
      clearTimeout(timer);
      if (fetchAbortRef.current === controller) fetchAbortRef.current = null;
      setFetching(false);
    }
  }

  async function generate() {
    setBusy(true);
    setError(null);
    setWarning(null);
    setExportLinks(null);
    setAgentProgress({
      percent: 0,
      currentLabel: "Starting…",
      steps: [],
    });
    setStatus("Starting agent…");

    if (generatePollRef.current) {
      window.clearInterval(generatePollRef.current);
      generatePollRef.current = null;
    }

    try {
      const started = await readJson<{
        runId: string;
        session: {
          percent: number;
          currentLabel: string;
          steps: {
            id: string;
            label: string;
            status: string;
            detail?: string;
          }[];
        };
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

      setAgentProgress({
        percent: started.session.percent,
        currentLabel: started.session.currentLabel,
        steps: started.session.steps,
      });
      setStatus(started.session.currentLabel);

      await new Promise<void>((resolve, reject) => {
        const poll = async () => {
          try {
            const res = await fetch(
              `/api/generate/status?runId=${encodeURIComponent(started.runId)}`,
            );
            const data = await res.json();
            if (!res.ok) {
              throw new Error(
                data.error ||
                  "Failed to poll agent status (server may have restarted during a long run).",
              );
            }
            const session = data.session as {
              status: string;
              percent: number;
              currentLabel: string;
              steps: {
                id: string;
                label: string;
                status: string;
                detail?: string;
              }[];
              draft?: ApplicationDraft;
              mode?: "llm" | "heuristic" | "agent";
              llmError?: string;
              error?: string;
            };

            setAgentProgress({
              percent: session.percent,
              currentLabel: session.currentLabel,
              steps: session.steps,
            });
            setStatus(`${session.currentLabel} (${session.percent}%)`);

            if (session.status === "done" && session.draft) {
              if (generatePollRef.current) {
                window.clearInterval(generatePollRef.current);
                generatePollRef.current = null;
              }
              setDraft(session.draft);
              setMode(session.mode ?? "agent");
              setStep("review");
              setAgentProgress({
                percent: 100,
                currentLabel: "Done",
                steps: session.steps,
              });
              if (session.mode === "heuristic" && session.llmError) {
                setWarning(
                  `Used heuristic selection (Claude not used): ${session.llmError}`,
                );
              } else {
                setWarning(null);
                setStatus(
                  "Agent draft ready — review, approve, swap, or rewrite.",
                );
              }
              resolve();
              return;
            }

            if (session.status === "error") {
              if (generatePollRef.current) {
                window.clearInterval(generatePollRef.current);
                generatePollRef.current = null;
              }
              reject(new Error(session.error || "Agent run failed"));
            }
          } catch (err) {
            if (generatePollRef.current) {
              window.clearInterval(generatePollRef.current);
              generatePollRef.current = null;
            }
            reject(err);
          }
        };

        void poll();
        generatePollRef.current = window.setInterval(() => {
          void poll();
        }, 800);
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus(null);
      setAgentProgress(null);
    } finally {
      if (generatePollRef.current) {
        window.clearInterval(generatePollRef.current);
        generatePollRef.current = null;
      }
      setBusy(false);
    }
  }

  async function mutateDraft(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    setStatus("Updating draft…");
    try {
      const data = await readJson<{ draft: ApplicationDraft }>(
        await fetch("/api/draft", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
      );
      setDraft(data.draft);
      setStatus(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus(null);
    } finally {
      setBusy(false);
    }
  }

  async function runExport() {
    if (!draft) return;
    setBusy(true);
    setError(null);
    setStatus("Rendering PDFs…");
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
      setStatus(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus(null);
    } finally {
      setBusy(false);
    }
  }

  async function fillApplication() {
    if (!draft) return;
    setBusy(true);
    setError(null);
    setWarning(null);
    setStatus("Opening Chromium and filling the application (no submit)…");
    try {
      // Ensure PDFs exist first
      if (!exportLinks?.resumePdf) {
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
      }
      const data = await readJson<{
        session: {
          id: string;
          status: string;
          provider?: string;
          applyUrl?: string;
          filled?: string[];
          uploaded?: string[];
          warnings?: string[];
          error?: string;
        };
      }>(
        await fetch("/api/apply/fill", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ draftId: draft.id }),
        }),
      );
      setApplySession(data.session);
      setStatus(
        "Chromium opened — filling form. Submit is disarmed; you review and submit.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus(null);
    } finally {
      setBusy(false);
    }
  }

  async function closeApplySession() {
    if (!applySession?.id) return;
    setBusy(true);
    try {
      await readJson(
        await fetch("/api/apply/close", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId: applySession.id }),
        }),
      );
      setApplySession(null);
      setStatus("Browser session closed.");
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
        <h1>Library · Compose · Review · Export</h1>
        <p className={styles.lede}>
          Upload many resumes → agent draft (≥80%) → approve → export →
          optionally fill Greenhouse/Lever/Ashby (you submit).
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
            disabled={
              (s.id === "review" || s.id === "export") && !draft
            }
          >
            {s.label}
          </button>
        ))}
      </nav>

      {error ? <p className={styles.error}>{error}</p> : null}
      {warning ? <p className={styles.warning}>{warning}</p> : null}
      {status || busy || fetching ? (
        <p className={styles.status}>{status || "Working…"}</p>
      ) : null}
      {agentProgress && busy ? (
        <div className={styles.progressPanel} aria-live="polite">
          <div className={styles.progressHead}>
            <span>{agentProgress.currentLabel}</span>
            <span>{agentProgress.percent}%</span>
          </div>
          <div
            className={styles.progressTrack}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={agentProgress.percent}
          >
            <div
              className={styles.progressFill}
              style={{ width: `${agentProgress.percent}%` }}
            />
          </div>
          <ol className={styles.progressSteps}>
            {(
              agentProgress.steps.length
                ? agentProgress.steps
                : [
                    { id: "ingestRole", label: "Pull in the role", status: "pending" },
                    {
                      id: "buildJobProfile",
                      label: "Build job profile",
                      status: "pending",
                    },
                    {
                      id: "scourInventory",
                      label: "Scour component inventory (≥80%)",
                      status: "pending",
                    },
                    {
                      id: "fillGaps",
                      label: "Author missing components",
                      status: "pending",
                    },
                    {
                      id: "draftWithLayout",
                      label: "Draft resume with prior format",
                      status: "pending",
                    },
                    {
                      id: "selfReview",
                      label: "Self-review checklist",
                      status: "pending",
                    },
                    {
                      id: "qaJudge",
                      label: "QA judge (grounding / quality / aesthetic)",
                      status: "pending",
                    },
                    {
                      id: "present",
                      label: "Present for approval",
                      status: "pending",
                    },
                  ]
            ).map((s) => (
              <li
                key={s.id}
                className={
                  s.status === "done" || s.status === "skipped"
                    ? styles.progressDone
                    : s.status === "running"
                      ? styles.progressRunning
                      : s.status === "error"
                        ? styles.progressError
                        : undefined
                }
              >
                {s.status === "done" || s.status === "skipped"
                  ? "✓"
                  : s.status === "running"
                    ? "…"
                    : s.status === "error"
                      ? "!"
                      : "○"}{" "}
                {s.label}
                {s.detail ? ` — ${s.detail}` : ""}
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      {busy && !agentProgress && !fetching ? (
        <div className={styles.progressTrackIndeterminate} aria-hidden>
          <div className={styles.progressIndeterminateBar} />
        </div>
      ) : null}

      {step === "library" ? (
        <LibraryPanel
          busy={busy}
          setBusy={setBusy}
          onStatus={setStatus}
          onError={setError}
          onWarning={setWarning}
        />
      ) : null}

      {step === "compose" ? (
        <section className={styles.panel}>
          <h2>Job intake</h2>
          <label className={styles.label}>
            Job URL
            <div className={styles.row}>
              <input
                className={styles.input}
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://boards.greenhouse.io/…"
                disabled={fetching}
              />
              {fetching ? (
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnGhost}`}
                  onClick={cancelFetch}
                >
                  Cancel
                </button>
              ) : (
                <button
                  type="button"
                  className={styles.btn}
                  onClick={fetchPosting}
                  disabled={!url.trim()}
                >
                  Fetch posting
                </button>
              )}
            </div>
          </label>
          <p className={styles.hint}>
            Works best with public Greenhouse, Lever, Ashby, and company career
            pages. Login-walled LinkedIn links usually need a paste.
          </p>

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
              onClick={() => void generate()}
              disabled={busy || fetching || postingText.trim().length < 40}
            >
              {busy && agentProgress ? "Agent running…" : "Run agent"}
            </button>
          </div>
          {busy && agentProgress ? (
            <p className={styles.hint}>
              Live progress updates above — keep this tab open until the draft
              is ready.
            </p>
          ) : null}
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
                Draft {draft.id} · mode {mode ?? "—"}
                {draft.approved ? " · approved" : ""}
                {draft.agentTrace?.layoutSource
                  ? ` · format: ${draft.agentTrace.layoutSource}`
                  : ""}
              </p>
            </div>
            <div className={styles.row}>
              <button
                type="button"
                className={styles.btn}
                disabled={busy || Boolean(draft.approved)}
                onClick={() => {
                  void (async () => {
                    setBusy(true);
                    setError(null);
                    try {
                      const data = await readJson<{ draft: ApplicationDraft }>(
                        await fetch("/api/draft", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            action: "approveDraft",
                            id: draft.id,
                          }),
                        }),
                      );
                      setDraft(data.draft);
                      setStatus(
                        "Draft approved. Export PDFs, then you can Fill application (Greenhouse / Lever / Ashby).",
                      );
                    } catch (err) {
                      setError(
                        err instanceof Error ? err.message : String(err),
                      );
                    } finally {
                      setBusy(false);
                    }
                  })();
                }}
              >
                Approve all
              </button>
              <button
                type="button"
                className={styles.btn}
                onClick={runExport}
                disabled={busy}
              >
                Export PDFs
              </button>
            </div>
          </div>

          <h3 className={styles.sectionTitle}>Layout preview</h3>
          <p className={styles.hint}>
            Layout preview (from uploaded format guide:{" "}
            {previewLayoutSource ||
              draft.agentTrace?.layoutSource ||
              "default template"}
            )
          </p>
          {previewHtml ? (
            <iframe
              className={styles.resumePreview}
              title="Resume layout preview"
              sandbox=""
              srcDoc={previewHtml}
            />
          ) : (
            <p className={styles.meta}>Building layout preview…</p>
          )}

          {draft.agentTrace?.steps?.length ? (
            <>
              <h3 className={styles.sectionTitle}>Agent steps</h3>
              <ol className={styles.agentSteps}>
                {draft.agentTrace.steps.map((s) => (
                  <li key={s.id}>
                    <strong>{s.label}</strong> · {s.status}
                    {s.detail ? ` — ${s.detail}` : ""}
                  </li>
                ))}
              </ol>
            </>
          ) : null}

          {draft.agentTrace?.jobProfile ? (
            <>
              <h3 className={styles.sectionTitle}>Job profile</h3>
              <p className={styles.hint}>
                {draft.agentTrace.jobProfile.targetNarrative ||
                  draft.agentTrace.jobProfile.summary ||
                  "—"}
              </p>
              {draft.agentTrace.jobProfile.mustHaves?.length ? (
                <p className={styles.meta}>
                  Must-haves: {draft.agentTrace.jobProfile.mustHaves.join(", ")}
                </p>
              ) : null}
            </>
          ) : null}

          {draft.agentTrace?.flags?.length ? (
            <p className={styles.warning}>
              Flags: {draft.agentTrace.flags.join(" · ")}
            </p>
          ) : null}
          {draft.agentTrace?.selfReviewNotes?.length ? (
            <p className={styles.meta}>
              Self-review: {draft.agentTrace.selfReviewNotes.join(" · ")}
            </p>
          ) : null}
          {draft.agentTrace?.qaNotes?.length ? (
            <p className={styles.meta}>
              QA
              {typeof draft.agentTrace.qaAttempts === "number"
                ? ` (${draft.agentTrace.qaAttempts} revise round${
                    draft.agentTrace.qaAttempts === 1 ? "" : "s"
                  })`
                : ""}
              : {draft.agentTrace.qaNotes.join(" · ")}
            </p>
          ) : null}

          <h3 className={styles.sectionTitle}>Career Mission</h3>
          <BlockCard
            title="Mission statement (2 lines)"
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
            onApprove={() =>
              mutateDraft({
                action: "approveBlock",
                id: draft.id,
                path: { section: "summary" },
              })
            }
            onUnapprove={() =>
              mutateDraft({
                action: "unapproveBlock",
                id: draft.id,
                path: { section: "summary" },
              })
            }
            onRewrite={(hint) =>
              mutateDraft({
                action: "rewrite",
                id: draft.id,
                target: { type: "summary" },
                hint,
              })
            }
          />

          <h3 className={styles.sectionTitle}>Skill Statements (Bishop)</h3>
          <BlockCard
            title="Five numbered skill statements"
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
            onApprove={() =>
              mutateDraft({
                action: "approveBlock",
                id: draft.id,
                path: { section: "skills" },
              })
            }
            onUnapprove={() =>
              mutateDraft({
                action: "unapproveBlock",
                id: draft.id,
                path: { section: "skills" },
              })
            }
            onRewrite={(hint) =>
              mutateDraft({
                action: "rewrite",
                id: draft.id,
                target: { type: "skills" },
                hint,
              })
            }
          />

          <h3 className={styles.sectionTitle}>Experience (Proof)</h3>
          {draft.experience
            .filter((role) => role.bullets.length > 0)
            .map((role) => (
            <div key={role.roleId} className={styles.roleBlock}>
              <h4>
                {role.title} @ {role.company}
                {role.location ? `, ${role.location}` : ""}
              </h4>
              <p className={styles.meta}>
                {[role.start, role.end].filter(Boolean).join(" – ")}
              </p>
              {role.companyDescription ? (
                <p className={styles.meta}>
                  <em>{role.companyDescription}</em>
                </p>
              ) : null}
              {role.roleSummary ? (
                <p className={styles.meta}>{role.roleSummary}</p>
              ) : null}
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
                  onApprove={() =>
                    mutateDraft({
                      action: "approveBullet",
                      id: draft.id,
                      roleId: role.roleId,
                      bulletId: bullet.bulletId,
                    })
                  }
                  onUnapprove={() =>
                    mutateDraft({
                      action: "unapproveBullet",
                      id: draft.id,
                      roleId: role.roleId,
                      bulletId: bullet.bulletId,
                    })
                  }
                  onRewrite={(hint) =>
                    mutateDraft({
                      action: "rewrite",
                      id: draft.id,
                      target: {
                        type: "bullet",
                        roleId: role.roleId,
                        bulletId: bullet.bulletId,
                      },
                      hint,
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
            onApprove={() =>
              mutateDraft({
                action: "approveBlock",
                id: draft.id,
                path: { section: "cover", part: "opener" },
              })
            }
            onUnapprove={() =>
              mutateDraft({
                action: "unapproveBlock",
                id: draft.id,
                path: { section: "cover", part: "opener" },
              })
            }
            onRewrite={(hint) =>
              mutateDraft({
                action: "rewrite",
                id: draft.id,
                target: { type: "cover", part: "opener" },
                hint,
              })
            }
          />
          {draft.coverLetter.proof.map((block, index) => (
            <BlockCard
              key={`${block.blockId}-${index}`}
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
              onApprove={() =>
                mutateDraft({
                  action: "approveBlock",
                  id: draft.id,
                  path: { section: "cover", part: "proof", index },
                })
              }
              onUnapprove={() =>
                mutateDraft({
                  action: "unapproveBlock",
                  id: draft.id,
                  path: { section: "cover", part: "proof", index },
                })
              }
              onRewrite={(hint) =>
                mutateDraft({
                  action: "rewrite",
                  id: draft.id,
                  target: { type: "cover", part: "proof", index },
                  hint,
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
            onApprove={() =>
              mutateDraft({
                action: "approveBlock",
                id: draft.id,
                path: { section: "cover", part: "closer" },
              })
            }
            onUnapprove={() =>
              mutateDraft({
                action: "unapproveBlock",
                id: draft.id,
                path: { section: "cover", part: "closer" },
              })
            }
            onRewrite={(hint) =>
              mutateDraft({
                action: "rewrite",
                id: draft.id,
                target: { type: "cover", part: "closer" },
                hint,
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
            {draft.approved ? " · approved" : " · not approved yet"}
          </p>
          <div className={styles.row}>
            <button
              type="button"
              className={styles.btn}
              onClick={() => void runExport()}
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

          <h3 className={styles.sectionTitle}>Fill application (no submit)</h3>
          <p className={styles.hint}>
            After approval, open a visible Chromium window on the job apply form
            (Greenhouse / Lever / Ashby), upload your PDFs, fill profile fields,
            and stop before Submit so you can review first. Local desktop only.
          </p>
          {!draft.approved ? (
            <p className={styles.warning}>
              Approve the draft in Review first.
            </p>
          ) : null}
          {draft.approved && !applyCaps?.supportedAts ? (
            <p className={styles.warning}>
              Job URL is not a supported public Greenhouse, Lever, or Ashby link.
            </p>
          ) : null}
          {applyCaps && !applyCaps.canRunHeaded ? (
            <p className={styles.warning}>{applyCaps.reason}</p>
          ) : null}
          <div className={styles.row}>
            <button
              type="button"
              className={styles.btn}
              disabled={
                busy ||
                !draft.approved ||
                !applyCaps?.supportedAts ||
                !applyCaps?.canRunHeaded
              }
              onClick={() => void fillApplication()}
            >
              Fill application (review before submit)
            </button>
            {applySession ? (
              <button
                type="button"
                className={`${styles.btn} ${styles.btnGhost}`}
                disabled={busy}
                onClick={() => void closeApplySession()}
              >
                Close browser session
              </button>
            ) : null}
          </div>
          {applySession ? (
            <div className={styles.applyStatus}>
              <p className={styles.meta}>
                Session {applySession.id} · {applySession.status}
                {applySession.provider ? ` · ${applySession.provider}` : ""}
              </p>
              {applySession.applyUrl ? (
                <p className={styles.meta}>
                  Apply URL: {applySession.applyUrl}
                </p>
              ) : null}
              {applySession.filled?.length ? (
                <p className={styles.meta}>
                  Filled: {applySession.filled.join(", ")}
                </p>
              ) : null}
              {applySession.uploaded?.length ? (
                <p className={styles.meta}>
                  Uploaded: {applySession.uploaded.join(", ")}
                </p>
              ) : null}
              {applySession.warnings?.map((w) => (
                <p key={w} className={styles.hint}>
                  {w}
                </p>
              ))}
              {applySession.error ? (
                <p className={styles.error}>{applySession.error}</p>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
