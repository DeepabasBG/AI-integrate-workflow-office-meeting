const { CohereClientV2 } = require("cohere-ai");
const config = require("../config");
const logger = require("../utils/logger");
const { AppError } = require("../utils/errors");
const { normalizePriority, sortActionItemsByPriority } = require("../utils/priority");

const DEFAULT_MODEL = config.cohere.model;
const MAX_RETRIES = 3;
const BASE_DELAY_MS = 1000;
const REQUEST_TIMEOUT_MS = 30000;

function parseEmployeeDirectory(directoryText) {
  const map = new Map();
  if (!directoryText || typeof directoryText !== "string") {
    return map;
  }

  const entries = directoryText
    .split(/[\n,;]+/)
    .map((e) => e.trim())
    .filter(Boolean);

  for (const entry of entries) {
    const angleMatch = entry.match(/^([^<>:=-]+?)\s*<([^<>\s]+@[^<>\s]+)>$/);
    if (angleMatch) {
      const name = angleMatch[1].trim().toLowerCase();
      const email = angleMatch[2].trim();
      if (name && email) map.set(name, email);
      continue;
    }

    const sepMatch = entry.match(/^([^:=]+?)\s*[:=]\s*([^\s]+@[^\s]+)$/);
    if (sepMatch) {
      const name = sepMatch[1].trim().toLowerCase();
      const email = sepMatch[2].trim();
      if (name && email) map.set(name, email);
      continue;
    }

    const plainEmailMatch = entry.match(/^([^\s@]+)@([^\s@]+)$/);
    if (plainEmailMatch) {
      const localName = plainEmailMatch[1].trim().toLowerCase();
      map.set(localName, entry.trim());
    }
  }

  return map;
}

function resolveOwnerEmail(ownerName, directoryMap) {
  if (!ownerName || directoryMap.size === 0) return "";
  const cleanOwner = ownerName.trim().toLowerCase();
  if (directoryMap.has(cleanOwner)) {
    return directoryMap.get(cleanOwner);
  }
  const firstName = cleanOwner.split(/\s+/)[0];
  if (firstName && directoryMap.has(firstName)) {
    return directoryMap.get(firstName);
  }
  for (const [key, email] of directoryMap.entries()) {
    if (cleanOwner.includes(key) || key.includes(cleanOwner)) {
      return email;
    }
  }
  return "";
}

function buildPriorityOrderedEmailBody(meetingTitle, meetingSchedule, executiveSummary, keyDecisions, sortedItems) {
  const lines = [];
  lines.push("Hi Team,");
  lines.push("");
  lines.push(
    `Here is the executive summary and priority-ordered action plan from ${meetingTitle}${meetingSchedule ? ` (${meetingSchedule})` : ""}:`
  );
  lines.push("");
  lines.push("EXECUTIVE SUMMARY");
  lines.push(executiveSummary);

  if (keyDecisions && keyDecisions.length > 0) {
    lines.push("");
    lines.push("KEY DECISIONS");
    keyDecisions.forEach((decision, idx) => {
      lines.push(`${idx + 1}. ${decision}`);
    });
  }

  lines.push("");
  lines.push("ACTION ITEMS (ORDERED BY PRIORITY: HIGH -> MEDIUM -> LOW)");

  if (sortedItems.length === 0) {
    lines.push("No action items recorded.");
  } else {
    ["High", "Medium", "Low"].forEach((level) => {
      const group = sortedItems.filter((item) => item.priority === level);
      if (group.length > 0) {
        lines.push("");
        lines.push(`[${level.toUpperCase()} PRIORITY]`);
        group.forEach((item, idx) => {
          const emailTag = item.ownerEmail ? ` (${item.ownerEmail})` : "";
          lines.push(
            `${idx + 1}. ${item.task} — Owner: ${item.owner}${emailTag} | Due: ${item.dueDate}`
          );
        });
      }
    });
  }

  lines.push("");
  lines.push("Please reply with progress updates or blockers ahead of your scheduled due dates.");
  lines.push("");
  lines.push("Best regards,");
  return lines.join("\n");
}

