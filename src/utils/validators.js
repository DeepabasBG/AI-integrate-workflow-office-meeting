const config = require("../config");

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidEmail(value) {
  return EMAIL_REGEX.test(String(value || "").trim());
}

function splitEmails(raw) {
  return String(raw || "")
    .split(/[,;]+/)
    .map((e) => e.trim())
    .filter(Boolean);
}

function isValidEmailList(raw) {
  const list = splitEmails(raw);
  return list.length > 0 && list.every(isValidEmail);
}

/** Returns an error message string, or null when valid. */
function validateManualPayload(p) {
  if (!p.meetingTitle || !p.meetingSchedule || !p.teamContext || !p.recipientEmails || !p.executiveSummary) {
    return "Meeting Title, Schedule, Department, Team Summary Recipients, and Executive Summary are required.";
  }
  if (!isValidEmailList(p.recipientEmails)) {
    return "Please provide valid comma-separated email addresses in Team Summary Recipients.";
  }
  if (p.manualItems.length === 0) {
    return "At least one complete Employee Task assignment is required.";
  }
  for (let i = 0; i < p.manualItems.length; i++) {
    const item = p.manualItems[i] || {};
    const fields = ["task", "owner", "ownerEmail", "priority", "dueDate"].map((k) =>
      String(item[k] || "").trim()
    );
    if (fields.some((f) => !f)) {
      return `Task #${i + 1}: All task fields (Description, Employee Name, Email, Priority, and Due Date) are required.`;
    }
    if (!isValidEmail(fields[2])) {
      return `Task #${i + 1}: Please enter a valid Employee Email address.`;
    }
  }
  return null;
}

function validateDynamicPayload(p) {
  if (
    !p.meetingTitle || !p.meetingSchedule || !p.teamContext ||
    !p.recipientEmails || !p.employeeDirectory || !p.meetingNotes
  ) {
    return "All fields are required (Meeting Title, Schedule, Department, Team Summary Recipients, Employee Email Directory, and Meeting Notes).";
  }
  if (!isValidEmailList(p.recipientEmails)) {
    return "Please provide valid comma-separated email addresses in Team Summary Recipients.";
  }
  if (p.meetingNotes.length > config.maxNotesLength) {
    return `Meeting notes exceed the maximum length of ${config.maxNotesLength} characters.`;
  }
  return null;
}

module.exports = { isValidEmail, isValidEmailList, splitEmails, validateManualPayload, validateDynamicPayload };
