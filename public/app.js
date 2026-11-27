const log = (...args) => console.log("[meeting-app]", ...args);
const PRIORITY_ORDER = { High: 1, Medium: 2, Low: 3 };
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

let activeMode = "manual";
let isSendingInProgress = false;
const dispatchedFingerprints = new Set();

function buildManualFingerprint() {
  const cards = [...manualTaskList.querySelectorAll(".manual-task-card")].map((card) => ({
    task: card.querySelector(".m-task")?.value.trim() || "",
    owner: card.querySelector(".m-owner")?.value.trim() || "",
    ownerEmail: card.querySelector(".m-email")?.value.trim().toLowerCase() || "",
    priority: card.querySelector(".m-priority")?.value || "",
    dueDate: card.querySelector(".m-due")?.value.trim() || ""
  }));

  return JSON.stringify({
    mode: "manual",
    title: titleInput.value.trim(),
    schedule: scheduleInput.value.trim(),
    context: contextInput.value.trim(),
    recipients: recipientsInput.value.trim().toLowerCase(),
    summary: manualSummaryInput.value.trim(),
    tasks: cards
  });
}

function buildDynamicFingerprint() {
  return JSON.stringify({
    mode: "dynamic",
    title: titleInput.value.trim(),
    schedule: scheduleInput.value.trim(),
    context: contextInput.value.trim(),
    recipients: recipientsInput.value.trim().toLowerCase(),
    directory: directoryInput.value.trim().toLowerCase(),
    notes: notesInput.value.trim()
  });
}

function updateSendButtonLockState() {
  const currentManualFp = buildManualFingerprint();
  const alreadySentManual = dispatchedFingerprints.has(currentManualFp);
  manualSendBtn.disabled = isSendingInProgress || alreadySentManual;
  manualSendBtn.textContent = isSendingInProgress
    ? "Sending Priority Emails..."
    : alreadySentManual
    ? "Priority Emails Already Sent"
    : "Send Priority Emails";

  const currentDynamicFp = buildDynamicFingerprint();
  const alreadySentDynamic = dispatchedFingerprints.has(currentDynamicFp);
  dynamicSendBtn.disabled = isSendingInProgress || alreadySentDynamic;
  dynamicSendBtn.textContent = isSendingInProgress
    ? "Processing & Sending..."
    : alreadySentDynamic
    ? "Priority Emails Already Sent"
    : "Process & Send Priority Emails";
}

const tabManual = document.getElementById("tabManual");
const tabDynamic = document.getElementById("tabDynamic");
const manualForm = document.getElementById("manualForm");
const dynamicForm = document.getElementById("dynamicForm");

const titleInput = document.getElementById("meetingTitle");
const scheduleInput = document.getElementById("meetingSchedule");
const contextInput = document.getElementById("teamContext");
const recipientsInput = document.getElementById("recipientEmails");

const manualSummaryInput = document.getElementById("manualSummary");
const manualTaskList = document.getElementById("manualTaskList");
const addManualRowBtn = document.getElementById("addManualRowBtn");
const manualPreviewBtn = document.getElementById("manualPreviewBtn");
const manualSendBtn = document.getElementById("manualSendBtn");
const clearManualBtn = document.getElementById("clearManualBtn");

const directoryInput = document.getElementById("employeeDirectory");
const notesInput = document.getElementById("meetingNotes");
const dynamicPreviewBtn = document.getElementById("dynamicPreviewBtn");
const dynamicSendBtn = document.getElementById("dynamicSendBtn");
const clearDynamicBtn = document.getElementById("clearDynamicBtn");

const errorBox = document.getElementById("errorBox");
const outputPanel = document.getElementById("outputPanel");
const serviceStatus = document.getElementById("serviceStatus");
const serviceStatusText = document.getElementById("serviceStatusText");
const smtpStatus = document.getElementById("smtpStatus");
const smtpStatusText = document.getElementById("smtpStatusText");
const historyList = document.getElementById("historyList");
const historyCount = document.getElementById("historyCount");

