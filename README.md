## ClickToClassify

ClickToClassify is a secure, production-grade enrichment, verification, and classification system orchestrated by n8n with a Google Sheets UI. It classifies professionals based on LinkedIn profiles and writes results back to the sheet with provenance, caching, logging, and human-in-the-loop review.

### Architecture

```mermaid
flowchart LR
  A[Google Sheets] --> B[Apps Script Sidebar]
  B -->|Signed JSON| C[n8n Orchestrator]
  C --> D[n8n Classifier]
  D --> E[Perplexity API]
  D --> F[Wikipedia/Wikidata API]
  C --> G[SQLite Cache + Audit]
  C --> H[Google Sheets Writeback]
```

### Files
- `orchestrator.json`: n8n Orchestrator workflow (webhook + HMAC + nonce + batching + rate-limit + retry + writeback + metrics)
- `classifier.json`: n8n Classifier workflow (cache + LLM extraction + verification + rule classification + optional refine + cache write)
- `Code.gs`: Google Apps Script (sidebar UI, HMAC signing, batching, progress, confirmation)
- `cache_schema.sql`: SQLite schema for `cache`, `nonce_store`, `audit_log`
- `sample_data.csv`: Sample rows for quick testing

### Google Sheet Columns
Name | LinkedIn URL | Team | Hierarchy | Confidence | Reasoning | Status | Provenance | RowID | Last Run | Force Refresh

### Prerequisites
- n8n server (>= 1.50+)
- SQLite database reachable by n8n (local file or mounted volume)
- Google account with a Sheet and Apps Script access
- API Keys: `PERPLEXITY_API_KEY` (preferred), optional `OPENAI_API_KEY`

### Environment Variables (n8n)
- `N8N_SHARED_SECRET` (HMAC signing between Apps Script and n8n)
- `SQLITE_CREDENTIAL_ID` (n8n SQLite credential ID)
- `GSHEETS_CREDENTIAL_ID` (n8n Google Sheets OAuth credential ID)
- `GSHEET_ID` (target Google Sheet ID)
- `GSHEET_RANGE` (e.g., `Sheet1!A:K`)
- `CLASSIFIER_WORKFLOW_ID` (name or ID of imported classifier workflow)
- `PERPLEXITY_API_KEY` (for Perplexity API)
- `OPENAI_CREDENTIAL_ID` (n8n OpenAI credential, optional fallback)

### Setup Instructions
1) Create SQLite DB and schema
```bash
sqlite3 click-to-classify.db < cache_schema.sql
```

2) n8n: Create credentials
- SQLite: point to `click-to-classify.db`
- Google Sheets OAuth2: grant access to the target Sheet
- OpenAI credential (optional)

3) n8n: Import workflows
- Import `classifier.json` first and set `CLASSIFIER_WORKFLOW_ID`
- Import `orchestrator.json` and update nodes to use your credential IDs and Sheet ID

4) n8n: Set environment variables
In your deployment (Docker env or `.env`):
```bash
N8N_SHARED_SECRET=replace_me
SQLITE_CREDENTIAL_ID=<your-sqlite-cred-id>
GSHEETS_CREDENTIAL_ID=<your-sheets-cred-id>
GSHEET_ID=<your-google-sheet-id>
GSHEET_RANGE=Sheet1!A:K
CLASSIFIER_WORKFLOW_ID=ClickToClassify Classifier
PERPLEXITY_API_KEY=sk-... 
OPENAI_CREDENTIAL_ID=<optional-openai-cred-id>
```

5) Apps Script (Sheet)
- Open Extensions → Apps Script; paste `Code.gs`
- In `Project Settings` → Script Properties, set:
  - `N8N_SHARED_SECRET`
  - `N8N_ORCHESTRATOR_URL` (from n8n webhook test URL for `click-to-classify/process`)
  - `N8N_STATUS_URL` (from n8n webhook URL for `click-to-classify/status`)
  - `N8N_VALIDATION_URL` (optional, if you add a validation webhook)

6) Sheet
- Add header row exactly as specified (A–K)
- Paste a few rows from `sample_data.csv`

### Running
1. In the Sheet, use menu ClickToClassify → Open Sidebar.
2. Select up to 20 rows; check “Force Refresh” if needed; click “Process Selected Rows”.
3. Watch status; results will be written back asynchronously.

### Security & Reliability
- HMAC-SHA256 signatures with shared secret; canonical JSON to avoid ordering issues.
- Timestamp freshness (< 2 minutes) and nonce replay protection in SQLite and client-side cache.
- Rate limit 1 req/sec; orchestrator retries errors with exponential backoff.
- Idempotency: RowID + nonce; writebacks keyed by `RowID`.

### Error Recovery
- Orchestrator logs to `audit_log`; inspect last 24h metrics via `/status` or DB.
- Re-run failed rows; force refresh ignores cache.
- Invalid URLs should yield `Error::InvalidURL` status.

### Human-in-the-Loop
- If confidence < 0.6, status becomes `Needs Review`.
- Use Sidebar → Confirm Classification to POST a signed confirmation (requires validation webhook in n8n).

### Test Plan
- Valid LinkedIn URLs → Expect verified classification
- Invalid URLs → Status = `Error::InvalidURL`
- Cache Hit (< 7 days) → `Provenance=CacheHit`
- Human Review (Confidence < 0.6) → `Needs Review`
- Non-English titles (Gerente de Ventas → Sales/Manager; Responsable Produit → Product/Manager; Diseñador UX → Design/UX/IC)
- Replay test (duplicate nonce) → Rejected
- Rate-limit stress test (20 rows) → Sequential classification, no drop

### Notes
- Perplexity model name may vary; update node to your plan.
- Wikipedia/Wikidata search uses a simple label similarity; adjust thresholds or expand verification if needed.


