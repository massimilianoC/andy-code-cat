# Andy Code Cat — RAG Chatbot for Landing Pages: Specification

> **Status:** approved spec — to be scheduled after the BaaS Layer stabilizes (BS0-BS1)
> **Architectural dependencies:** Asset Manager (✅), double sandbox middleware (✅), BaaS Public Router (⬜), Redis rate-limiting (✅)
> **Guiding principle:** RAG is an external service queried via API. Andy Code Cat does not host embeddings.
> It acts as an orchestrator (document ingestion → RAG API) and as a secure proxy (widget → BaaS → RAG API).

## 0. Direction (owner, 2026-12-14)

- **No hurry.** This stays a postponed track (ROADMAP R5). It does not displace the current
  priorities.
- **First provider: Grrag**, the sibling RAG service (llmServer), through the `RagProviderAdapter`
  of §5. Text chat over documents comes first. RAG is judged more interesting than voice for
  generated sites.
  - Grrag already offers an embeddable RAG chat (`embed-chat`: one project of documents, an
    organisation key delegated server-side, an iframe or loader snippet). Andy either proxies
    queries through BaaS (§2) or places Grrag's own widget, and keeps the key on the server in
    both cases. Decide when the track starts, against Grrag's embed contract at that time.
  - Candidate addition: at each publish, send the published site's text to the project's RAG
    collection, so that the chatbot answers from the version that is live.
- **Voice comes later**, from the sibling voice-agent service, segreteria-ai: phone through
  Asterisk today, browser voice later through Asterisk WebRTC or Pipecat's WebRTC transport. That
  service plans its own session API and widget for chat and voice, with Grrag as the knowledge
  source. When it exists, it is a second adapter behind the same port, and Andy's core does not
  change.
- **Andy stays independent.** The chatbot is an optional module behind configuration, never
  required by the core or by the open-source distribution. Widget injection follows the
  single-pipeline prompt rules (no new prompt paths). Before a widget ships, check the published
  sites' CSP for the provider's iframe or script.

---

## 1. Problem and Solution

### 1.1 Scenario

The user builds a landing page (e.g. a landing page for a consulting service, a SaaS
product, a professional practice). They want visitors to be able to ask questions about the content
without reading the entire page — a "know this product/service" chatbot UX.

The site owner already has documents (PDF, DOCX, TXT, MD) describing the services,
FAQs, prices, case studies. These documents automatically end up in the RAG context,
and the chatbot answers visitor questions in natural language.

### 1.2 Approach

| Layer | Solution |
|---|---|
| Document storage | Existing Andy Code Cat Asset Manager |
| RAG ingestion | API call to an external RAG service (BYOK or Managed) |
| Visitor queries | Vanilla JS widget on the landing page → POST to Andy Code Cat BaaS → proxy to the RAG API |
| RAG key security | NEVER exposed in the HTML — always proxied by the Andy Code Cat backend |
| Widget generation | The LLM injects an HTML/JS snippet into the landing page at generation time |

### 1.3 Supported RAG Services (Phase 1)

The design is **provider-agnostic** via an adapter. First targets:

