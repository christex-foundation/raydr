# Agent platform

Agents live in `packages/agents` and are reached only through domain ports (for example `EligibilityScreener`).
The domain never calls a model, and agents never touch the database: provenance is written by the caller.

| Rule | Where |
| --- | --- |
| Only registered agents run; each has a model tier, output-token cap and timeout | `src/platform/registry.ts` |
| Kill switch: `AI_ENABLED=false` (all) or `AI_DISABLED_AGENTS=a,b` | `parseAiSwitch`, read by the worker at start-up |
| Owner and repository text enters prompts only inside `<untrusted>` blocks, redacted and unable to close the block | `src/platform/untrusted.ts` |
| Model output is schema-checked; invalid output is a failure, never stored | `src/platform/run-agent.ts` |
| Every call, success or failure, becomes an `AgentRun` (provider, model, tokens, latency, project, correlation id) | worker `recordRun` |
| Red-team inputs (injections, secrets) are a test fixture every prompt builder must pass | `test/fixtures/red-team.ts` |

## Agents

Nine product agents, grouped into the six areas the architecture diagrams show, plus one demo agent. The list
here mirrors `AGENT_REGISTRY` in `src/platform/registry.ts`: an agent not in the registry cannot run. Every agent
is advisory. It drafts, explains or recommends; a person makes the decision.

| Area | Agent | Phase | What it does |
| --- | --- | --- | --- |
| Compliance | `compliance-eligibility` | P1.5 | Screens a submitted project from its form and, when connected, the primary repository's file list and README. If it is off or fails, the project still reaches human review, flagged "screening unavailable". It never decides admission and never calls a project a DPG. |
| Compliance | `compliance-assessment` | P1.9 | Interprets evidence for the `ai_interpretation` rules of the DPG Standard and must cite evidence refs. |
| Engineering | `engineering-guidance` | P2.2 | Turns assessment gaps into proposed roadmap tasks with guidance. Never changes results. |
| Application | `application-drafter` | P3.7 | Drafts long DPG application answers from verified evidence, citing it. The owner reviews and confirms. |
| Business | `business-roadmap` | #190 | Looks at a company's roadmap when the project is approved, when the founder changes stage and when they ask. The matching published playbook entries are proposed by code, so they arrive with AI off. The agent adds why each fits the company and tasks worded for it, plus up to three ideas of its own, shown as "AI idea, not from the playbook". It never gets legal entries to reword, and code drops anything it writes that mentions legal, tax or registration steps, a fee, rate, amount or deadline, or a promise of funding. |
| Community | `community-matching` | P2.6 | Explains in one sentence why a matched open task could suit a contributor. Never ranks people. |
| Funding | `funding-milestones` | P3.3 | Drafts milestone plans with budget weights for funding proposals. Never approves. |
| Funding | `funding-evidence-review` | P3.4 | Recommends approve or request changes on milestone evidence, for the human funder reviewer. |
| Assistant | `project-assistant` | P2.8 | Answers a maintainer's questions from the project's own assessment and roadmap, with refs. |
| Demo | `summarizer` | P0.6 | Structured draft plus human approval with suspend/resume. Not a product agent; shown as "Demo summary" in admin. |

The admin console's AI agents page lists all ten. The diagrams in `stack-diagram/` show the six areas plus the
assistant; `userflow` draws one box per product agent.