function buildManualWorkflow({
  meetingTitle,
  meetingSchedule,
  executiveSummary,
  keyDecisions,
  manualItems
}) {
  const cleanSummary = String(executiveSummary || "").trim();
  const cleanDecisions = Array.isArray(keyDecisions)
    ? keyDecisions.map((d) => String(d).trim()).filter(Boolean)
    : [];

  const normalizedItems = (Array.isArray(manualItems) ? manualItems : [])
    .map((item) => ({
      task: String(item.task || "").trim(),
      owner: String(item.owner || "").trim(),
      ownerEmail: String(item.ownerEmail || "").trim(),
      priority: normalizePriority(item.priority),
      dueDate: String(item.dueDate || "").trim()
    }))
    .filter((item) => item.task.length > 0);

  const sortedActionItems = sortActionItemsByPriority(normalizedItems).map((item, idx) => ({
    id: idx + 1,
    ...item
  }));

  const subject = `Action Plan & Recap: ${meetingTitle}`;
  const body = buildPriorityOrderedEmailBody(
    meetingTitle,
    meetingSchedule,
    cleanSummary,
    cleanDecisions,
    sortedActionItems
  );

  return {
    executiveSummary: cleanSummary,
    keyDecisions: cleanDecisions,
    actionItems: sortedActionItems,
    followUpEmail: {
      subject,
      body
    }
  };
}

function createClient() {
  if (!config.cohere.isConfigured) {
    throw new AppError(
      "Dynamic Notes mode requires COHERE_API_KEY in .env (or switch to Manual Form mode, which works without an API key).",
      400
    );
  }
  return new CohereClientV2({ token: config.cohere.apiKey });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableError(error) {
  const status = error?.statusCode || error?.status || error?.response?.status;
  if (status === 429 || (typeof status === "number" && status >= 500)) {
    return true;
  }
  const msg = String(error?.message || "").toLowerCase();
  return (
    msg.includes("429") ||
    msg.includes("rate limit") ||
    msg.includes("timeout") ||
    msg.includes("timed out") ||
    msg.includes("abort") ||
    msg.includes("econnreset") ||
    msg.includes("fetch failed")
  );
}

function extractTextFromResponse(response) {
  const contentBlocks = response?.message?.content;
  if (!Array.isArray(contentBlocks)) {
    return "";
  }
  return contentBlocks
    .map((block) => {
      if (typeof block === "string") return block;
      if (block?.type === "text" && typeof block?.text === "string") return block.text;
      return "";
    })
    .join("")
    .trim();
}

function parseWorkflowJson(rawText, { meetingTitle, meetingSchedule, directoryMap }) {
  if (!rawText) {
    throw new Error("Received an empty response while generating the meeting briefing.");
  }

  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const startIdx = cleaned.indexOf("{");
    const endIdx = cleaned.lastIndexOf("}");
    if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
      parsed = JSON.parse(cleaned.slice(startIdx, endIdx + 1));
    } else {
      throw new Error("Unable to structure the meeting summary output.");
    }
  }

  const executiveSummary =
    typeof parsed.executiveSummary === "string" && parsed.executiveSummary.trim()
      ? parsed.executiveSummary.trim()
      : "Summary not provided.";

  const keyDecisions = Array.isArray(parsed.keyDecisions)
    ? parsed.keyDecisions.map((d) => String(d).trim()).filter(Boolean)
    : [];

  const normalizedItems = Array.isArray(parsed.actionItems)
    ? parsed.actionItems
        .map((item) => {
          const owner = String(item.owner || "Unassigned").trim() || "Unassigned";
          const extractedEmail =
            typeof item.ownerEmail === "string" && item.ownerEmail.includes("@")
              ? item.ownerEmail.trim()
              : "";
          const resolvedEmail = extractedEmail || resolveOwnerEmail(owner, directoryMap);

          return {
            task: String(item.task || "").trim(),
            owner,
            ownerEmail: resolvedEmail,
            priority: normalizePriority(item.priority),
            dueDate: String(item.dueDate || "TBD").trim() || "TBD"
          };
        })
        .filter((item) => item.task.length > 0)
    : [];

  const sortedActionItems = sortActionItemsByPriority(normalizedItems).map((item, idx) => ({
    id: idx + 1,
    ...item
  }));

  const subject =
    typeof parsed.followUpEmail?.subject === "string" && parsed.followUpEmail.subject.trim()
      ? parsed.followUpEmail.subject.trim()
      : `Action Plan & Recap: ${meetingTitle}`;

  const orderedBody = buildPriorityOrderedEmailBody(
    meetingTitle,
    meetingSchedule,
    executiveSummary,
    keyDecisions,
    sortedActionItems
  );

  return {
    executiveSummary,
    keyDecisions,
    actionItems: sortedActionItems,
    followUpEmail: {
      subject,
      body: orderedBody
    }
  };
}

