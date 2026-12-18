---
type: walkthrough
repo: {owner/repo}
commit: {sha}
date: {YYYY-MM-DD}
repo_type: [{product-ui | server | library | agent-built | commercial}]
card: {hub dir name}/{slug}.md
clone: {clone path}
---

# Walkthrough: {owner/repo}

{diagram: mermaid → a ```mermaid block here; excalidraw-obsidian → ![[{date}-walkthrough-{slug}.excalidraw]]}

<!--
Fixed structure: 5 parts, sections 0 to 39, numbered without gaps.
Headings and the labels below are written in the hub language; see "Labels" in SKILL.md.
(core) sections always get content. (module: type) sections get content only when the repo has that type;
otherwise keep the heading and write exactly one line: "Not applicable: {reason}."
Sections 1 to 38 open with one bold conclusion sentence. Sections 0 and 39 have no bold line.
Sections 19 to 28 use four paragraphs: "What exists.", "How.", "Why.", "Harness."
Delete these comments when writing.
-->

## Part I. Product

### 0. Summary
<!-- (core) 3 neutral sentences + facts table + limits of this analysis -->

| Stars | Forks | Version | License | Languages | Main maintainers |
|---|---|---|---|---|---|

### 1. Overview
<!-- (core) problem, users, scope, status -->

### 2. Glossary
<!-- (core) the repo's own vocabulary, 8 to 15 terms -->

| Term | Meaning in this repo |
|---|---|

### 3. Features
<!-- (core) group / feature / status table + the 2 or 3 features that carry the value -->

### 4. UI/UX
<!-- (module: product-ui) screen structure, navigation, design system, interaction principles with reasons, accessibility, how UI quality is checked -->

### 5. Branding
<!-- (module: product-ui) name, logo, icons per channel, colour, type, voice, trademark policy, marketing surfaces -->

### 6. Platforms
<!-- (module: product-ui) which platforms, shared parts, per-platform parts, rules that keep them in sync -->

### 7. AI in the product
<!-- (module: product-ui, agent-built) where models are called, which models, how prompts are written and tested -->

## Part II. Technology

### 8. Architecture
<!-- (core) mermaid with sourced arrows only; boundaries; design principles -->

### 9. Components
<!-- (core) one subsection 9.x per component: Role / Technology / Depends on / Key files -->

### 10. Main flow
<!-- (core) one concrete example, numbered steps, one cited sentence per step -->

### 11. Data and protocols
<!-- (module: server) schema, storage, migrations, compatibility between versions -->

### 12. Configuration model
<!-- (core) where settings live, who owns them, precedence -->

### 13. Security and trust model
<!-- (module: server) trust boundaries, auth, permissions, secrets, vulnerability reporting -->

### 14. Recovery and fault tolerance
<!-- (module: server) crash, lost connection, hung child process: what happens, how data is kept -->

### 15. Performance
<!-- (module: server, product-ui) budgets, benchmarks, how regressions are caught -->

### 16. Extensibility
<!-- (core) how third parties plug in, which APIs are stable -->

### 17. Migration and backward compatibility
<!-- (module: library, server) major changes, how data and APIs moved -->

### 18. Techniques and know-how
<!-- (core) table Technique / How the repo does it / Benefit -->

## Part III. How they build software

### 19. Monorepo and layout
What exists. How. Why. Harness.

### 20. Conventions and rules
<!-- (core) with a Convention / How it is checked table -->

### 21. Agent harness
<!-- (module: agent-built) if none: "Not applicable: the repo has no agent configuration." -->

### 22. Testing
<!-- (core) -->

### 23. Dev infrastructure
<!-- (core) -->

### 24. Development and release process
<!-- (core) from idea to release, numbered steps -->

### 25. Contributors and community
<!-- (core) -->

### 26. Feature and docs management
<!-- (core) -->

### 27. Dependencies and supply chain
<!-- (core) -->

### 28. Team organisation
<!-- (core) who owns what, roles, who merges -->

## Part IV. Operations and business

### 29. Distribution, updates, observability
<!-- (core) -->

### 30. Telemetry and privacy
<!-- (module: product-ui, server) -->

### 31. History and pace
<!-- (core) milestones, commits per month, main contributors, share of commits by the top 1 and top 3 -->

### 32. Problems users hit
<!-- (core) common issue labels, most-reacted issues, recurring themes -->

### 33. Direction
<!-- (core) experimental features, most-discussed ideas, recent shifts -->

### 34. Business
<!-- (module: commercial) who is behind it, revenue model, license, comparison table sourced per column -->

### 35. Cost
<!-- (module: commercial, server) what users pay, what infrastructure costs -->

## Part V. Conclusion

### 36. Assessment
<!-- (core) strengths, limits, maturity, fits when / does not fit when -->

### 37. Reusability
<!-- (core) which parts can be taken out, conditions, license -->

### 38. Code reading path
<!-- (core) 10 to 15 files in order, each answers one question -->

| Order | File | Read to understand |
|---|---|---|

### 39. Owner notes
<!-- (core) at most 5 lines, the only section with the requester's own view -->

## Appendix A. Key files

| File | Role | Risk when changing |
|---|---|---|

## Appendix B. Open questions

| Question | What was tried |
|---|---|

## Appendix C. Sources

Paths are relative to the repo root at commit `{sha}`. Web and API sources fetched on {date}.

[^id]: `path/to/file.ts:12-30`