function showError(msg) {
  errorBox.textContent = msg;
  errorBox.style.display = "block";
}

function hideError() {
  errorBox.textContent = "";
  errorBox.style.display = "none";
}

function setFieldInvalid(inputEl, errorId, message) {
  if (inputEl && inputEl.classList) inputEl.classList.add("is-invalid");
  const errEl = errorId ? document.getElementById(errorId) : null;
  if (errEl && errEl.classList) {
    if (message) errEl.textContent = message;
    errEl.classList.add("visible");
  }
}

function clearFieldInvalid(inputEl, errorId) {
  if (inputEl && inputEl.classList) inputEl.classList.remove("is-invalid");
  const errEl = errorId ? document.getElementById(errorId) : null;
  if (errEl && errEl.classList) errEl.classList.remove("visible");
}

function clearAllValidationErrors() {
  hideError();
  document.querySelectorAll(".is-invalid").forEach((el) => el && el.classList && el.classList.remove("is-invalid"));
  document.querySelectorAll(".has-error").forEach((el) => el && el.classList && el.classList.remove("has-error"));
  document.querySelectorAll(".field-error.visible").forEach((el) => el && el.classList && el.classList.remove("visible"));
}

window.addEventListener("error", (event) => {
  const msg = event?.error?.message || event?.message || "Unexpected UI error";
  showError(msg);
});

[
  [titleInput, "err-meetingTitle"],
  [scheduleInput, "err-meetingSchedule"],
  [contextInput, "err-teamContext"],
  [recipientsInput, "err-recipientEmails"],
  [manualSummaryInput, "err-manualSummary"],
  [directoryInput, "err-employeeDirectory"],
  [notesInput, "err-meetingNotes"]
].forEach(([el, errId]) => {
  if (el) {
    el.addEventListener("input", () => {
      clearFieldInvalid(el, errId);
      updateSendButtonLockState();
    });
  }
});

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function switchMode(mode) {
  activeMode = mode;
  clearAllValidationErrors();
  if (mode === "manual") {
    tabManual.classList.add("active");
    tabManual.setAttribute("aria-selected", "true");
    tabDynamic.classList.remove("active");
    tabDynamic.setAttribute("aria-selected", "false");
    manualForm.style.display = "block";
    dynamicForm.style.display = "none";
  } else {
    tabDynamic.classList.add("active");
    tabDynamic.setAttribute("aria-selected", "true");
    tabManual.classList.remove("active");
    tabManual.setAttribute("aria-selected", "false");
    dynamicForm.style.display = "block";
    manualForm.style.display = "none";
  }
  updateSendButtonLockState();
}

tabManual.addEventListener("click", () => switchMode("manual"));
tabDynamic.addEventListener("click", () => switchMode("dynamic"));

function renumberManualRows() {
  const cards = manualTaskList.querySelectorAll(".manual-task-card");
  cards.forEach((card, idx) => {
    const label = card.querySelector(".task-num");
    if (label) label.textContent = `Task #${idx + 1} *`;
  });
}

let manualTaskSeq = 0;