async function runMeetingWorkflow({
  meetingTitle,
  meetingSchedule,
  recipientEmails,
  employeeDirectory,
  meetingNotes,
  teamContext
}) {
  const client = createClient();
  const directoryMap = parseEmployeeDirectory(employeeDirectory);

  const systemPrompt = [
    "You are an executive operations and project management coordinator.",
    "Convert raw office meeting notes into structured briefing data.",
    "Respond ONLY with a valid JSON object matching this exact schema:",
    "{",
    '  "executiveSummary": "concise 2-4 sentence executive overview",',
    '  "keyDecisions": ["decision 1", "decision 2"],',
    '  "actionItems": [',
    '    { "task": "clear action", "owner": "person name", "ownerEmail": "email if provided or empty string", "priority": "High|Medium|Low", "dueDate": "date or timeframe" }',
    "  ],",
    '  "followUpEmail": {',
    '    "subject": "concise professional email subject"',
    "  }",
    "}",
    "Classify urgent blockers, production bugs, or near-term launch commitments as High priority; standard deliverables as Medium; exploratory or non-urgent follow-ups as Low.",
    "Match employee email addresses from the provided Employee Directory when available. Do not invent facts not present in the notes."
  ].join("\n");

  const userPrompt = [
    `Meeting Title: ${meetingTitle}`,
    `Schedule / Date: ${meetingSchedule}`,
    `Department / Context: ${teamContext}`,
    `Employee Directory:\n${employeeDirectory}`,
    `Team Summary Recipients: ${recipientEmails}`,
    "Meeting Notes:",
    meetingNotes
  ].join("\n");

  let lastError;
  const startedAt = Date.now();

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await client.chat(
        {
          model: DEFAULT_MODEL,
          temperature: 0.2,
          responseFormat: { type: "json_object" },
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt }
          ]
        },
        {
          abortSignal: controller.signal
        }
      );

      clearTimeout(timeoutId);

      const rawText = extractTextFromResponse(response);
      const workflowData = parseWorkflowJson(rawText, {
        meetingTitle,
        meetingSchedule,
        directoryMap
      });
      const durationMs = Date.now() - startedAt;
      logger.info("Cohere workflow completed", { durationMs, actionItems: workflowData.actionItems.length });

      return {
        durationMs,
        data: workflowData
      };
    } catch (error) {
      clearTimeout(timeoutId);
      lastError = error;

      if (attempt < MAX_RETRIES && isRetryableError(error)) {
        const jitterMs = Math.floor(Math.random() * 250);
        const waitMs = BASE_DELAY_MS * Math.pow(2, attempt) + jitterMs;
        logger.warn("Cohere request failed, retrying", { attempt: attempt + 1, waitMs, message: error.message });
        await sleep(waitMs);
        continue;
      }
      break;
    }
  }

  const wrapped = new Error(
    lastError?.message || "Unable to process meeting notes at this time."
  );
  wrapped.statusCode = lastError?.statusCode || lastError?.status || 502;
  throw wrapped;
}

module.exports = {
  runMeetingWorkflow,
  buildManualWorkflow,
  sortActionItemsByPriority
};
