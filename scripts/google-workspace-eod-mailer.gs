/**
 * Solari Staffing ERP — Dedicated Reporting EOD Mailer (Google Workspace Bridge)
 *
 * IMPORTANT: Deploy this as a SEPARATE Google Apps Script project from the
 * Independent Contractor Agreement Bridge (signed in as jp@solaristaffing.com).
 *
 * Setup (2 minutes, no recipient verification required):
 * 1. Sign into Google as jp@solaristaffing.com and open https://script.new
 * 2. Paste this entire file and save as "Solari Reporting EOD Mailer".
 * 3. Deploy -> New deployment -> Type: Web app
 *    - Execute as: Me (jp@solaristaffing.com)
 *    - Who has access: Anyone
 * 4. Copy the Web App URL (https://script.google.com/macros/s/.../exec) and paste it
 *    into Solari ERP -> Client Reporting -> Send / Schedule EOD -> Dedicated EOD Mailer URL.
 */

var SENDER_EMAIL = 'jp@solaristaffing.com';
var SENDER_NAME = 'JP Zapanta · Solari Staffing Reporting';

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return jsonOut({
    ok: true,
    service: 'Solari Reporting EOD Mailer',
    supportsEodEmail: true,
    senderEmail: SENDER_EMAIL
  });
}

function doPost(e) {
  try {
    var payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (payload && payload.contractMode) {
      return jsonOut({
        ok: false,
        error: 'This endpoint is the Dedicated Reporting EOD Mailer only and does not process contractor agreements.'
      });
    }

    var emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    var toList = Array.isArray(payload.recipients) && payload.recipients.length
      ? payload.recipients
      : (typeof payload.recipients === 'string' ? payload.recipients.split(/[,;\n\r]+/) : ['jp@solaristaffing.com']);
    var seenTo = {};
    var cleanTo = [];
    toList.forEach(function (r) {
      var em = String(r || '').trim().toLowerCase();
      if (em && emailRe.test(em) && !seenTo[em]) {
        seenTo[em] = true;
        cleanTo.push(em);
      }
    });
    if (!cleanTo.length) {
      return jsonOut({
        ok: false,
        emailSent: false,
        error: 'No valid recipient email addresses provided.'
      });
    }

    var dateKey = String(payload.dateKey || Utilities.formatDate(new Date(), 'America/Los_Angeles', 'yyyy-MM-dd'));
    var defaultTitle = payload.workflowId === 'ipermit-final-inspection'
      ? 'iPermit Final Inspection - End of Day Report - '
      : 'iPermit Invoice - End of Day Report - ';
    var subject = String(payload.subject || (defaultTitle + dateKey));
    var plainText = String(payload.plainText || payload.text || subject);
    var htmlBody = String(payload.htmlBody || payload.html || '');
    var requestedSender = String(payload.senderEmail || SENDER_EMAIL).trim() || SENDER_EMAIL;

    var mailOpts = {
      name: SENDER_NAME,
      replyTo: requestedSender
    };
    if (htmlBody) {
      mailOpts.htmlBody = htmlBody;
    }

    try {
      var activeEmail = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
      var aliases = GmailApp.getAliases ? (GmailApp.getAliases() || []).map(function (a) { return String(a || '').toLowerCase(); }) : [];
      var targetLc = requestedSender.toLowerCase();
      if (targetLc && (activeEmail === targetLc || aliases.indexOf(targetLc) !== -1)) {
        mailOpts.from = requestedSender;
      }
    } catch (_aliasErr) {}

    var sentTo = [];
    var failedTo = [];
    try {
      GmailApp.sendEmail(cleanTo.join(','), subject, plainText, mailOpts);
      sentTo = cleanTo.slice();
    } catch (batchErr) {
      if (cleanTo.length > 1) {
        cleanTo.forEach(function (addr) {
          try {
            GmailApp.sendEmail(addr, subject, plainText, mailOpts);
            sentTo.push(addr);
          } catch (oneErr) {
            failedTo.push(addr + ' (' + String((oneErr && oneErr.message) || oneErr) + ')');
          }
        });
      } else {
        throw batchErr;
      }
    }

    return jsonOut({
      ok: sentTo.length > 0,
      emailSent: sentTo.length > 0,
      service: 'Solari Reporting EOD Mailer',
      provider: 'google_workspace_eod_mailer',
      senderEmail: mailOpts.from || Session.getActiveUser().getEmail() || requestedSender,
      recipients: sentTo,
      failedRecipients: failedTo,
      dateKey: dateKey
    });
  } catch (err) {
    return jsonOut({
      ok: false,
      emailSent: false,
      error: (err && err.message) ? err.message : String(err)
    });
  }
}