function createManualTaskRow(data = {}) {
  manualTaskSeq += 1;
  const rowId = `manual-task-${manualTaskSeq}`;
  const card = document.createElement("div");
  card.className = "manual-task-card";
  card.dataset.taskRowId = rowId;
  card.innerHTML = `
    <div class="manual-task-top">
      <span class="task-num">Task *</span>
      <button type="button" class="btn-remove-row" data-target-id="${rowId}">Remove</button>
    </div>
    <div>
      <input type="text" class="m-task" required placeholder="Task description * (e.g., Fix staging Redis pool timeout)" value="${escapeHtml(data.task || "")}" />
    </div>
    <div class="manual-task-grid">
      <input type="text" class="m-owner" required placeholder="Employee Name * (e.g., Karan)" value="${escapeHtml(data.owner || "")}" />
      <input type="email" class="m-email" required placeholder="Employee Email * (karan@company.com)" value="${escapeHtml(data.ownerEmail || "")}" />
    </div>
    <div class="manual-task-grid">
      <select class="m-priority" required>
        <option value="High" ${data.priority === "High" ? "selected" : ""}>Priority: High</option>
        <option value="Medium" ${!data.priority || data.priority === "Medium" ? "selected" : ""}>Priority: Medium</option>
        <option value="Low" ${data.priority === "Low" ? "selected" : ""}>Priority: Low</option>
      </select>
      <input type="text" class="m-due" required placeholder="Due Date * (e.g., Thursday EOD)" value="${escapeHtml(data.dueDate || "")}" />
    </div>
  `;

  card.querySelectorAll("input, select").forEach((input) => {
    input.addEventListener("input", () => {
      input.classList.remove("is-invalid");
      card.classList.remove("has-error");
      clearFieldInvalid(null, "err-manualTasks");
      updateSendButtonLockState();
    });
    input.addEventListener("change", () => {
      updateSendButtonLockState();
    });
  });

  const removeBtn = card.querySelector(".btn-remove-row");
  removeBtn.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    const targetCard = manualTaskList.querySelector(
      `.manual-task-card[data-task-row-id="${rowId}"]`
    ) || card;

    if (manualTaskList.querySelectorAll(".manual-task-card").length > 1) {
      targetCard.remove();
      renumberManualRows();
    } else {
      const taskEl = targetCard.querySelector(".m-task");
      const ownerEl = targetCard.querySelector(".m-owner");
      const emailEl = targetCard.querySelector(".m-email");
      const prioEl = targetCard.querySelector(".m-priority");
      const dueEl = targetCard.querySelector(".m-due");
      if (taskEl) taskEl.value = "";
      if (ownerEl) ownerEl.value = "";
      if (emailEl) emailEl.value = "";
      if (prioEl) prioEl.value = "Medium";
      if (dueEl) dueEl.value = "";
    }
    updateSendButtonLockState();
  });

  manualTaskList.appendChild(card);
  renumberManualRows();
  updateSendButtonLockState();
}

function validateSharedFields() {
  let valid = true;
  let firstInvalid = null;

  if (!titleInput.value.trim()) {
    setFieldInvalid(titleInput, "err-meetingTitle", "Meeting Title is required.");
    valid = false;
    firstInvalid = firstInvalid || titleInput;
  }

  if (!scheduleInput.value.trim()) {
    setFieldInvalid(scheduleInput, "err-meetingSchedule", "Schedule / Date & Time is required.");
    valid = false;
    firstInvalid = firstInvalid || scheduleInput;
  }

  if (!contextInput.value.trim()) {
    setFieldInvalid(contextInput, "err-teamContext", "Department / Team is required.");
    valid = false;
    firstInvalid = firstInvalid || contextInput;
  }

  const rawRecipients = recipientsInput.value.trim();
  const recipientList = rawRecipients.split(/[,;]+/).map((e) => e.trim()).filter(Boolean);
  if (!rawRecipients || recipientList.length === 0) {
    setFieldInvalid(recipientsInput, "err-recipientEmails", "Team Summary Recipients are required.");
    valid = false;
    firstInvalid = firstInvalid || recipientsInput;
  } else if (!recipientList.every((e) => EMAIL_REGEX.test(e))) {
    setFieldInvalid(recipientsInput, "err-recipientEmails", "Enter valid comma-separated email addresses.");
    valid = false;
    firstInvalid = firstInvalid || recipientsInput;
  }

  return { valid, firstInvalid };
}

