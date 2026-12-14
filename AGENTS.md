# Repository guidance

For tasks that generate, edit, or review the Sembang user interface, web pages, user-facing copy, or code comments, use the project-installed antislop rules.

Read `antislop.md` first. Then load the matching skill from `.agents/skills/`:
- Always load `.agents/skills/antislop/SKILL.md` for UI, web, copy, or code-comment work.
- For interface and visual work, also load `.agents/skills/antislop-ui/SKILL.md`.
- For user-facing writing, also load `.agents/skills/antislop-copywriting/SKILL.md`.
- For accessibility and interaction work, also load `.agents/skills/antislop-human/SKILL.md`.
- For responsive/mobile work, also load `.agents/skills/antislop-layoutmobile/SKILL.md`.
- For code-comment cleanup, also load `.agents/skills/antislop-code/SKILL.md`.

Do not apply antislop to backend, data, infrastructure, or test-only tasks unless cleaning code comments. Follow the core skill's Two Usage Modes and mandatory Delivery Gate. The rules are a filter, not a design system; preserve Sembang's existing product direction and verify that every proposed change serves a real user need.

For repository architecture, dependency tracing, and change-impact work, start with [map/AGENTS.md](map/AGENTS.md); source code remains authoritative.

For any commit, push, branch or pull request on this repository from a BoxCompute sandbox — and whenever a GitHub tool reports missing auth — load `.agents/skills/boxcompute-github/SKILL.md` first. The GitHub App holds the token, not the sandbox: never ask the user for a PAT, SSH key or password, and never run `gh auth login`.
