# Meeting Operations & Priority Mail Dispatcher

A full-stack Node.js / Express app that turns a meeting into a structured briefing, assigns action items to employees, orders everything by priority (**High → Medium → Low**), and emails each employee their tasks plus a team recap.

It supports two ways of creating a briefing:

| Mode | You provide | Needs Cohere API key? |
|---|---|---|
| **Manual Form** | Meeting details, executive summary, and one or more employee task cards | No |
| **Dynamic Form** | Meeting details, an employee email directory, and raw meeting notes / transcript | Yes |

---

## Quick Start

```bash
npm install
cp .env.example .env      # then edit the values
npm start                 # http://localhost:3000
npm run dev               # auto-restart on file changes (Node 18+)
```

Requires **Node.js 18 or newer**.

### Environment variables (`.env`)

| Variable | Required | Purpose |
|---|---|---|
| `PORT` | No | Server port (default `3000`) |
| `COHERE_API_KEY` | Dynamic mode only | Cohere API key |
| `COHERE_MODEL` | No | Default `command-a-03-2025` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` | For real mail | SMTP server settings |
| `SMTP_USER`, `SMTP_PASS` | For real mail | SMTP login |
| `SMTP_FROM` | No | "From" address (defaults to `SMTP_USER`) |

If `SMTP_HOST`, `SMTP_USER` and `SMTP_PASS` are not all set, the app uses a free **Ethereal test sandbox**. Mails are accepted and get a preview link, but they are **never delivered to real inboxes**.

---

## Project Structure

```
office-meeting-workflow/
├── src/
│   ├── server.js                  Entry point: starts the server, process-level error logging
│   ├── app.js                     Builds the Express app (middleware, routes, error handler)
│   ├── config/
│   │   └── index.js               Only file that reads .env; exports a config object
│   ├── routes/
│   │   ├── index.js               Mounts all routes under /api
│   │   ├── health.routes.js       GET /api/health, GET /api/workflow/history
│   │   └── workflow.routes.js     POST /api/workflow/manual | process | send-emails
│   ├── controllers/
│   │   ├── health.controller.js   Health + history handlers
│   │   └── workflow.controller.js Reads request, validates, calls services, saves history
│   ├── services/
│   │   ├── cohereWorkflow.js      Cohere call (retry + timeout), manual builder, email body builder
│   │   ├── emailDispatcher.js     Transport setup, per-employee mails, team recap, status logs
│   │   └── history.service.js     In-memory history (latest 15 records)
│   ├── middleware/
│   │   ├── requestLogger.js       Logs every /api request, status code and duration
│   │   └── errorHandler.js        Single place that turns errors into JSON responses
│   └── utils/
│       ├── logger.js              Console-only logger (info / warn / error)
│       ├── validators.js          Email and payload validation
│       ├── priority.js            Priority normalizing and High → Medium → Low sorting
│       ├── errors.js              AppError (message + HTTP status)
│       ├── asyncHandler.js        Forwards async errors to errorHandler
│       └── html.js                HTML escaping for email templates
└── public/
    ├── index.html                 UI layout and styles
    └── app.js                     Front-end logic (forms, validation, rendering)
```

**Layering rule:** routes → controllers → services → utils. Controllers never talk to Cohere or SMTP directly; services never touch `req` / `res`.

---

## Workflow

```mermaid
flowchart TD
    A[User opens the UI] --> B{Choose mode}
    B -->|Manual Form| C[Fill meeting details, summary, task cards]
    B -->|Dynamic Form| D[Fill details, employee directory, meeting notes]
    C --> E[Client-side validation]
    D --> E
    E -->|Invalid| F[Inline field errors]
    E -->|Valid| G{Button clicked}
    G -->|Preview| H[POST sendImmediately=false]
    G -->|Send Priority Emails| I[POST sendImmediately=true]
    H --> J[Server validation]
    I --> J
    J -->|Invalid| K[400 error shown in UI]
    J -->|Valid| L{Mode}
    L -->|Manual| M[buildManualWorkflow: sort by priority]
    L -->|Dynamic| N[Cohere: summary, decisions, action items]
    N --> O[Resolve owner emails from directory]
    M --> P{sendImmediately?}
    O --> P
    P -->|No| Q[Return record: no dispatch]
    P -->|Yes| R[dispatchPriorityEmails]
    R --> S[One mail per employee, highest priority first]
    S --> T[One team recap mail]
    T --> U[Return record with per-mail logs]
    Q --> V[UI: results + Mail Not Sent badges]
    U --> W[UI: results + Sent / Failed badges + banner]
