const logger = require("../utils/logger");
const asyncHandler = require("../utils/asyncHandler");
const { AppError } = require("../utils/errors");
const { validateManualPayload, validateDynamicPayload } = require("../utils/validators");
const { sortActionItemsByPriority } = require("../utils/priority");
const { runMeetingWorkflow, buildManualWorkflow } = require("../services/cohereWorkflow");
const { dispatchPriorityEmails } = require("../services/emailDispatcher");
const { addRecord, createId } = require("../services/history.service");

const str = (v) => String(v || "").trim();

const processManual = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const payload = {
    meetingTitle: str(body.meetingTitle),
    meetingSchedule: str(body.meetingSchedule),
    teamContext: str(body.teamContext),
    recipientEmails: str(body.recipientEmails),
    executiveSummary: str(body.executiveSummary),
    keyDecisions: Array.isArray(body.keyDecisions)
      ? body.keyDecisions.map(str).filter(Boolean)
      : typeof body.keyDecisions === "string"
      ? body.keyDecisions.split(/\n+/).map(str).filter(Boolean)
      : [],
    manualItems: Array.isArray(body.actionItems) ? body.actionItems : []
  };
  const sendImmediately = Boolean(body.sendImmediately);

  logger.info("Manual workflow started", {
    meetingTitle: payload.meetingTitle,
    taskCount: payload.manualItems.length,
    sendImmediately
  });

  const validationError = validateManualPayload(payload);
  if (validationError) throw new AppError(validationError, 400);

  const data = buildManualWorkflow(payload);

  let dispatchResult = null;
  if (sendImmediately) {
    dispatchResult = await dispatchPriorityEmails({
      meetingTitle: payload.meetingTitle,
      meetingSchedule: payload.meetingSchedule,
      recipientEmails: payload.recipientEmails,
      actionItems: data.actionItems,
      followUpEmail: data.followUpEmail
    });
  } else {
    logger.info("Manual workflow is preview only: no emails dispatched");
  }

  const record = addRecord({
    id: createId(),
    mode: "Manual Form",
    createdAt: new Date().toISOString(),
    meetingTitle: payload.meetingTitle,
    meetingSchedule: payload.meetingSchedule,
    recipientEmails: payload.recipientEmails,
    teamContext: payload.teamContext,
    data,
    dispatchResult
  });

  res.json(record);
});

const processDynamic = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const payload = {
    meetingTitle: str(body.meetingTitle),
    meetingSchedule: str(body.meetingSchedule),
    recipientEmails: str(body.recipientEmails),
    employeeDirectory: str(body.employeeDirectory),
    teamContext: str(body.teamContext),
    meetingNotes: str(body.meetingNotes)
  };
  const sendImmediately = Boolean(body.sendImmediately);

  logger.info("Dynamic workflow started", {
    meetingTitle: payload.meetingTitle,
    notesLength: payload.meetingNotes.length,
    sendImmediately
  });

  const validationError = validateDynamicPayload(payload);
  if (validationError) throw new AppError(validationError, 400);

  const result = await runMeetingWorkflow(payload);

  let dispatchResult = null;
  if (sendImmediately) {
    dispatchResult = await dispatchPriorityEmails({
      meetingTitle: payload.meetingTitle,
      meetingSchedule: payload.meetingSchedule,
      recipientEmails: payload.recipientEmails,
      actionItems: result.data.actionItems,
      followUpEmail: result.data.followUpEmail
    });
  } else {
    logger.info("Dynamic workflow is preview only: no emails dispatched");
  }

  const record = addRecord({
    id: createId(),
    mode: "Dynamic Form",
    createdAt: new Date().toISOString(),
    meetingTitle: payload.meetingTitle,
    meetingSchedule: payload.meetingSchedule,
    recipientEmails: payload.recipientEmails,
    employeeDirectory: payload.employeeDirectory,
    teamContext: payload.teamContext,
    data: result.data,
    dispatchResult
  });

  res.json(record);
});

const sendEmails = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const actionItems = Array.isArray(body.actionItems) ? sortActionItemsByPriority(body.actionItems) : [];

  logger.info("Send-emails called", { meetingTitle: str(body.meetingTitle), actionCount: actionItems.length });

  const dispatchResult = await dispatchPriorityEmails({
    meetingTitle: str(body.meetingTitle),
    meetingSchedule: str(body.meetingSchedule),
    recipientEmails: str(body.recipientEmails),
    actionItems,
    followUpEmail: body.followUpEmail || {}
  });

  res.json(dispatchResult);
});

module.exports = { processManual, processDynamic, sendEmails };
