import { readFile } from "fs/promises";
import {
  buildOverrideCss,
  loadActiveLayout,
  loadLayoutOverrideCss,
  loadResumeTemplate,
  type LayoutSpec,
} from "./agent/layout";
import { loadProfile } from "./profile";
import { templatesPath } from "./paths";
import type { ApplicationDraft, Profile, SkillStatement } from "./types";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatMonth(value: string): string {
  if (!value) return "";
  if (/^\d{4}-\d{2}$/.test(value)) {
    const [y, m] = value.split("-");
    const months = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ];
    return `${months[Number(m) - 1]} ${y}`;
  }
  return value;
}

function fill(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => vars[key] ?? "");
}

async function loadFallbackTemplate(name: string): Promise<string> {
  return readFile(templatesPath(name), "utf8");
}

async function loadStyles(layout: LayoutSpec | null): Promise<string> {
  if (layout) {
    // Always rebuild from tokens so font remaps / spacing fixes apply without re-capture.
    return buildOverrideCss({ ...layout, overrideCss: "" });
  }
  const overrides = await loadLayoutOverrideCss();
  if (overrides.trim()) return overrides;
  return readFile(templatesPath("styles.css"), "utf8");
}

/** Stelvio-style contact separators. */
function contactLine(profile: Profile): string {
  const parts = [
    profile.email,
    profile.phone,
    ...profile.links.map((l) =>
      l.label.toLowerCase().includes("linkedin")
        ? l.url.replace(/^https?:\/\//, "")
        : `${l.label}: ${l.url}`,
    ),
    profile.location,
  ].filter(Boolean);
  return parts.map(escapeHtml).join(" | ");
}

function parseSkillStatements(draft: ApplicationDraft): SkillStatement[] {
  if (draft.skills.skillStatements?.length) {
    return draft.skills.skillStatements;
  }
  const lines = draft.skills.text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const parsed: SkillStatement[] = [];
  for (const line of lines) {
    const m = line.match(/^(\d+)\)\s*([^:]+):\s*(.+)$/);
    if (m) {
      parsed.push({
        n: Number(m[1]),
        label: m[2]!.trim(),
        statement: m[3]!.trim(),
      });
    }
  }
  return parsed;
}