function validateAndCollectManualForm() {
  clearAllValidationErrors();
  const shared = validateSharedFields();
  let valid = shared.valid;
  let firstInvalid = shared.firstInvalid;

  if (!manualSummaryInput.value.trim()) {
    setFieldInvalid(manualSummaryInput, "err-manualSummary", "Executive Summary is required.");
    valid = false;
    firstInvalid = firstInvalid || manualSummaryInput;
  }

  const cards = manualTaskList.querySelectorAll(".manual-task-card");
  const items = [];
  let taskErrorMsg = "";

  cards.forEach((card, idx) => {
    const taskEl = card.querySelector(".m-task");
    const ownerEl = card.querySelector(".m-owner");
    const emailEl = card.querySelector(".m-email");
    const prioEl = card.querySelector(".m-priority");
    const dueEl = card.querySelector(".m-due");

    const task = taskEl.value.trim();
    const owner = ownerEl.value.trim();
    const ownerEmail = emailEl.value.trim();
    const priority = prioEl.value;
    const dueDate = dueEl.value.trim();

    let cardHasError = false;
    if (!task) {
      taskEl.classList.add("is-invalid");
      cardHasError = true;
      firstInvalid = firstInvalid || taskEl;
    }
    if (!owner) {
      ownerEl.classList.add("is-invalid");
      cardHasError = true;
      firstInvalid = firstInvalid || ownerEl;
    }
    if (!ownerEmail || !EMAIL_REGEX.test(ownerEmail)) {
      emailEl.classList.add("is-invalid");
      cardHasError = true;
      firstInvalid = firstInvalid || emailEl;
      if (ownerEmail && !EMAIL_REGEX.test(ownerEmail)) {
        taskErrorMsg = `Task #${idx + 1}: Enter a valid Employee Email address.`;
      }
    }
    if (!priority) {
      prioEl.classList.add("is-invalid");
      cardHasError = true;
      firstInvalid = firstInvalid || prioEl;
    }
    if (!dueDate) {
      dueEl.classList.add("is-invalid");
      cardHasError = true;
      firstInvalid = firstInvalid || dueEl;
    }

    if (cardHasError) {
      card.classList.add("has-error");
      valid = false;
      if (!taskErrorMsg) {
        taskErrorMsg = `Task #${idx + 1}: All task fields (Description, Employee Name, Email, Priority, and Due Date) are required.`;
      }
    } else {
      items.push({ task, owner, ownerEmail, priority, dueDate });
    }
  });

  if (taskErrorMsg) {
    setFieldInvalid(null, "err-manualTasks", taskErrorMsg);
  }

  if (!valid) {
    showError("Please fill in all required fields highlighted in red before submitting.");
    if (firstInvalid) firstInvalid.focus();
    return null;
  }

  return items;
}

function validateDynamicForm() {
  clearAllValidationErrors();
  const shared = validateSharedFields();
  let valid = shared.valid;
  let firstInvalid = shared.firstInvalid;

  if (!directoryInput.value.trim()) {
    setFieldInvalid(directoryInput, "err-employeeDirectory", "Employee Email Directory is required.");
    valid = false;
    firstInvalid = firstInvalid || directoryInput;
  }

  if (!notesInput.value.trim()) {
    setFieldInvalid(notesInput, "err-meetingNotes", "Meeting Notes are required.");
    valid = false;
    firstInvalid = firstInvalid || notesInput;
  }

  if (!valid) {
    showError("Please fill in all required fields highlighted in red before submitting.");
    if (firstInvalid) firstInvalid.focus();
    return false;
  }

  return true;
}

addManualRowBtn.addEventListener("click", () => createManualTaskRow());

function sortByPriority(items) {
  return [...items].sort((a, b) => {
    const rankA = PRIORITY_ORDER[a.priority] || 99;
    const rankB = PRIORITY_ORDER[b.priority] || 99;
    return rankA - rankB;
  });
}