```

### Step by step

1. **Choose a mode** in the UI (Manual Form or Dynamic Form).
2. **Client-side validation** (`public/app.js`) checks all required fields and email formats and highlights problems inline.
3. **Submit** with one of two buttons:
   - **Preview**: builds the briefing, sends nothing.
   - **Send Priority Emails** (or **Process & Send**): builds the briefing and dispatches the emails.
4. **Server-side validation** repeats the checks (never trust the browser).
5. **Briefing is built**
   - *Manual:* your tasks are normalized and sorted High → Medium → Low.
   - *Dynamic:* the notes and directory are sent to Cohere, which returns JSON (summary, key decisions, action items with priority and due date). Missing owner emails are matched from your directory (full name, first name, then partial match).
6. **Emails are dispatched** (only if requested). See below.
7. **Result is saved** to in-memory history and returned; the UI renders the summary, KPI counts, task table with mail badges, and the follow-up email preview.

---

## Functionality

### Manual Form
- Fields: Meeting Title, Schedule, Department, Team Summary Recipients, Executive Summary.
- **Employee Task cards**: Task Description, Employee Name, Employee Email, Priority, Due Date. Every field is required.
- Add or remove cards freely; each card has a unique id, **Remove** deletes exactly that card, and the remaining cards renumber.
- Works without any API key.

### Dynamic Form
- Fields: Meeting Title, Schedule, Department, Team Summary Recipients, **Employee Email Directory**, **Meeting Notes** (max 15,000 characters).
- Directory formats understood: `Name <email>`, `Name: email`, `Name = email`, or plain emails (matched by the part before `@`).
- Cohere is asked for JSON only, at low temperature, with up to 3 retries (exponential backoff + jitter) on rate limits, timeouts and 5xx errors, and a 30 second timeout per attempt.
- Priority rules given to the model: urgent blockers / production bugs / near-term launches = High, standard deliverables = Medium, exploratory follow-ups = Low.

### Priority ordering
Everything is ordered **High → Medium → Low**: the task table, the team recap body, and the order in which employees are emailed (an employee's position is decided by their highest-priority task).

### Email dispatch
- **Employee emails:** tasks are grouped per employee email (case-insensitive), listed by priority, subject like `[HIGH PRIORITY] Action Items: <meeting>`. Sent as HTML and plain text.
- **Team recap:** one email to the Team Summary Recipients with the executive summary, decisions and priority-grouped actions.
- Each email is sent independently. One failure does **not** stop the others.
- Tasks with no email are skipped and counted in `skippedUnassignedCount`.
- All user text is HTML-escaped inside emails.

### Mail status badges (per assigned employee)

| Badge | Meaning |
|---|---|
| ✓ Mail Sent | Email accepted by the mail server (Ethereal shows a **Preview** link) |
| ✗ Mail Failed · reason | A send was attempted but rejected; hover for the full reason |
| ● Mail Not Sent · Preview only | You used **Preview**, so nothing was sent |
| ● Mail Not Sent · No email | The task has no employee email |
| ● Mail Not Sent | Dispatch ran but did not include this address |

A banner above the results lists every email sent, with sent / failed counts and the delivery mode (real SMTP or sandbox).

### Duplicate-send protection
The front end fingerprints the form contents. After a successful send, the same exact data cannot be sent again: the button becomes **Priority Emails Already Sent**. Change any field or click **Reset** to unlock it.

### Recent meetings
The latest 15 records are kept in memory (lost on server restart). Click one to reload its results and badges.

### Status indicators
The header shows whether Cohere is configured (Dynamic + Manual Ready / Manual Form Ready) and whether real SMTP or the test sandbox is active.

---

## API Reference

All responses are JSON. Errors look like `{ "error": "message" }`.

| Method | Path | Description |
|---|---|---|
| GET | `/api/health` | `{ ok, configured, smtpConfigured, timestamp }` |
| GET | `/api/workflow/history` | `{ items: [...] }` latest records |
| POST | `/api/workflow/manual` | Build a briefing from the manual form |
| POST | `/api/workflow/process` | Build a briefing from notes using Cohere |
| POST | `/api/workflow/send-emails` | Dispatch emails for an existing action list |

**`POST /api/workflow/manual`**
```json
{
  "meetingTitle": "Q3 Launch Sync",
  "meetingSchedule": "Mon 10:00",
  "teamContext": "Engineering",
  "recipientEmails": "lead@company.com, pm@company.com",
  "executiveSummary": "Launch is on track.",
  "actionItems": [
    { "task": "Fix login bug", "owner": "Aravinth", "ownerEmail": "aravinth@company.com",
      "priority": "High", "dueDate": "2026-12-01" }
  ],
  "sendImmediately": true
}
```

**`POST /api/workflow/process`** takes `meetingTitle`, `meetingSchedule`, `teamContext`, `recipientEmails`, `employeeDirectory`, `meetingNotes`, `sendImmediately`.

Both return a record: `{ id, mode, createdAt, meetingTitle, ..., data: { executiveSummary, keyDecisions, actionItems, followUpEmail }, dispatchResult }`. `dispatchResult` is `null` for previews, otherwise:

```json
{
  "deliveryMode": "smtp | ethereal-sandbox",
  "sentCount": 2, "failedCount": 1, "skippedUnassignedCount": 0,
  "logs": [
    { "type": "Employee Assignment", "recipientEmail": "...", "status": "Sent | Failed",
      "error": "only when Failed", "previewUrl": "sandbox only", "taskCount": 1 }
  ]
}
```

---

## Logging
- Everything is logged with `console.log` / `console.warn` / `console.error` as `[timestamp] [LEVEL] message {meta}`.
- Server logs cover: each API request and response (status, duration), validation rejections, Cohere retries, every email sent or failed, and dispatch totals.
- The browser logs form responses to DevTools with the prefix `[meeting-app]`.
- No log files and no logging-related environment variables.

## Troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| "Mail Not Sent · Preview only" | You clicked Preview. Click **Send Priority Emails**. |
| "Mail Sent" but nothing in the real inbox | Sandbox mode. Set `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`. |
| "Mail Failed · ..." | Read the reason; check SMTP credentials, port, `SMTP_SECURE`. Gmail needs an **App Password**. |
| Dynamic mode says API key required | Set `COHERE_API_KEY` in `.env` and restart. |
| "Could not create Ethereal test mailbox" | The sandbox needs internet access. |
| "Priority Emails Already Sent" | Same data was already sent. Edit a field or Reset. |
