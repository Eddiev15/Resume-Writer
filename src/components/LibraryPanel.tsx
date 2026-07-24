"use client";

import { useCallback, useEffect, useState } from "react";
import styles from "../app/page.module.css";

type UploadRecord = {
  id: string;
  kind: "resume-pdf" | "writing-spec";
  filename: string;
  savedAt: string;
  textChars?: number;
  note?: string;
};

type CorpusInfo = {
  sources: { id: string; filename: string; savedAt: string; chars: number }[];
  totalChars: number;
  updatedAt: string | null;
  hasContent?: boolean;
};

type DurableInfo = {
  dataDir: string;
  applicationsDir: string;
  uploadCount: number;
  applicationCount: number;
};

type LibrarySnapshot = {
  writingSpec: string;
  uploads: UploadRecord[];
  anthropicConfigured: boolean;
  profileName?: string;
  counts?: {
    roles: number;
    bullets: number;
    summaries: number;
    skills: number;
  };
  corpus?: CorpusInfo;
  durable?: DurableInfo;
};

export function LibraryPanel({
  onStatus,
  onError,
  onWarning,
  busy,
  setBusy,
}: {
  onStatus: (msg: string | null) => void;
  onError: (msg: string | null) => void;
  onWarning: (msg: string | null) => void;
  busy: boolean;
  setBusy: (v: boolean) => void;
}) {
  const [writingSpec, setWritingSpec] = useState("");
  const [uploads, setUploads] = useState<UploadRecord[]>([]);
  const [anthropicConfigured, setAnthropicConfigured] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [counts, setCounts] = useState<LibrarySnapshot["counts"]>();
  const [corpus, setCorpus] = useState<CorpusInfo | null>(null);
  const [formatSource, setFormatSource] = useState<string | null>(null);
  const [durable, setDurable] = useState<DurableInfo | null>(null);
  const [publicUrl, setPublicUrl] = useState<string | null>(null);
  const [accessPermanent, setAccessPermanent] = useState(false);
  const [accessNote, setAccessNote] = useState<string | null>(null);
  const [replaceLibrary, setReplaceLibrary] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    const res = await fetch("/api/library");
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to load library");
    setWritingSpec(data.writingSpec || "");
    setUploads(data.uploads || []);
    setAnthropicConfigured(Boolean(data.anthropicConfigured));
    setProfileName(data.profile?.fullName || "");
    setCounts({
      roles: data.library?.roles?.length ?? 0,
      bullets: data.library?.bullets?.length ?? 0,
      summaries: data.library?.summaries?.length ?? 0,
      skills: data.library?.skills?.length ?? 0,
    });
    setCorpus(data.corpus ?? null);
    setFormatSource(data.layout?.sourceFilename ?? null);
    setDurable(data.durable ?? null);
    setLoaded(true);
    try {
      const accessRes = await fetch("/api/access");
      const access = await accessRes.json();
      setPublicUrl(typeof access.url === "string" ? access.url : null);
      setAccessPermanent(Boolean(access.permanent));
      setAccessNote(typeof access.note === "string" ? access.note : null);
    } catch {
      setPublicUrl(null);
      setAccessPermanent(false);
      setAccessNote(null);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      refresh().catch((err) =>
        onError(err instanceof Error ? err.message : String(err)),
      );
    }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh, onError]);

  async function saveWritingSpec() {
    setBusy(true);
    onError(null);
    onWarning(null);
    onStatus("Saving writing guidelines…");
    try {
      const res = await fetch("/api/library/writing-spec", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markdown: writingSpec }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Save failed");
      setWritingSpec(data.writingSpec);
      await refresh();
      onStatus("Writing guidelines saved.");
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
      onStatus(null);
    } finally {
      setBusy(false);
    }
  }

  async function uploadWritingSpecFile(file: File) {
    setBusy(true);
    onError(null);
    onWarning(null);
    onStatus(`Uploading ${file.name}…`);
    try {
      const form = new FormData();
      form.set("file", file);
      const res = await fetch("/api/library/writing-spec", {
        method: "POST",
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Upload failed");
      setWritingSpec(data.writingSpec);
      await refresh();
      onStatus("Writing guidelines uploaded and saved.");
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
      onStatus(null);
    } finally {
      setBusy(false);
    }
  }

  async function uploadResumePdf(file: File, replace: boolean) {
    const form = new FormData();
    form.set("file", file);
    form.set("replaceLibrary", replace ? "true" : "false");
    const res = await fetch("/api/library/resume", {
      method: "POST",
      body: form,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Resume import failed");
    return data as {
      counts?: { bullets?: number; roles?: number };
      extractedChars?: number;
      corpus?: CorpusInfo;
    };
  }

  async function uploadResumePdfs(files: FileList | File[]) {
    const list = Array.from(files).filter((f) =>
      f.name.toLowerCase().endsWith(".pdf"),
    );
    if (list.length === 0) {
      onError("Select one or more PDF resumes.");
      return;
    }
    if (!anthropicConfigured) {
      onWarning("Set ANTHROPIC_API_KEY to structure resumes into recyclable assets.");
    }

    setBusy(true);
    onError(null);
    onWarning(null);

    const failures: string[] = [];
    let lastCounts: { bullets?: number; roles?: number } | undefined;

    try {
      for (let i = 0; i < list.length; i++) {
        const file = list[i]!;
        // Only the first file may replace; later ones always merge into the growing library/corpus.
        const replace = replaceLibrary && i === 0;
        onStatus(
          anthropicConfigured
            ? `Importing ${i + 1}/${list.length}: ${file.name} → recyclable assets + experience context…`
            : `Need ANTHROPIC_API_KEY to import ${file.name}…`,
        );
        try {
          const data = await uploadResumePdf(file, replace);
          lastCounts = data.counts;
        } catch (err) {
          failures.push(
            `${file.name}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }
      await refresh();
      if (failures.length === list.length) {
        onError(failures.join(" · "));
        onStatus(null);
      } else {
        onStatus(
          `Processed ${list.length - failures.length}/${list.length} resume(s). Library now has ${lastCounts?.bullets ?? counts?.bullets ?? "—"} bullets across ${lastCounts?.roles ?? counts?.roles ?? "—"} roles. Experience corpus grows with each upload for role-specific drafts.`,
        );
        if (failures.length > 0) {
          onWarning(`Some imports failed: ${failures.join(" · ")}`);
        }
      }
    } finally {
      setBusy(false);
    }
  }

  async function downloadBackup() {
    setBusy(true);
    onError(null);
    onWarning(null);
    onStatus("Building backup zip…");
    try {
      const res = await fetch("/api/library/backup");
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(
          typeof data.error === "string" ? data.error : "Backup failed",
        );
      }
      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") || "";
      const match = /filename="([^"]+)"/.exec(disposition);
      const filename = match?.[1] || "resume-tailor-backup.zip";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onStatus(`Backup downloaded: ${filename}`);
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
      onStatus(null);
    } finally {
      setBusy(false);
    }
  }

  async function recaptureLayout() {
    setBusy(true);
    onError(null);
    onWarning(null);
    onStatus("Re-capturing format guide from last uploaded resume…");
    try {
      const res = await fetch("/api/library/layout/recapture", {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Layout re-capture failed");
      await refresh();
      onStatus(data.message || "Format guide re-captured.");
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
      onStatus(null);
    } finally {
      setBusy(false);
    }
  }

  async function restoreBackup(file: File) {
    setBusy(true);
    onError(null);
    onWarning(null);
    onStatus(`Restoring from ${file.name}…`);
    try {
      const form = new FormData();
      form.set("file", file);
      const res = await fetch("/api/library/restore", {
        method: "POST",
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Restore failed");
      await refresh();
      onStatus(data.message || "Backup restored.");
      onWarning(
        "Restore replaces library data and application drafts on this machine.",
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
      onStatus(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel}>
      <h2>Library</h2>
      <p className={styles.hint}>
        Upload many prior resumes. Claude decomposes each into{" "}
        <strong>recyclable components</strong>, appends text to the{" "}
        <strong>experience corpus</strong>, and captures the PDF{" "}
        <strong>visual format</strong> used when drafting new versions.
      </p>

      {!loaded ? (
        <p className={styles.status}>Loading library…</p>
      ) : (
        <p className={styles.meta}>
          Profile: <strong>{profileName || "—"}</strong>
          {counts
            ? ` · ${counts.roles} roles · ${counts.bullets} bullets · ${counts.summaries} summaries · ${counts.skills} skill groups`
            : null}
          {corpus
            ? ` · corpus: ${corpus.sources.length} resume(s), ${corpus.totalChars} chars`
            : null}
          {formatSource ? ` · format: ${formatSource}` : " · format: default"}
          {anthropicConfigured ? " · Claude ready" : " · Claude key missing"}
        </p>
      )}

      <h3>Open anytime (permanent)</h3>
      <p className={styles.hint}>
        Daily use: open your Render bookmark (basic auth). Cold start on Free
        can take 30–60 seconds. Do not use tunnels or Cursor port-forwarding for
        normal access — see <code>DEPLOY.md</code>.
      </p>
      {publicUrl && accessPermanent ? (
        <p className={styles.meta}>
          Your app:{" "}
          <a href={publicUrl} target="_blank" rel="noreferrer">
            {publicUrl}
          </a>
          {accessNote ? ` — ${accessNote}` : ""}
        </p>
      ) : (
        <p className={styles.meta}>
          Permanent URL not configured yet. Deploy with{" "}
          <code>render.yaml</code> (Blueprint), set{" "}
          <code>APP_USER</code> / <code>APP_PASSWORD</code> /{" "}
          <code>ANTHROPIC_API_KEY</code>, then bookmark{" "}
          <code>https://&lt;service&gt;.onrender.com</code>.
        </p>
      )}
      {publicUrl && !accessPermanent ? (
        <p className={styles.meta}>
          Dev/agent tunnel only (not for daily use):{" "}
          <a href={publicUrl} target="_blank" rel="noreferrer">
            {publicUrl}
          </a>
        </p>
      ) : null}

      <h3>Durable memory</h3>
      <p className={styles.hint}>
        Progress is saved on disk (profile, guidelines, assets, corpus, uploads,
        drafts). Download a backup before switching machines or using Render Free
        (ephemeral disk). Restore anytime to bring everything back.
      </p>
      {durable ? (
        <p className={styles.meta}>
          Data: <code>{durable.dataDir}</code> · Apps:{" "}
          <code>{durable.applicationsDir}</code> · {durable.uploadCount} upload
          file(s) · {durable.applicationCount} application folder(s)
        </p>
      ) : null}
      <div className={styles.row}>
        <button
          type="button"
          className={styles.btn}
          disabled={busy}
          onClick={() => void downloadBackup()}
        >
          Download backup
        </button>
        <label className={styles.label} style={{ margin: 0 }}>
          Restore from backup
          <input
            className={styles.input}
            type="file"
            accept=".zip,application/zip"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void restoreBackup(file);
              e.target.value = "";
            }}
          />
        </label>
      </div>

      <h3>Writing guidelines (.md)</h3>
      <p className={styles.hint}>
        Resume and cover-letter voice/honesty rules injected into every Claude
        generate call. Add a Cover letter section here if you want dedicated
        letter guidance.
      </p>
      <label className={styles.label}>
        Upload markdown file
        <input
          className={styles.input}
          type="file"
          accept=".md,text/markdown,text/plain"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void uploadWritingSpecFile(file);
            e.target.value = "";
          }}
        />
      </label>
      <label className={styles.label}>
        Guidelines editor
        <textarea
          className={styles.textarea}
          rows={12}
          value={writingSpec}
          disabled={busy}
          onChange={(e) => setWritingSpec(e.target.value)}
        />
      </label>
      <div className={styles.row}>
        <button
          type="button"
          className={styles.btn}
          disabled={busy || writingSpec.trim().length < 20}
          onClick={() => void saveWritingSpec()}
        >
          Save guidelines
        </button>
      </div>

      <h3>Resume PDFs → components + context + format</h3>
      <p className={styles.hint}>
        Select multiple PDFs at once. Each upload merges recyclable assets,
        appends experience corpus text, and sets the latest PDF as the format
        guide for export (fonts, sizes, spacing). After a deploy, use
        “Re-capture layout” if spacing still looks off versus your source PDF.
        Compose later runs an agent that only keeps components at ≥80% fit (or
        authors grounded ones when none qualify).
      </p>
      <div className={styles.row}>
        <button
          type="button"
          className={`${styles.btn} ${styles.btnGhost}`}
          disabled={busy || !anthropicConfigured}
          onClick={() => void recaptureLayout()}
        >
          Re-capture layout from last upload
        </button>
      </div>
      <label className={styles.checkLabel}>
        <input
          type="checkbox"
          checked={replaceLibrary}
          disabled={busy}
          onChange={(e) => setReplaceLibrary(e.target.checked)}
        />
        Replace library + reset experience corpus (first file only if uploading many)
      </label>
      <label className={styles.label}>
        Upload resume PDF(s)
        <input
          className={styles.input}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          disabled={busy}
          onChange={(e) => {
            const files = e.target.files;
            if (files?.length) void uploadResumePdfs(files);
            e.target.value = "";
          }}
        />
      </label>

      {corpus && corpus.sources.length > 0 ? (
        <>
          <h3>Experience corpus sources</h3>
          <ul className={styles.uploadList}>
            {corpus.sources.slice(0, 12).map((s) => (
              <li key={s.id}>
                <strong>{s.filename}</strong>
                {` · ${s.chars} chars`}
                <span className={styles.meta}>
                  {" "}
                  · {new Date(s.savedAt).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <h3>Recent uploads</h3>
      {uploads.length === 0 ? (
        <p className={styles.hint}>No uploads yet — add resumes to build your library.</p>
      ) : (
        <ul className={styles.uploadList}>
          {uploads.slice(0, 12).map((u) => (
            <li key={u.id}>
              <strong>{u.kind}</strong> · {u.filename}
              {u.textChars ? ` · ${u.textChars} chars` : ""}
              {u.note ? ` · ${u.note}` : ""}
              <span className={styles.meta}>
                {" "}
                · {new Date(u.savedAt).toLocaleString()}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