function formatPriorityOrderedEmail(record, sortedItems) {
  const { meetingTitle, meetingSchedule, data } = record;
  const lines = [
    "Hi Team,",
    "",
    `Here is the executive recap and priority-ordered action plan from ${meetingTitle}${meetingSchedule ? ` (${meetingSchedule})` : ""}:`,
    "",
    "EXECUTIVE SUMMARY",
    data.executiveSummary
  ];

  if (data.keyDecisions && data.keyDecisions.length > 0) {
    lines.push("", "KEY DECISIONS");
    data.keyDecisions.forEach((decision, idx) => {
      lines.push(`${idx + 1}. ${decision}`);
    });
  }

  lines.push("", "ACTION ITEMS (PRIORITY ORDER: HIGH -> MEDIUM -> LOW)");

  if (!sortedItems.length) {
    lines.push("No action items recorded.");
  } else {
    ["High", "Medium", "Low"].forEach((level) => {
      const group = sortedItems.filter((item) => item.priority === level);
      if (group.length > 0) {
        lines.push("", `[${level.toUpperCase()} PRIORITY]`);
        group.forEach((item, idx) => {
          const emailTag = item.ownerEmail ? ` (${item.ownerEmail})` : "";
          lines.push(`${idx + 1}. ${item.task} — Owner: ${item.owner}${emailTag} | Due: ${item.dueDate}`);
        });
      }
    });
  }

  lines.push(
    "",
    "Please share progress updates or flag any blockers ahead of your scheduled due dates.",
    "",
    "Best regards,"
  );

  return lines.join("\n");
}

function renderMailPill(item, dispatchResult) {
  // Preview only: the server never attempted to send anything.
  if (!dispatchResult) {
    return `<span class="mail-status-pill not-sent" title="Preview only. Click Send Priority Emails to dispatch.">&#9679; Mail Not Sent &middot; Preview only</span>`;
  }

  const emailKey = (item.ownerEmail || "").trim().toLowerCase();
  if (!emailKey) {
    return `<span class="mail-status-pill not-sent" title="No employee email address was found for this task.">&#9679; Mail Not Sent &middot; No email</span>`;
  }

  const entry = (dispatchResult.logs || []).find(
    (l) => l.type === "Employee Assignment" && (l.recipientEmail || "").trim().toLowerCase() === emailKey
  );

  if (!entry) {
    return `<span class="mail-status-pill not-sent" title="No email was dispatched to this address.">&#9679; Mail Not Sent</span>`;
  }

  if (entry.status === "Sent") {
    const preview = entry.previewUrl
      ? ` &middot; <a class="preview-link" href="${escapeHtml(entry.previewUrl)}" target="_blank" rel="noopener noreferrer">Preview</a>`
      : "";
    return `<span class="mail-status-pill sent">&#10003; Mail Sent${preview}</span>`;
  }

  return `<span class="mail-status-pill failed" title="${escapeHtml(entry.error || "Delivery failed")}">&#10007; Mail Failed &middot; ${escapeHtml(entry.error || "see server console")}</span>`;
}

function renderDispatchBanner(dispatchResult) {
  if (!dispatchResult) return "";

  const modeNotice =
    dispatchResult.deliveryMode === "ethereal-sandbox"
      ? "Sent via Test SMTP Sandbox: messages are NOT delivered to real inboxes (configure SMTP_HOST, SMTP_USER & SMTP_PASS in .env for live delivery)."
      : "Delivered via configured SMTP Mail Server.";

  const logsHtml = (dispatchResult.logs || [])
    .map((entry, index) => {
      const right =
        entry.status === "Failed"
          ? `<span style="font-weight:600;color:#b91c1c;">Failed: ${escapeHtml(entry.error || "unknown error")}</span>`
          : entry.previewUrl
          ? `<a class="preview-link" href="${escapeHtml(entry.previewUrl)}" target="_blank" rel="noopener noreferrer">View Sent Email &rarr;</a>`
          : `<span style="font-weight:600;color:#059669;">Delivered</span>`;
      return `
      <li>
        <div>
          <strong>#${index + 1} [${escapeHtml(entry.priorityTier)}]</strong>
          ${escapeHtml(entry.recipientName)} &lt;${escapeHtml(entry.recipientEmail)}&gt;
          <span class="muted">(${entry.taskCount} ${entry.taskCount === 1 ? "task" : "tasks"})</span>
        </div>
        <div>${right}</div>
      </li>`;
    })
    .join("");

  const failed = dispatchResult.failedCount || 0;
  const failedNote = failed ? ` &middot; <span style="color:#b91c1c;">${failed} failed</span>` : "";

  return `
    <div class="dispatch-banner">
      <h4>Dispatched ${dispatchResult.sentCount} ${dispatchResult.sentCount === 1 ? "Email" : "Emails"} in Priority Order (High &rarr; Medium &rarr; Low)${failedNote}</h4>
      <p style="margin: 0 0 10px; font-size: 0.82rem;">${escapeHtml(modeNotice)}</p>
      <ul class="dispatch-log-list">${logsHtml}</ul>
    </div>
  `;
}