function renderMissionHtml(draft: ApplicationDraft): string {
  const line1 =
    draft.summary.missionLine1?.trim() ||
    draft.summary.text.split("\n")[0]?.trim() ||
    "";
  const line2 =
    draft.summary.missionLine2?.trim() ||
    draft.summary.text.split("\n").slice(1).join(" ").trim() ||
    "";
  if (!line1 && !line2) {
    return `<p class="mission-line">${escapeHtml(draft.summary.text)}</p>`;
  }
  return [
    line1 ? `<p class="mission-line mission-line-1">${escapeHtml(line1)}</p>` : "",
    line2 ? `<p class="mission-line mission-line-2">${escapeHtml(line2)}</p>` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function renderSkillsHtml(draft: ApplicationDraft): string {
  const statements = parseSkillStatements(draft);
  if (statements.length > 0) {
    return `<ol class="skill-statements">
${statements
  .map(
    (s) =>
      `  <li><span class="skill-label">${escapeHtml(s.label)}</span>: ${escapeHtml(s.statement)}</li>`,
  )
  .join("\n")}
</ol>`;
  }

  const items =
    draft.skills.skillItems && draft.skills.skillItems.length > 0
      ? draft.skills.skillItems
      : draft.skills.text
          .split(/\n|·|,/)
          .map((s) => s.replace(/^[^:]+:\s*/, "").trim())
          .filter(Boolean);

  if (items.length === 0) {
    return `<p class="skills-line">${escapeHtml(draft.skills.text)}</p>`;
  }

  return `<ul class="skills">
${items.map((item) => `  <li>${escapeHtml(item)}</li>`).join("\n")}
</ul>`;
}

function renderExperienceHtml(draft: ApplicationDraft): string {
  return draft.experience
    .filter((role) => role.bullets.length > 0)
    .map((role) => {
      const loc = role.location ? `, ${escapeHtml(role.location)}` : "";
      const headerLeft = `${escapeHtml(role.title)} @ ${escapeHtml(role.company)}${loc}`;
      const bullets = role.bullets
        .map((b) => {
          const label = b.label?.trim();
          const body = b.text.replace(
            label ? new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:\\s*`, "i") : /^$/,
            "",
          );
          if (label) {
            return `<li><span class="bullet-label">${escapeHtml(label)}</span>: ${escapeHtml(body.trim() || b.text)}</li>`;
          }
          return `<li>${escapeHtml(b.text)}</li>`;
        })
        .join("\n");

      const companyDesc = role.companyDescription?.trim()
        ? `<p class="company-description">${escapeHtml(role.companyDescription.trim())}</p>`
        : "";
      const roleSummary = role.roleSummary?.trim()
        ? `<p class="role-summary">${escapeHtml(role.roleSummary.trim())}</p>`
        : "";

      return `<section class="role job">
  <div class="role-header job-header">
    <h3 class="job-title">${headerLeft}</h3>
    <p class="dates job-meta">${escapeHtml(formatMonth(role.start))} – ${escapeHtml(formatMonth(role.end))}</p>
  </div>
  ${companyDesc}
  ${roleSummary}
  <ul class="bullets">
    ${bullets}
  </ul>
</section>`;
    })
    .join("\n");
}

function renderEducationItems(profile: Profile): string {
  return profile.education
    .map((edu) => {
      const field = edu.field ? `, ${escapeHtml(edu.field)}` : "";
      const years =
        edu.start || edu.end
          ? `<span class="dates job-meta">${escapeHtml(edu.start)}${
              edu.end ? ` – ${escapeHtml(edu.end)}` : ""
            }</span>`
          : "";
      const details = edu.details.length
        ? `<p class="muted">${escapeHtml(edu.details.join(" · "))}</p>`
        : "";
      return `<div class="edu-item role job">
  <div class="role-header job-header">
    <div>
      <h3>${escapeHtml(edu.school)}</h3>
      <p class="company">${escapeHtml(edu.degree)}${field}</p>
    </div>
    ${years}
  </div>
  ${details}
</div>`;
    })
    .join("\n");
}

function renderEducationHtml(profile: Profile, bare: boolean): string {
  if (!profile.education.length) return "";
  const items = renderEducationItems(profile);
  if (bare) return items;
  return `<section class="block">
  <h2>Education</h2>
  ${items}
</section>`;
}

function renderCertsHtml(profile: Profile, bare: boolean): string {
  if (!profile.certifications.length) return "";
  const items = profile.certifications
    .map((c) => {
      const meta = [c.issuer, c.year].filter(Boolean).join(", ");
      return `<li><strong>${escapeHtml(c.name)}</strong>${
        meta ? ` — ${escapeHtml(meta)}` : ""
      }</li>`;
    })
    .join("\n");
  if (bare) return `<ul class="certs">${items}</ul>`;
  return `<section class="block">
  <h2>Certifications</h2>
  <ul class="certs">${items}</ul>
</section>`;
}

function templateHasSectionHeading(
  template: string,
  heading: string,
  placeholder: string,
): boolean {
  const re = new RegExp(
    `<h2[^>]*>\\s*${heading}\\s*<\\/h2>[\\s\\S]{0,160}${placeholder.replace(/[{}]/g, "\\$&")}`,
    "i",
  );
  return re.test(template);
}

function orderSections(
  template: string,
  order: string[] | undefined,
): string {
  if (!order?.length) return template;
  return template;
}

export async function renderResumeHtml(
  draft: ApplicationDraft,
  profile?: Profile,
): Promise<string> {
  const [capturedTemplate, layout, loadedProfile] = await Promise.all([
    loadResumeTemplate(),
    loadActiveLayout(),
    profile ? Promise.resolve(profile) : loadProfile(),
  ]);

  const template = orderSections(
    capturedTemplate || (await loadFallbackTemplate("resume.html")),
    layout?.sectionOrder,
  );
  const styles = await loadStyles(layout);
  const educationBare = templateHasSectionHeading(
    template,
    "Education",
    "{{educationHtml}}",
  );
  const certsBare = templateHasSectionHeading(
    template,
    "Certifications",
    "{{certificationsHtml}}",
  );

  // Mission is injected as HTML (two lines). Avoid double-wrapping if template has <p>.
  const missionHtml = renderMissionHtml(draft);

  return fill(template, {
    styles,
    fullName: escapeHtml(loadedProfile.fullName),
    contactLine: contactLine(loadedProfile),
    summary: missionHtml,
    skillsHtml: renderSkillsHtml(draft),
    experienceHtml: renderExperienceHtml(draft),
    educationHtml: renderEducationHtml(loadedProfile, educationBare),
    certificationsHtml: renderCertsHtml(loadedProfile, certsBare),
    company: escapeHtml(draft.company),
    roleTitle: escapeHtml(draft.roleTitle),
  });
}

export async function renderCoverLetterHtml(
  draft: ApplicationDraft,
  profile?: Profile,
): Promise<string> {
  const [template, layout, loadedProfile] = await Promise.all([
    loadFallbackTemplate("cover-letter.html"),
    loadActiveLayout(),
    profile ? Promise.resolve(profile) : loadProfile(),
  ]);
  const styles = await loadStyles(layout);

  const today = new Date().toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  const paragraphs = [
    draft.coverLetter.opener.text,
    ...draft.coverLetter.proof.map((p) => p.text),
    draft.coverLetter.closer.text,
  ]
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p)}</p>`)
    .join("\n");

  return fill(template, {
    styles,
    fullName: escapeHtml(loadedProfile.fullName),
    contactLine: contactLine(loadedProfile),
    date: escapeHtml(today),
    company: escapeHtml(draft.company || "Hiring Team"),
    roleTitle: escapeHtml(draft.roleTitle || "the open role"),
    bodyHtml: paragraphs,
  });
}
