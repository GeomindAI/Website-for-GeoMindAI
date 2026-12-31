# Requests log

One commit per request. Each commit subject starts with the request ID, and the commit
message says how to undo it. To find a commit: `git log --grep REQ-002`.

| ID | Date | Request | Commit | How to undo |
|---|---|---|---|---|
| REQ-001 | 2026-12-22 | Remove claims that could not be verified, switch off the "Predict Region" tool that no longer worked, fix dead menu links | `0c3eecd` | `git revert 0c3eecd`, then push |
| REQ-002 | 2026-12-22 | Bring the site up to date: new look, five services with the drill database health check first, founder bio with the P.Geo., AI setup for teams, Quebec map that runs without a database | subject starts with `REQ-002` | `git revert <that commit>`, then push |
| REQ-003 | 2026-12-22 | Correct the legal wording: GEOMINDAI is a business name registered in Ontario for a sole proprietorship, not a corporation (About, Privacy, footer) | subject starts with `REQ-003` | `git revert <that commit>`, then push |
| REQ-004 | 2026-12-24 | Shorter first screen on the front page, a proper phone layout on every page, a Quebec map that lets the page scroll on phones, "finished December 2026" | subject starts with `REQ-004` | `git revert <that commit>`, then push |
| REQ-005 | 2026-12-25 | Add the Google Search Console ownership file, so Google shows which searches and pages it knows | subject starts with `REQ-005` | `git revert <that commit>`, then push |
| REQ-006 | 2026-12-25 | Five articles on our own site (three new, two rewritten from ramihaider.me), training in person on the AI page, real change dates in the sitemap | subject starts with `REQ-006` | `git revert <that commit>`, then push |
| REQ-007 | 2026-12-26 | Search: many more articles, two calculators, a free core logging template, articles grouped by topic with "read next" links, article data for search engines, a feed | subjects start with `REQ-007` | `git revert <those commits>`, then push |
| REQ-008 | 2026-12-28 | Search: two free tools (drill hole database checker, QA/QC control chart maker), four articles (AI tools for geologists, AI core logging, digitizing old logs with AI, data verification under NI 43-101), a "Free tools" group on Insights, links to them from related pages | subjects start with `REQ-008` | `git revert <those commits>`, then push |
| REQ-009 | 2026-12-30 | Earth-science software: guides for people who use gINT, HoleBASE, OpenGround, Leapfrog and Oasis montaj (end of support, prices, alternatives, state requirements, free viewers), a page for geotechnical and environmental firms, long tables that read well on a phone. Second part, same day: four free tools that run in the browser (gINT file viewer, boring log generator, AGS to Excel, GRD file converter), a list of free geotechnical software and a page for geophysics contractors | subjects start with `REQ-009` | `git revert <those commits>`, then push |
| REQ-010 | 2026-12-30 | Four more free tools that run in the browser (LAS file viewer, OMF and DXF model viewer, 3D drill hole viewer, "what is this file" finder), a list of free geology software, links to them from older pages. Second part, same day: the gINT, AGS and grid tools were tried on real public files, and the mistakes that showed were repaired | subjects start with `REQ-010` | `git revert <those commits>`, then push |
| REQ-011 | 2026-12-30 | Removed an old, unused settings file from the repository. No page changes | subject starts with `REQ-011` | not needed |