function renderRun(record) {
  const { data, meetingTitle, meetingSchedule, teamContext, recipientEmails, mode, dispatchResult } = record;
  const sortedItems = sortByPriority(data.actionItems || []);

  const highCount = sortedItems.filter((i) => i.priority === "High").length;
  const medCount = sortedItems.filter((i) => i.priority === "Medium").length;
  const lowCount = sortedItems.filter((i) => i.priority === "Low").length;

  const decisionsHtml =
    data.keyDecisions && data.keyDecisions.length
      ? `<div class="section-block">
          <div class="section-label"><h3>Key Decisions</h3></div>
          <ul class="decision-list">${data.keyDecisions
            .map(
              (d) => `<li><span class="decision-check">&#10003;</span><span>${escapeHtml(d)}</span></li>`
            )
            .join("")}</ul>
        </div>`
      : "";

  const actionRowsHtml = sortedItems.length
    ? `<div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th style="width: 110px;">Priority</th>
              <th>Action Item</th>
              <th style="width: 195px;">Assigned Employee</th>
              <th style="width: 135px;">Target Date</th>
            </tr>
          </thead>
          <tbody>
            ${sortedItems
              .map(
                (item) => `<tr>
                  <td><span class="badge-priority ${escapeHtml(item.priority)}">${escapeHtml(item.priority)}</span></td>
                  <td>${escapeHtml(item.task)}</td>
                  <td>
                    <strong>${escapeHtml(item.owner)}</strong>
                    ${item.ownerEmail ? `<span class="owner-email">${escapeHtml(item.ownerEmail)}</span>` : ""}
                    ${renderMailPill(item, dispatchResult)}
                  </td>
                  <td>${escapeHtml(item.dueDate)}</td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>`
    : `<p class="muted">No action items recorded.</p>`;

  const emailSubject = data.followUpEmail?.subject || `Action Plan: ${meetingTitle}`;
  const emailBody = formatPriorityOrderedEmail(record, sortedItems);
  const fullEmailClipboard = `Subject: ${emailSubject}\n\n${emailBody}`;

  const matchedEmployeeEmails = [
    ...new Set(sortedItems.map((i) => i.ownerEmail).filter(Boolean))
  ];
  const allRecipientsDisplay = [
    ...matchedEmployeeEmails,
    ...(recipientEmails ? [recipientEmails] : [])
  ].join(", ");

  const metaParts = [mode, meetingSchedule, teamContext].filter(Boolean).map(escapeHtml).join(" · ");

  outputPanel.innerHTML = `
    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">${escapeHtml(meetingTitle)}</h2>
          <p class="card-subtitle">${metaParts || "Executive Briefing & Priority Dispatch"}</p>
        </div>
        <div class="btn-row" style="margin-top: 0;">
          <button type="button" class="btn-secondary" id="copyEmailBtn">Copy Summary</button>
        </div>
      </div>

      <div id="dispatchFeedback">${renderDispatchBanner(dispatchResult)}</div>

      <div class="kpi-strip">
        <div class="kpi-box">
          <div class="kpi-label">Total Actions</div>
          <div class="kpi-value">${sortedItems.length}</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-label">High Priority</div>
          <div class="kpi-value high">${highCount}</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-label">Medium Priority</div>
          <div class="kpi-value med">${medCount}</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-label">Low Priority</div>
          <div class="kpi-value low">${lowCount}</div>
        </div>
      </div>

      <div class="section-block" style="margin-top: 0;">
        <div class="section-label">
          <h3>Executive Summary</h3>
        </div>
        <div class="summary-box">${escapeHtml(data.executiveSummary)}</div>
      </div>

      ${decisionsHtml}

      <div class="section-block">
        <div class="section-label">
          <h3>Assigned Tasks (Dispatch Order: High &rarr; Medium &rarr; Low)</h3>
        </div>
        ${actionRowsHtml}
      </div>

      <div class="section-block">
        <div class="section-label">
          <h3>Follow-Up Email Preview (Ordered High &rarr; Medium &rarr; Low)</h3>
        </div>
        <div class="email-card">
          <div class="email-meta">
            ${allRecipientsDisplay ? `<div><strong>Recipients:</strong> ${escapeHtml(allRecipientsDisplay)}</div>` : ""}
            <div><strong>Subject:</strong> ${escapeHtml(emailSubject)}</div>
          </div>
          <pre class="email-body">${escapeHtml(emailBody)}</pre>
        </div>
      </div>
    </section>
  `;

  const copyBtn = document.getElementById("copyEmailBtn");
  copyBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(fullEmailClipboard);
      copyBtn.textContent = "Copied";
      setTimeout(() => {
        copyBtn.textContent = "Copy Summary";
      }, 1500);
    } catch {
      copyBtn.textContent = "Copy Failed";
    }
  });
}

