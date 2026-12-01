# ADR-006: AI provider architecture

**Status:** Proposed.

- **Current situation.**
  - One OpenAI-compatible call to Gemini in `scope-service.ts`.
  - Zod-validated output.
  - A rules fallback.
  - No logging or cost tracking.
- **Problem.**
  - Claude and Gemini need to coexist.
  - More capabilities are planned.
  - Spend and outcomes are invisible.
- **Options considered.**
  - Keep calls per feature.
  - An internal gateway module.
  - A hosted LLM gateway or proxy.
- **Evidence.** `automation-and-ai.md` §1.
- **Recommendation.**
  - An internal `src/server/ai` gateway, called by capability.
  - Per-capability model configuration and fallback.
  - Versioned prompts and Zod output schemas.
  - An `AiRequest` log with tokens and cost.
  - Rate and budget caps.
  - Evaluation sets.
  - Human approval of every consequential output.
  - Agents get explicit read-only tools by default.
- **Reason.**
  - Provider independence without another vendor.
  - It builds on the existing scoping design.
- **Trade-offs.** Each provider's API is adapted by hand: two adapters at first.
- **Cost.** Usage-based; made visible by `AiRequest`.
- **Security.**
  - No unrestricted database or payment access.
  - Context loaded only after a permission check.
  - Prompts for sensitive capabilities are not logged.
- **Migration.** Wrap the current calls first with no change in behaviour.
- **Reversal.** Switch providers by configuration. The rules fallback remains.