| Provider | Type | Mode |
|---|---|---|
| [Flowise](https://flowiseai.com) | Self-hosted / Cloud | BYOK |
| [n8n AI Agent Workflow](https://n8n.io) | Self-hosted / Cloud | BYOK |
| Any REST API `POST /query { question, context? }` | Generic | BYOK |

All providers are normalized through a `RagProviderAdapter` that exposes
the same internal interface regardless of the provider chosen by the owner.

---

## 2. End-to-end Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│  OWNER DASHBOARD (apps/web)                                     │
│                                                                 │
│  "RAG Chatbot" tab in the project                                │
│  1. Enable RAG service → choose provider → enter API key        │
│  2. List project assets → select documents to index             │
│  3. Click "Index documents" → POST /rag/ingest                  │
│  4. See indexing status (pending / ok / error per file)          │
│  5. Toggle "Show chatbot on the landing page" → auto-proposed by LLM│
└───────────────────────┬─────────────────────────────────────────┘
                        │  (authenticated owner, JWT + double sandbox)
                        ▼
┌─────────────────────────────────────────────────────────────────┐
│  Andy Code Cat API — RAG Management Routes (authenticated)          │
│                                                                 │
│  POST /v1/projects/:id/rag/config     → saves RagConfig         │
│  GET  /v1/projects/:id/rag/config     → reads RagConfig         │
│  POST /v1/projects/:id/rag/ingest     → ingest documents        │
│  GET  /v1/projects/:id/rag/ingest/status → indexing status      │
│  DELETE /v1/projects/:id/rag/ingest/:docId → remove doc from RAG│
└───────────────────────┬─────────────────────────────────────────┘
                        │  calls RagProviderAdapter
                        ▼
             ┌──────────────────────┐
             │  External RAG API    │
             │  (Flowise / n8n /    │
             │   custom endpoint)   │
             └──────────────────────┘

─────────────────────────────────────────────────────────────────
  VISITOR RUNTIME (published page)
─────────────────────────────────────────────────────────────────

  Static Landing Page (HTML/CSS/JS generated by the LLM)
    │
    │  <script> Chatbot Widget (vanilla JS, ~4KB gzip)
    │  — bottom-right FAB bubble
    │  — scrollable message panel
    │  — text input + send
    │
    │  POST https://api.Andy Code Cat.io/v1/public/svc/{projectKey}/rag/query
    │       { question: "...", sessionId: "..." }
    │       Origin: https://abc123.Andy Code Cat.io ← CORS verified
    │
    ▼
  Andy Code Cat BaaS Public Router
    │  · verifies projectKey → resolves project + owner
    │  · verifies CORS (origin ∈ project.allowedOrigins)
    │  · verifies RAG is enabled on the project
    │  · Redis rate limiting: 30 queries/hour per sessionId
    │  · retrieves RagConfig.endpoint + RagConfig.apiKeyRef (from the secret vault)
    │  · calls RagProviderAdapter.query(question, sessionId)
    │
    ▼
  External RAG API → text response
    │
    ▼
  BaaS responds to the widget: { answer: "...", sources?: [...] }
```

---

## 3. Data Entities

### 3.1 RagConfig (embedded in Project)

```typescript
interface RagConfig {
  enabled: boolean;

  // External RAG provider
  provider: 'flowise' | 'n8n' | 'generic';

  // Base endpoint of the external RAG API
  endpoint: string;            // e.g.: "https://myFlowise.example.com/api/v1/prediction/abc"

  // API key — NEVER in plaintext. Only the reference to the secret vault.
  apiKeyRef: string;           // reference to the entry in the RagSecrets collection

  // Project documents indexed in the RAG
  indexedDocs: RagDocEntry[];

  // Widget configuration
  widget: RagWidgetConfig;

  // Metadata
  createdAt: Date;
  updatedAt: Date;
}

interface RagDocEntry {
  assetId: ObjectId;           // reference to a project asset
  filename: string;            // denormalized for UX
  mimeType: string;
  indexedAt: Date | null;      // null = pending / in progress
  status: 'pending' | 'indexing' | 'indexed' | 'error';
  errorMessage?: string;
  // Identifier returned by the RAG provider for this document
  ragDocumentId?: string;
}

interface RagWidgetConfig {
  visible: boolean;             // "show chatbot on the landing page" toggle
  title: string;                // default: "Virtual assistant"
  placeholder: string;          // default: "Ask me something..."
  primaryColor: string;         // default: inherited from the project moodboard or "#6366f1"
  position: 'bottom-right' | 'bottom-left';  // default: "bottom-right"
  welcomeMessage: string;       // the bot's initial message
  // System instructions passed to the RAG provider (if supported)
  systemPrompt?: string;
}
```

### 3.2 RagSecrets (collection: `rag_secrets`)

```typescript
interface RagSecret {
  _id: ObjectId;
  projectId: ObjectId;
  ownerId: ObjectId;
  // API key encrypted with AES-256-GCM, key derived from env master key + projectId
  encryptedApiKey: string;     // base64 of the ciphertext
  iv: string;                  // base64 of the IV (generated on every write)
  createdAt: Date;
  updatedAt: Date;
}
```

**Security rule:** `RagSecret` is never returned in API responses.
The frontend only sees `{ hasApiKey: true/false }`. Decryption happens only inside
the `RagProviderAdapter`, in memory, for the duration of the request.

### 3.3 RagQueryLog (collection: `rag_query_logs`, 30-day TTL)

```typescript
interface RagQueryLog {
  _id: ObjectId;
  projectId: ObjectId;
  sessionId: string;           // UUID generated by the widget, unauthenticated
  questionHash: string;        // SHA-256 of the question — PII-safe
  answeredAt: Date;
  latencyMs: number;
  providerStatus: number;      // HTTP status from the external RAG service
  // TTL index on answeredAt (30 days)
}
```

---

## 4. API Routes

### 4.1 Authenticated Routes (owner)

```
POST   /v1/projects/:id/rag/config
       Body: { provider, endpoint, apiKey (plain, input only), widget? }
       → Saves RagConfig, encrypts apiKey → RagSecret
       → 200 { ragConfig } (without apiKey, with hasApiKey: true)

GET    /v1/projects/:id/rag/config
       → 200 { ragConfig } (without apiKey, with hasApiKey: true/false)

PATCH  /v1/projects/:id/rag/widget
       Body: Partial<RagWidgetConfig>
       → 200 { widget }

POST   /v1/projects/:id/rag/ingest
       Body: { assetIds: string[] }
       → Starts asynchronous ingestion (Redis queue job / direct process)
       → 202 { jobId, docs: RagDocEntry[] }

GET    /v1/projects/:id/rag/ingest/status
       → 200 { docs: RagDocEntry[] }  (updated status)

DELETE /v1/projects/:id/rag/ingest/:assetId
       → Calls the RAG API to remove the document from the knowledge base
       → 204
```

### 4.2 BaaS Public Route (anonymous visitors)

```
POST   /v1/public/svc/:projectKey/rag/query
       Headers: Origin (CORS verified)
       Body: { question: string, sessionId: string }
       → Rate limit: 30 req/hour per sessionId (Redis sliding window)
       → Proxies to the external RAG API
       → 200 { answer: string, sources?: string[] }
       → 429 { error: "rate_limit_exceeded" }
       → 403 { error: "rag_not_enabled" }
```

---

## 5. RagProviderAdapter

Internal interface shared by all providers:

```typescript
interface RagProviderAdapter {
  // Ingests a document (buffer + metadata)
  ingestDocument(
    config: RagConfig,
    apiKey: string,
    assetBuffer: Buffer,
    filename: string,
    mimeType: string
  ): Promise<{ ragDocumentId: string }>;

  // Removes a document from the knowledge base
  removeDocument(
    config: RagConfig,
    apiKey: string,
    ragDocumentId: string
  ): Promise<void>;

  // Queries the RAG
  query(
    config: RagConfig,
    apiKey: string,
    question: string,
    sessionId: string
  ): Promise<{ answer: string; sources?: string[] }>;
}
```

Concrete implementations:

| Class | Provider |
|---|---|
| `FlowiseRagAdapter` | Flowise API v1 |
| `N8nRagAdapter` | n8n AI Agent webhook |
| `GenericRagAdapter` | Any `POST /query { question }` |

---

## 6. Chatbot Widget (vanilla JS)

The widget is an HTML/JS snippet generated by the LLM inside the landing page.
It is not an external file: it is **inline** in the HTML bundle, to respect Layer 1's
"zero non-included external dependencies" principle.

### 6.1 Widget Structure

```html
<!-- RAG Chatbot Widget — generated by Andy Code Cat -->
<div id="pf-chatbot-root"></div>
<script>
(function() {
  const PF_RAG = {
    projectKey: "{{PROJECT_PUBLIC_KEY}}",    // injected at build time
    apiBase:    "https://api.Andy Code Cat.io",
    title:      "{{widget.title}}",
    placeholder:"{{widget.placeholder}}",
    welcome:    "{{widget.welcomeMessage}}",
    color:      "{{widget.primaryColor}}",
    position:   "{{widget.position}}"
  };

  // ... ~200 lines of vanilla JS
  // - creates the FAB bubble
  // - handles opening/closing the panel
  // - sends a POST to the BaaS with a sessionId (UUID stored in sessionStorage)
  // - shows the response with a typing animation
  // - handles errors and rate limiting
})();
</script>
```

### 6.2 Injection Into the LLM Prompt

When `ragConfig.widget.visible === true` and the project is (re)generated,
the system prompt receives a **LAYER E — RAG Widget Module**:

```
[LAYER E — RAG Chatbot Widget]
This project has a RAG chatbot enabled.
At the end of the HTML, before </body>, insert the following snippet
without modifying its JS structure (you can adapt the CSS to the page's design):

{{ragWidgetSnippet}}
```

The `{{ragWidgetSnippet}}` variable is resolved by the backend before sending
to the LLM, with the real values of `projectKey`, colors, title, etc.

---

## 7. Dashboard UX — "RAG Chatbot" Tab

```
┌─────────────────────────────────────────────────────────┐
│  RAG Chatbot                               [Toggle ON/OFF]│
├─────────────────────────────────────────────────────────┤
│  RAG Provider                                            │
│  [Flowise ▼]  Endpoint: [_________________________]    │
│  API Key:     [••••••••••••••]  [Change]                │
│                                                         │
│  Indexed documents                                      │
│  ┌─────────────────────────────────────────────────┐   │
│  │  ✓ FAQ_services.pdf          indexed  [Remove]  │   │
│  │  ✓ Catalog_2026.pdf          indexed  [Remove]  │   │
│  │  ⏳ Price_list.docx          indexing...        │   │
│  │  ✗ old_brochure.pdf          error    [Retry]   │   │
│  └─────────────────────────────────────────────────┘   │
│  [+ Add from Asset Manager]  [Index selected]           │
│                                                         │
│  Widget appearance                                       │
│  Title: [Virtual assistant             ]               │
│  Color: [████] #6366f1                                 │
│  Position: [Bottom-right ▼]                             │
│  Welcome message: [____________________________]        │
│                                                         │
│  [Save configuration]                                   │
└─────────────────────────────────────────────────────────┘
```

---

## 8. Security

| Risk | Mitigation |
|---|---|
| RAG API key exposed in the HTML | BaaS proxy — the key never leaves the backend |
| Abuse of the public `/rag/query` endpoint | Redis rate limit: 30 req/hour per sessionId + IP |
| Malicious text injection in the question | Input sanitization (strip HTML, max 500 chars) |
| CORS bypass | `Origin` header verified against `project.allowedOrigins` |
| Cross-project access to API keys | Double sandbox on all authenticated routes |
| Exfiltration via malicious questions | Monitored via `rag_query_logs` (PII-safe hash) |
| DoS against the external RAG provider | Andy Code Cat rate limit + 10s timeout with a circuit breaker |

---

## 9. Roadmap Milestones

| Milestone | Content | Dependency |
|---|---|---|
| **RAG-0** | RagConfig entity, config CRUD routes, secret encryption | none |
| **RAG-1** | FlowiseRagAdapter + ingest pipeline (Asset Manager → RAG API) | RAG-0 |
| **RAG-2** | BaaS public route `/rag/query` + rate limiting + proxy | RAG-1, BaaS BS0 |
| **RAG-3** | Widget snippet generator + LAYER E injection into the system prompt | RAG-2 |
| **RAG-4** | "RAG Chatbot" Dashboard UX tab + indexing status | RAG-3 |
| **RAG-5** | GenericRagAdapter + N8nRagAdapter | RAG-1 |

---

## 10. Integration With the Existing Architecture

| Existing module | Interaction |
|---|---|
| Asset Manager | `RagIngestService` reads the buffer from `AssetRepository` for a given `assetId` |
| Double Sandbox | All `/v1/projects/:id/rag/*` routes go through `sandboxMiddleware` |
| BaaS Public Router | `RagService` is a `ServiceHandler` registered as `'rag'` in `ServiceType` |
| Project entity | `ragConfig` embedded field (nullable) |
| LLM Chat Preview system prompt | New optional LAYER E, composed only if `ragConfig.widget.visible === true` |
| Execution Logs | `rag_ingest` and `rag_query` events logged to `execution_logs` |
| ProjectPublish | On publish, `project.allowedOrigins` is updated with the new domain |