async function submitManualForm(sendImmediately) {
  if (isSendingInProgress) return;

  const fp = buildManualFingerprint();
  if (sendImmediately && dispatchedFingerprints.has(fp)) {
    showError("Priority emails for this exact form data were already sent. Modify fields or click Reset to send a new batch.");
    return;
  }

  const actionItems = validateAndCollectManualForm();
  if (!actionItems) return;

  isSendingInProgress = true;
  manualPreviewBtn.disabled = true;
  updateSendButtonLockState();

  try {
    const res = await fetch("/api/workflow/manual", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        meetingTitle: titleInput.value.trim(),
        meetingSchedule: scheduleInput.value.trim(),
        teamContext: contextInput.value.trim(),
        recipientEmails: recipientsInput.value.trim(),
        executiveSummary: manualSummaryInput.value.trim(),
        keyDecisions: [],
        actionItems,
        sendImmediately
      })
    });

    const payload = await res.json();
    if (!res.ok) {
      throw new Error(payload.error || "Unable to submit Manual Form.");
    }
    log("Manual form response", { sendImmediately, dispatch: payload.dispatchResult });

    if (sendImmediately) {
      dispatchedFingerprints.add(fp);
    }

    renderRun(payload);
    await refreshStatusAndHistory();
  } catch (err) {
    console.error("[meeting-app] Manual form failed:", err);
    showError(err.message);
  } finally {
    isSendingInProgress = false;
    manualPreviewBtn.disabled = false;
    updateSendButtonLockState();
  }
}

async function submitDynamicForm(sendImmediately) {
  if (isSendingInProgress) return;

  const fp = buildDynamicFingerprint();
  if (sendImmediately && dispatchedFingerprints.has(fp)) {
    showError("Priority emails for this exact form data were already sent. Modify fields or click Reset to send a new batch.");
    return;
  }

  if (!validateDynamicForm()) return;

  isSendingInProgress = true;
  dynamicPreviewBtn.disabled = true;
  updateSendButtonLockState();

  try {
    const res = await fetch("/api/workflow/process", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        meetingTitle: titleInput.value.trim(),
        meetingSchedule: scheduleInput.value.trim(),
        teamContext: contextInput.value.trim(),
        employeeDirectory: directoryInput.value.trim(),
        recipientEmails: recipientsInput.value.trim(),
        meetingNotes: notesInput.value.trim(),
        sendImmediately
      })
    });

    const payload = await res.json();
    if (!res.ok) {
      throw new Error(payload.error || "Unable to process Dynamic Form.");
    }
    log("Dynamic form response", { sendImmediately, dispatch: payload.dispatchResult });

    if (sendImmediately) {
      dispatchedFingerprints.add(fp);
    }

    renderRun(payload);
    await refreshStatusAndHistory();
  } catch (err) {
    console.error("[meeting-app] Dynamic form failed:", err);
    showError(err.message);
  } finally {
    isSendingInProgress = false;
    dynamicPreviewBtn.disabled = false;
    updateSendButtonLockState();
  }
}

