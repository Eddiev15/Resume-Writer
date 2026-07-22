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
    setLoaded(true);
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

  async function uploadResumePdf(file: File) {
    setBusy(true);
    onError(null);
    onWarning(null);
    onStatus(
      anthropicConfigured
        ? `Importing ${file.name} with Claude (can take a minute)…`
        : "Need ANTHROPIC_API_KEY to import resume structure…",
    );
    try {
      const form = new FormData();
      form.set("file", file);
      form.set("replaceLibrary", replaceLibrary ? "true" : "false");
      const res = await fetch("/api/library/resume", {
        method: "POST",
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Resume import failed");
      await refresh();
      onStatus(
        `Imported ${file.name}: ${data.counts?.bullets ?? 0} bullets across ${data.counts?.roles ?? 0} roles (${data.extractedChars} chars extracted).`,
      );
      if (!anthropicConfigured) {
        onWarning("Set ANTHROPIC_API_KEY for structured imports.");
      }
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
        Upload resume PDFs for content context and markdown writing guidelines.
        Claude turns PDFs into modular assets used when generating tailored
        versions.
      </p>

      {!loaded ? (
        <p className={styles.status}>Loading library…</p>
      ) : (
        <p className={styles.meta}>
          Profile: <strong>{profileName || "—"}</strong>
          {counts
            ? ` · ${counts.roles} roles · ${counts.bullets} bullets · ${counts.summaries} summaries · ${counts.skills} skill groups`
            : null}
          {anthropicConfigured ? " · Claude ready" : " · Claude key missing"}
        </p>
      )}

      <h3>Writing guidelines (.md)</h3>
      <p className={styles.hint}>
        These instructions are injected into every Claude generate call.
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

      <h3>Resume PDFs</h3>
      <p className={styles.hint}>
        Upload one or more prior resumes. Text is extracted and Claude merges
        roles/bullets/skills into your library. Original PDFs are stored under{" "}
        <code>data/uploads/</code>.
      </p>
      <label className={styles.checkLabel}>
        <input
          type="checkbox"
          checked={replaceLibrary}
          disabled={busy}
          onChange={(e) => setReplaceLibrary(e.target.checked)}
        />
        Replace existing library assets instead of merging
      </label>
      <label className={styles.label}>
        Upload resume PDF
        <input
          className={styles.input}
          type="file"
          accept="application/pdf,.pdf"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void uploadResumePdf(file);
            e.target.value = "";
          }}
        />
      </label>

      <h3>Recent uploads</h3>
      {uploads.length === 0 ? (
        <p className={styles.hint}>No uploads yet.</p>
      ) : (
        <ul className={styles.uploadList}>
          {uploads.slice(0, 12).map((u) => (
            <li key={u.id}>
              <strong>{u.kind}</strong> · {u.filename}
              {u.textChars ? ` · ${u.textChars} chars` : ""}
              {u.note ? ` · ${u.note}` : ""}
              <span className={styles.meta}> · {new Date(u.savedAt).toLocaleString()}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
