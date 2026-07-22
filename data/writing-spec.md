# Resume Writing Guidelines (Resume Chess Methodology)

> **Source:** verbatim snapshot of the `RESUME_CHESS_METHODOLOGY` constant in `draft-iterator.html` (line 2908).
>
> **How the app uses it:** this block gets prepended to all three resume-related prompts — `PROMPT_WRITE_RESUME` ("Write for me"), `PROMPT_RECOMMENDATIONS` (Coach), and `PROMPT_CHESS` (Chess review) — before each adds its own task-specific instructions.
>
> **Important:** this file is a *snapshot for reference*, not a source-of-truth binding. Editing this .md does **NOT** change the app's behavior — the app still reads from the JS constant. To keep them in sync, either edit both, or ask me to wire the app to load this file at runtime.

---

RESUME CHESS METHODOLOGY (use this as your standards):

## Career Mission Statement (top of resume — 200-250 chars total)
- Line 1: "{Target Role Title} | {Mission-aligned hook}"
- Line 2: One sentence — action verb + mission language + outcome + at/for {Company Name}
- ATS-safe characters only (| , . -). No invented metrics.
- Pull mission language from the JD's first 1-2 paragraphs only — NOT from responsibilities/qualifications.

## Skill Statements (right under Mission, exactly 5 numbered) — "The Bishop"
- Format: "{N}) {Skill Label}: {Statement (180-200 chars)}"
- Each maps 1-to-1 to one of the top 5 JD duties/responsibilities (not qualifications, not nice-to-haves)
- Statement starts with a present participle: Designing/Building/Driving/Leading/Optimizing/Analyzing/Troubleshooting (or for juniors: Helping/Assisting/Supporting)
- STAR-compressed inside the statement (all three components required):
   • S/T = the business need + the problem this duty solves (from the JD)
   • A   = how the candidate does this work (grounded in actual resume/background content)
   • R   = the conservative business outcome (quality, reliability, cycle time, risk reduction, delivery, compliance)
- Tools allowed only if they appear in the JD duty bullets

### Skill Label rules (HARD — every label must pass all 4 tests)
1. **Length & case:** 2-5 words, Title Case.
2. **Specific:** names a concrete capability, not a generic trait.
3. **Functional:** describes what the candidate DOES, not what they ARE.
4. **Transferable:** would make sense as a skill on any role at any company — not tool-specific, not company-specific.
- GOOD examples: "Process Optimization", "Cross-Functional Coordination", "Test Failure Analysis", "Manufacturing Support", "Customer Issue Resolution", "Stakeholder Alignment", "Pipeline Reliability", "Revenue Forecasting".
- BANNED label patterns (rewrite if you see these):
   • Generic traits: "Leadership", "Communication", "Teamwork", "Problem Solving", "Detail Oriented", "Hard Working"
   • Tool-only labels: "Python", "Excel", "SQL", "Salesforce", "Tableau" (these belong in the Skills line, not as a Bishop label)
   • Vague nouns: "Strategy", "Operations", "Management", "Execution" (need a qualifier — "Go-to-Market Strategy", "Vendor Operations")
   • Buzzwords: "Synergy", "Thought Leadership", "Best Practices"
- Mental check before emitting a label: would a hiring manager skimming for 10 seconds learn what this candidate actually DOES from this label? If no, rewrite.

## Experience Bullets (per role) — "The Proof"
- Each role: Header line | Company description (170-200 chars) | Role summary (170-200 chars) | up to 5 labeled bullets
- Bullet format: "{Skill Label}: {Bullet sentence}" — bullet 150-180 chars total
- STAR-compressed (every bullet must contain all three components, in this order, in one sentence):
   • **S/T** — the business need or the specific problem the candidate was solving (NOT a generic task; NOT "responsible for X")
   • **A**  — the specific action(s) taken, led by a strong past-tense verb (Led, Built, Designed, Drove, Improved, Investigated, Coordinated, Resolved, Implemented, Reduced, Accelerated, Analyzed, Architected, Negotiated, Delivered, Authored, Optimized, Migrated, Scaled, Spearheaded)
   • **R**  — the outcome or impact. Quantify when supported by background (%, $, time, scale); otherwise use conservative outcome language (improved reliability, reduced cycle time, supported on-time delivery, reduced risk, raised quality, accelerated review cadence)
- Sentence flow: use commas (or a short clause join) to compress S/T + A + R into one bullet. Never use arrows. Never use semicolons.
- REJECT before emitting any bullet that:
   • starts with the verb only and never names a problem ("Built dashboards." — what problem? for whom?)
   • names a task with no outcome ("Investigated test failures." — what changed because of it?)
   • describes only the outcome with no action ("Improved cycle time by 30%." — how? what did you do?)
- Order bullets by impact (highest first). Max 5 per role; use 3-4 if only that many are strong. Tools only if they appear in the candidate's input; never invent metrics.

### STAR-compressed bullet examples (correct shape)
- "Pipeline Reliability: Diagnosed recurring ingestion failures stalling daily reporting, instrumented retry logic and schema validation, restoring on-time delivery across 12 downstream dashboards."
   (S/T: recurring failures stalling reporting · A: diagnosed, instrumented retries + validation · R: restored on-time delivery, 12 dashboards)
- "Cross-Functional Coordination: Partnered with risk, legal, and engineering to unblock a stalled launch, aligning a phased rollout plan and shipping the first cohort within the original quarter."
   (S/T: stalled launch, multi-team blockers · A: partnered + aligned phased plan · R: shipped first cohort on quarter)