manualForm.addEventListener("submit", (e) => {
  e.preventDefault();
  submitManualForm(true);
});

manualPreviewBtn.addEventListener("click", () => submitManualForm(false));

dynamicForm.addEventListener("submit", (e) => {
  e.preventDefault();
  submitDynamicForm(true);
});

dynamicPreviewBtn.addEventListener("click", () => submitDynamicForm(false));

clearManualBtn.addEventListener("click", () => {
  titleInput.value = "";
  scheduleInput.value = "";
  contextInput.value = "";
  recipientsInput.value = "";
  manualSummaryInput.value = "";
  manualTaskList.innerHTML = "";
  createManualTaskRow();
  clearAllValidationErrors();
  updateSendButtonLockState();
});

clearDynamicBtn.addEventListener("click", () => {
  titleInput.value = "";
  scheduleInput.value = "";
  contextInput.value = "";
  recipientsInput.value = "";
  directoryInput.value = "";
  notesInput.value = "";
  clearAllValidationErrors();
  updateSendButtonLockState();
});

function renderHistory(items) {
  historyCount.textContent = `${items.length} saved`;
  if (!items.length) {
    historyList.innerHTML = `<p class="muted" style="margin: 10px 0 0;">No meetings processed yet.</p>`;
    return;
  }

  historyList.innerHTML = items
    .map(
      (item, index) => `
      <div class="history-item" data-index="${index}">
        <div>
          <div class="history-title">${escapeHtml(item.meetingTitle)}</div>
          <div class="history-meta">${escapeHtml(item.mode || "Session")} · ${escapeHtml(item.meetingSchedule || new Date(item.createdAt).toLocaleTimeString())}</div>
        </div>
        <span class="count-chip">${item.data.actionItems.length} actions</span>
      </div>`
    )
    .join("");

  historyList.querySelectorAll(".history-item").forEach((el) => {
    el.addEventListener("click", () => {
      const idx = Number(el.getAttribute("data-index"));
      if (items[idx]) {
        clearAllValidationErrors();
        renderRun(items[idx]);
      }
    });
  });
}

async function refreshStatusAndHistory() {
  try {
    const [healthRes, histRes] = await Promise.all([
      fetch("/api/health"),
      fetch("/api/workflow/history")
    ]);

    if (healthRes.ok) {
      const health = await healthRes.json();
      if (serviceStatus && serviceStatus.classList) serviceStatus.classList.add("ready");
      if (serviceStatusText) {
        serviceStatusText.textContent = health.configured
          ? "Dynamic + Manual Ready"
          : "Manual Form Ready";
      }

      if (health.smtpConfigured) {
        if (smtpStatus && smtpStatus.classList) smtpStatus.classList.add("ready");
        if (smtpStatusText) smtpStatusText.textContent = "SMTP Mail Ready";
      } else {
        if (smtpStatus && smtpStatus.classList) smtpStatus.classList.remove("ready");
        if (smtpStatusText) smtpStatusText.textContent = "Test Mail Sandbox";
      }
    }

    if (histRes.ok) {
      const hist = await histRes.json();
      renderHistory(hist.items || []);
    }
  } catch (err) {
    console.error("[meeting-app] Status refresh failed:", err);
    if (serviceStatus && serviceStatus.classList) serviceStatus.classList.remove("ready");
    if (serviceStatusText) serviceStatusText.textContent = "Server Offline";
    if (smtpStatus && smtpStatus.classList) smtpStatus.classList.remove("ready");
    if (smtpStatusText) smtpStatusText.textContent = "Mail Offline";
  }
}

createManualTaskRow();
createManualTaskRow();
refreshStatusAndHistory();
updateSendButtonLockState();
