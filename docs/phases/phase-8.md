# Phase 8 — README and documentation

**Goal:** someone opening the GitHub repo understands in two minutes what SecureScan does, how it
is secured, and how to try it.

Read `CLAUDE.md` first and follow its rules. Build only this phase.

## Build

1. **`README.md`**
   - One sentence on what SecureScan is, the live link, and the demo viewer login.
   - 2–3 screenshots (take them with Playwright from the running app; save in `docs/images/`).
   - Features in short bullets.
   - The architecture as a Mermaid diagram: browser → Cloud Run (Vue files + NestJS API + SSRF
     guard) → Neon PostgreSQL, Secret Manager, outside websites, private networks blocked.
   - Tech stack.
   - How to run it locally (the exact commands).
   - **Security** section (below).
   - A short note: "Built with Claude Code as an assistant; every phase was reviewed by me.
     The phase notes are in `docs/phases/`."

2. **Security section**: one row per threat:

   | Threat | Where it could happen | How SecureScan stops it |
   | --- | --- | --- |
   | SSRF | The scanner fetching URLs | … |
   | XSS | Showing scanned headers and package names | … |
   | CSRF | Every form | … |
   | Session theft | Login | … |
   | IDOR | `/scans/:id`, `/audits/:id` | … |
   | Brute force | Login | … |
   | Open redirect | `/login?redirect=` | … |
   | Malicious upload | npm audit upload | … |
   | Leaked secrets | Code and deploy | … |

   Fill each cell with what the code really does, and link each row to the file that does it.

3. **`docs/phases/summary.md`**: one paragraph per phase on what was built, with links to the
   phase review files.

## Done when

- [ ] The README renders correctly on GitHub (check the Mermaid diagram and images)
- [ ] Every link in the security table points to a real file
- [ ] `docs/phases/phase-8-review.md` written; one local commit; nothing pushed

When done, stop and write: "Phase 8 is ready for review. The project is complete."