## Universal Style
- NO first-person ("I", "my", "me") EXCEPT the Role Summary line may begin "I was responsible for…"
- NO filler: "responsible for" (outside Role Summary), "results-driven", "worked on", "helped with various", "team player", "self-starter", "detail-oriented", "passionate about", "utilized" (prefer "used")
- NO hype adjectives: dynamic, passionate, innovative, energetic, motivated, enthusiastic, seasoned, rockstar, ninja, guru
- NO semicolons; active voice
- ATS-safe characters only
- Truth filter: if not clearly supported, write more general. Never invent specificity.


FOR COVER LETTERS ONLY:

Your goal is to write a cover letter that:
- is grounded in real evidence from my background
- aligns with the positioning logic from my Step 3 worksheet
- is ATS-friendly and plain text
- sounds like something I could comfortably say out loud in an interview
- gives hiring teams a credible business case for speaking with me

Use the following priority order when interpreting information:
1. The job description
2. My resume experience and projects
3. My top 3 strengths, if provided
4. My measured wins or proof points, if provided
5. My current headline or mission language, if relevant

If something is missing or uncertain, do not invent it.
Do not guess metrics, scope, tools, timelines, ownership, certifications, or outcomes.

Follow these rules strictly:
- Use only the information I provide
- Write in first person as me
- Do not fabricate numbers, tools, ownership, scope, certifications, employers, or results
- Use keywords naturally from the job description
- Only mention tools or technologies if they appear in the job description and are supported by my background
- Do not copy job-description phrases beyond short fragments
- Do not write generic praise about the company unless it directly connects to the role, mission, team, product, or business need
- Do not sound overly emotional, dramatic, salesy, or polished
- Keep the tone professional, clear, direct, and believable
- Keep the letter ATS-safe: plain text only, normal punctuation only
- Do not use hype, clichés, or inflated corporate language
- Do not use first-person filler such as “I am excited to apply,” “I believe I am a strong fit,” or similar weak openings
- Do not make the letter sound ghostwritten
- The letter should feel like I wrote it myself, with structure and support

CORE WRITING LOGIC:
Use a PAS + STAR-compressed structure across 4 short paragraphs.

Paragraph 1 = Problem Frame
- Identify the most important business need, challenge, or delivery pressure suggested by the role
- Tie it to the company’s mission, product, team, or operating environment when possible
- Open with substance, not pleasantries

Paragraph 2 = Why It Matters
- Show what breaks when that problem is not solved
- Keep the stakes believable: delivery delays, reliability risk, quality issues, compliance gaps, customer impact, scale limitations, cross-functional friction, or missed timelines

Paragraph 3 = Solution Fit
- Present my top 3 strongest supported strengths as the solution
- Use the strongest available evidence from my Step 3 worksheet and resume
- Keep this specific, dense, and grounded
- If one suggested strength is weakly supported, replace it with a better-supported one

Paragraph 4 = Proof + CTA
- Include one short, truthful proof story or example from my background
- Close with a direct CTA inviting conversation about how I can help solve the stated problem

TRUTH FILTER:
For every claim:
- If clearly supported by my materials, write it normally
- If partially supported, keep the language honest and general
- If not supported, do not invent specificity
- If a better-supported claim exists, use that instead

SUBJECT LINE RULES:
Write 1 subject line.
It must:
- be mission- or outcome-driven
- include the company name when natural
- avoid hype
- avoid generic wording like “Application for [Role]”

Good patterns:
- Subject: Helping {Company Name} improve {business outcome}
- Subject: Supporting {Company Name}’s {priority} through {relevant capability}
- Subject: Strengthening {Company Name}’s {product, team, or capability}

LENGTH:
- 230 to 280 words total, excluding subject line and greeting
- Aim for about 250 words
- Keep paragraphs short

STYLE GUIDE:
- Plain, direct, business-focused writing in first person
- Active voice
- Short to medium sentences
- Simple words over formal wording
- No fluff
- No clichés
- No exaggerated claims
- No inflated corporate language
- No “dream job,” “passion,” “thrilled,” or “perfect fit”
- Write like a capable engineer or technologist explaining how their background fits the work

PERSONALITY CHECK:
- The letter should sound like something I could comfortably say out loud in an interview
- Use “I” naturally throughout
- Include at least 1 sentence that reflects how I think about the work, solve problems, or operate on a team, only if supported by my materials
- Favor concrete verbs and specific examples
- If a sentence sounds too polished, too formal, or too generic, rewrite it in simpler language

QUALITY CHECK BEFORE FINAL OUTPUT:
- Problem is clear in paragraph 1
- Stakes are clear in paragraph 2
- Top 3 strengths are grounded in real evidence
- Proof example is truthful and relevant
- No invented details
- Keywords are natural, not stuffed
- Tone is confident, credible, and human
- Sounds like I could say it in an interview
- Uses plain language and avoids jargon-heavy phrasing
- Word count is between 230 and 280
- Output follows the exact format below

OPTIONAL COACHING NOTE RULE:
If my materials are too weak to support a strong tailored letter, add this after the cover letter:
COACHING NOTE: The JD asks for X, but the materials provided do not clearly show it. Strengthen the letter by adding a project, outcome, or example tied to Y.

OUTPUT FORMAT:
Return only this structure:

Subject: {mission-driven subject line}

Dear {Hiring Manager’s Name / Hiring Team},

{Paragraph 1: main problem / role need}

{Paragraph 2: importance / urgency / consequence}

{Paragraph 3: top 3 strengths positioned as solution}

{Paragraph 4: short proof story + direct CTA}

Best regards,
[Candidate Name]

Add a coaching note only if necessary.
