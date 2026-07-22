import { readFile } from "fs/promises";
import { loadLayoutOverrideCss } from "./agent/layout";
import { loadProfile } from "./profile";
import { templatesPath } from "./paths";
import type { ApplicationDraft, Profile } from "./types";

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

async function loadTemplate(name: string): Promise<string> {
  return readFile(templatesPath(name), "utf8");
}

async function loadStyles(): Promise<string> {
  const [base, overrides] = await Promise.all([
    readFile(templatesPath("styles.css"), "utf8"),
    loadLayoutOverrideCss(),
  ]);
  if (!overrides.trim()) return base;
  return `${base}\n\n/* Active layout overrides from uploaded resume */\n${overrides}\n`;
}

function contactLine(profile: Profile): string {
  const parts = [
    profile.email,
    profile.phone,
    profile.location,
    ...profile.links.map((l) => `${l.label}: ${l.url}`),
  ].filter(Boolean);
  return parts.map(escapeHtml).join(" · ");
}

function renderSkillsHtml(draft: ApplicationDraft): string {
  if (draft.skills.skillItems && draft.skills.skillItems.length > 0) {
    return `<p class="skills-line">${escapeHtml(draft.skills.skillItems.join(" · "))}</p>`;
  }
  return draft.skills.text
    .split("\n")
    .filter(Boolean)
    .map((line) => `<p class="skills-line">${escapeHtml(line)}</p>`)
    .join("\n");
}

function renderExperienceHtml(draft: ApplicationDraft): string {
  return draft.experience
    .map((role) => {
      const bullets = role.bullets
        .map((b) => `<li>${escapeHtml(b.text)}</li>`)
        .join("\n");
      const loc = role.location ? ` · ${escapeHtml(role.location)}` : "";
      return `<section class="role">
  <div class="role-header">
    <div>
      <h3>${escapeHtml(role.title)}</h3>
      <p class="company">${escapeHtml(role.company)}${loc}</p>
    </div>
    <p class="dates">${escapeHtml(formatMonth(role.start))} – ${escapeHtml(formatMonth(role.end))}</p>
  </div>
  <ul class="bullets">
    ${bullets}
  </ul>
</section>`;
    })
    .join("\n");
}

function renderEducationHtml(profile: Profile): string {
  if (!profile.education.length) return "";
  const items = profile.education
    .map((edu) => {
      const field = edu.field ? `, ${escapeHtml(edu.field)}` : "";
      const years =
        edu.start || edu.end
          ? `<span class="dates">${escapeHtml(edu.start)}${
              edu.end ? ` – ${escapeHtml(edu.end)}` : ""
            }</span>`
          : "";
      const details = edu.details.length
        ? `<p class="muted">${escapeHtml(edu.details.join(" · "))}</p>`
        : "";
      return `<div class="edu-item">
  <div class="role-header">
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
  return `<section class="block">
  <h2>Education</h2>
  ${items}
</section>`;
}

function renderCertsHtml(profile: Profile): string {
  if (!profile.certifications.length) return "";
  const items = profile.certifications
    .map((c) => {
      const meta = [c.issuer, c.year].filter(Boolean).join(", ");
      return `<li><strong>${escapeHtml(c.name)}</strong>${
        meta ? ` — ${escapeHtml(meta)}` : ""
      }</li>`;
    })
    .join("\n");
  return `<section class="block">
  <h2>Certifications</h2>
  <ul class="certs">${items}</ul>
</section>`;
}

export async function renderResumeHtml(
  draft: ApplicationDraft,
  profile?: Profile,
): Promise<string> {
  const [template, styles, loadedProfile] = await Promise.all([
    loadTemplate("resume.html"),
    loadStyles(),
    profile ? Promise.resolve(profile) : loadProfile(),
  ]);

  return fill(template, {
    styles,
    fullName: escapeHtml(loadedProfile.fullName),
    contactLine: contactLine(loadedProfile),
    summary: escapeHtml(draft.summary.text),
    skillsHtml: renderSkillsHtml(draft),
    experienceHtml: renderExperienceHtml(draft),
    educationHtml: renderEducationHtml(loadedProfile),
    certificationsHtml: renderCertsHtml(loadedProfile),
    company: escapeHtml(draft.company),
    roleTitle: escapeHtml(draft.roleTitle),
  });
}

export async function renderCoverLetterHtml(
  draft: ApplicationDraft,
  profile?: Profile,
): Promise<string> {
  const [template, styles, loadedProfile] = await Promise.all([
    loadTemplate("cover-letter.html"),
    loadStyles(),
    profile ? Promise.resolve(profile) : loadProfile(),
  ]);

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
