## ClickToClassify — Overview (Shareable)

### Executive Summary
ClickToClassify is a secure, production-grade workflow that enriches, verifies, and classifies professionals listed in Google Sheets. It integrates n8n, Perplexity/OpenAI, and Wikidata with SQLite-backed caching, audit logging, and a Google Apps Script UI for one-click processing and human-in-the-loop review.

### What It Does
- Classifies each person into Team and Hierarchy with confidence scores and reasoning.
- Verifies companies via Wikidata; reduces confidence on mismatch.
- Caches results for 7 days; respects Force Refresh.
- Protects integrity with HMAC-signed requests, timestamp freshness (<=2 min), and nonce replay prevention.
- Logs to SQLite and exports rolling metrics.

### Why It’s Different
- Security-first: HMAC signatures, replay protection, idempotent writes.
- Cost/latency control: caching, 1 req/sec rate limiting, per-item retries (exponential backoff).
- Human-in-the-loop: “Needs Review” classification with confirm webhook.

### Architecture
```mermaid
flowchart LR
  A[Google Sheets] --> B[Apps Script Sidebar]
  B -->|Signed JSON| C[n8n Orchestrator]
  C --> D[n8n Classifier]
  D --> E[Perplexity API]
  D --> F[Wikipedia/Wikidata]
  C --> G[SQLite Cache + Audit]
  C --> H[Google Sheets Writeback]
```

### How To Use (Demo)
1) Open the Sheet → ClickToClassify → Open Sidebar.
2) Select up to 20 rows, optionally check “Force Refresh”, click “Process Selected Rows”.
3) For rows marked “Needs Review”, click “Confirm Classification” in the sidebar.

### Inputs and Outputs (Sheet Columns)
- Input: Name, LinkedIn URL
- Outputs: Team, Hierarchy, Confidence, Reasoning, Status, Provenance, Last Run

### Security Controls
- HMAC-SHA256 signatures with shared secret (`N8N_SHARED_SECRET`).
- Timestamp freshness (<= 2 minutes) and nonce replay protection (SQLite `nonce_store` + client-side cache).
- HTTPS-only; idempotency via `RowID` + nonce.

### Requirements & Environment
- n8n server with credentials:
  - SQLite → points to DB created with `cache_schema.sql`
  - Google Sheets OAuth2 → access to target Sheet
  - Optional OpenAI credential
- API keys: `PERPLEXITY_API_KEY` (preferred), optional `OPENAI_API_KEY`
- Env vars (n8n):
  - `N8N_SHARED_SECRET`, `SQLITE_CREDENTIAL_ID`, `GSHEETS_CREDENTIAL_ID`
  - `GSHEET_ID`, `GSHEET_RANGE` (e.g., `Sheet1!A:K`)
  - `CLASSIFIER_WORKFLOW_ID`, `PERPLEXITY_API_KEY`, `OPENAI_CREDENTIAL_ID`
- Apps Script Properties:
  - `N8N_SHARED_SECRET`, `N8N_ORCHESTRATOR_URL`, `N8N_STATUS_URL`, `N8N_VALIDATION_URL`

### Test Plan (Expected Behavior)
- Valid LinkedIn URLs → Verified classification.
- Invalid URLs → `Status=Error::InvalidURL`.
- Cache hit (<7 days) → `Provenance=CacheHit`.
- Confidence < 0.6 → `Status=Needs Review`.
- Non-English titles map correctly (e.g., “Gerente de Ventas” → Sales/Manager).
- Duplicate nonce → Rejected.
- 20-row run → sequential classification with rate-limit; no drops.

### Deliverables in Repo
- Workflows: `orchestrator.json`, `classifier.json`
- Google Apps Script: `Code.gs`
- SQLite schema: `cache_schema.sql`
- Sample data: `sample_data.csv`
- Full setup: `README.md`




