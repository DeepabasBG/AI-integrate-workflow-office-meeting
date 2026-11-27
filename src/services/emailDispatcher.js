const nodemailer = require("nodemailer");
const config = require("../config");
const logger = require("../utils/logger");
const { AppError } = require("../utils/errors");
const { escapeHtml } = require("../utils/html");
const { PRIORITY_RANK, sortActionItemsByPriority } = require("../utils/priority");
const { splitEmails } = require("../utils/validators");

let cachedSandbox = null;

function isRealSmtpConfigured() {
  return config.smtp.isConfigured;
}

async function createMailTransport() {
  if (isRealSmtpConfigured()) {
    return {
      transporter: nodemailer.createTransport({
        host: config.smtp.host,
        port: config.smtp.port,
        secure: config.smtp.secure,
        auth: { user: config.smtp.user, pass: config.smtp.pass }
      }),
      mode: "smtp",
      fromAddress: config.smtp.from || config.smtp.user
    };
  }

  // Reuse one Ethereal account instead of creating a new one per dispatch.
  if (!cachedSandbox) {
    try {
      const testAccount = await nodemailer.createTestAccount();
      cachedSandbox = {
        transporter: nodemailer.createTransport({
          host: "smtp.ethereal.email",
          port: 587,
          secure: false,
          auth: { user: testAccount.user, pass: testAccount.pass }
        }),
        mode: "ethereal-sandbox",
        fromAddress: `"Meeting Operations" <${testAccount.user}>`
      };
      logger.info("Ethereal test mailbox created", { user: testAccount.user });
    } catch (err) {
      throw new AppError(`Could not create Ethereal test mailbox (internet required): ${err.message}`, 502);
    }
  }
  return cachedSandbox;
}

function buildEmployeeTaskEmailHtml({ meetingTitle, meetingSchedule, owner, items }) {
  const badgeColors = {
    High: "background:#fee2e2;color:#991b1b;border:1px solid #fecaca;",
    Medium: "background:#fef3c7;color:#92400e;border:1px solid #fde68a;",
    Low: "background:#dcfce7;color:#166534;border:1px solid #bbf7d0;"
  };

  const rowsHtml = items
    .map(
      (item) => `
      <tr>
        <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;">
          <span style="display:inline-block;padding:2px 9px;border-radius:999px;font-size:12px;font-weight:700;${badgeColors[item.priority] || badgeColors.Medium}">
            ${escapeHtml(item.priority.toUpperCase())}
          </span>
        </td>
        <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;color:#0f172a;">${escapeHtml(item.task)}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;color:#334155;font-weight:600;">${escapeHtml(item.dueDate)}</td>
      </tr>`
    )
    .join("");

  return `
    <div style="font-family:Inter,-apple-system,BlinkMacSystemFont,\x27Segoe UI\x27,Roboto,sans-serif;max-width:640px;margin:0 auto;color:#0f172a;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
      <div style="background:#0f172a;color:#ffffff;padding:20px 24px;">
        <h2 style="margin:0;font-size:18px;">Action Items Assigned: ${escapeHtml(meetingTitle)}</h2>
        ${meetingSchedule ? `<p style="margin:4px 0 0;font-size:13px;color:#cbd5e1;">${escapeHtml(meetingSchedule)}</p>` : ""}
      </div>
      <div style="padding:22px 24px;">
        <p style="margin-top:0;">Hi <strong>${escapeHtml(owner)}</strong>,</p>
        <p>You have been assigned the following action items from <strong>${escapeHtml(meetingTitle)}</strong>, ordered strictly by priority (<strong>High &rarr; Medium &rarr; Low</strong>):</p>
        <table style="width:100%;border-collapse:collapse;font-size:14px;border:1px solid #e2e8f0;border-radius:8px;">
          <thead>
            <tr style="background:#f8fafc;text-align:left;">
              <th style="padding:10px 12px;border-bottom:1px solid #e2e8f0;">Priority</th>
              <th style="padding:10px 12px;border-bottom:1px solid #e2e8f0;">Task</th>
              <th style="padding:10px 12px;border-bottom:1px solid #e2e8f0;">Due Date</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <p style="margin-top:18px;font-size:13px;color:#475569;">Please reply with progress updates or escalate any blockers ahead of your due dates.</p>
      </div>
    </div>
  `;
}

function buildEmployeeTaskEmailText({ meetingTitle, meetingSchedule, owner, items }) {
  const lines = [
    `Hi ${owner},`,
    "",
    `You have been assigned the following action items from ${meetingTitle}${meetingSchedule ? ` (${meetingSchedule})` : ""}, ordered by priority (High -> Medium -> Low):`,
    ""
  ];
  items.forEach((item, idx) => {
    lines.push(`${idx + 1}. [${item.priority.toUpperCase()} PRIORITY] ${item.task} (Due: ${item.dueDate})`);
  });
  lines.push("", "Please reply with progress updates or escalate any blockers ahead of your due dates.");
  return lines.join("\n");
}

/** Sends one mail and ALWAYS returns a log entry (Sent or Failed); never throws. */
async function sendOne(transporter, mode, mailOptions, logBase) {
  try {
    const info = await transporter.sendMail(mailOptions);
    const entry = {
      ...logBase,
      status: "Sent",
      messageId: info.messageId,
      previewUrl: mode === "ethereal-sandbox" ? nodemailer.getTestMessageUrl(info) || null : null
    };
    logger.info("Email sent", { to: logBase.recipientEmail, subject: mailOptions.subject, messageId: info.messageId });
    return entry;
  } catch (err) {
    logger.error("Email failed", { to: logBase.recipientEmail, subject: mailOptions.subject, message: err.message });
    return { ...logBase, status: "Failed", error: err.message, messageId: null, previewUrl: null };
  }
}

async function dispatchPriorityEmails({ meetingTitle, meetingSchedule, recipientEmails, actionItems, followUpEmail }) {
  const sortedItems = sortActionItemsByPriority(actionItems || []);

  const employeeBuckets = new Map();
  const skippedItems = [];

  for (const item of sortedItems) {
    const email = (item.ownerEmail || "").trim();
    if (!email || !email.includes("@")) {
      skippedItems.push({ task: item.task, owner: item.owner });
      continue;
    }
    const key = email.toLowerCase();
    if (!employeeBuckets.has(key)) {
      employeeBuckets.set(key, {
        email,
        owner: item.owner || email,
        highestRank: PRIORITY_RANK[item.priority] || 99,
        items: []
      });
    }
    employeeBuckets.get(key).items.push(item);
  }

  const orderedRecipients = [...employeeBuckets.values()].sort((a, b) => a.highestRank - b.highestRank);
  const summaryRecipients = splitEmails(recipientEmails).filter((e) => e.includes("@"));

  if (orderedRecipients.length === 0 && summaryRecipients.length === 0) {
    throw new AppError(
      "No valid employee email addresses or follow-up recipients found. Add employee emails before dispatching.",
      400
    );
  }

  const { transporter, mode, fromAddress } = await createMailTransport();
  logger.info("Dispatching emails", {
    mode,
    employees: orderedRecipients.length,
    summaryRecipients: summaryRecipients.length
  });

  const logs = [];

  for (const recipient of orderedRecipients) {
    const topPriority = recipient.items[0]?.priority || "Medium";
    const common = { meetingTitle, meetingSchedule, owner: recipient.owner, items: recipient.items };

    logs.push(
      await sendOne(
        transporter,
        mode,
        {
          from: fromAddress,
          to: recipient.email,
          subject: `[${topPriority.toUpperCase()} PRIORITY] Action Items: ${meetingTitle}`,
          text: buildEmployeeTaskEmailText(common),
          html: buildEmployeeTaskEmailHtml(common)
        },
        {
          type: "Employee Assignment",
          priorityTier: topPriority,
          recipientName: recipient.owner,
          recipientEmail: recipient.email,
          taskCount: recipient.items.length
        }
      )
    );
  }

  if (summaryRecipients.length > 0) {
    logs.push(
      await sendOne(
        transporter,
        mode,
        {
          from: fromAddress,
          to: summaryRecipients.join(", "),
          subject: followUpEmail?.subject || `Action Plan & Recap: ${meetingTitle}`,
          text: followUpEmail?.body || ""
        },
        {
          type: "Team Executive Recap",
          priorityTier: "All (High → Medium → Low)",
          recipientName: "Team Distribution",
          recipientEmail: summaryRecipients.join(", "),
          taskCount: sortedItems.length
        }
      )
    );
  }

  const sentCount = logs.filter((l) => l.status === "Sent").length;
  const failedCount = logs.length - sentCount;
  logger.info("Dispatch finished", { sentCount, failedCount, skipped: skippedItems.length });

  return {
    deliveryMode: mode,
    sentCount,
    failedCount,
    skippedUnassignedCount: skippedItems.length,
    skippedItems,
    logs
  };
}

module.exports = { dispatchPriorityEmails, isRealSmtpConfigured };
