/**
 * SOLARI STAFFING ERP — Google Workspace Contract Doc + Automated Email Bridge (Option A)
 * Deploy as Web App in script.google.com (Execute as: Me | Who has access: Anyone)
 * Generates a styled Google Doc & PDF matching the Formal Contract PDF + DOCX Template 1:1.
 */
var DEFAULT_FOLDER_NAME = 'Solari Contractor Agreements';
var SENDER_EMAIL = 'jp@solaristaffing.com';
var SENDER_NAME = 'JP Zapanta · Solari Staffing Recruitment';
var COMPANY_CC_EMAILS = ['daryl@solaristaffing.com', 'jp@solaristaffing.com'];
var LOGO_URL = 'https://erp.solaristaffing.net/assets/solari-logo.png';

function buildCcString(primaryRecipient, extraList, senderAddress) {
  var excludePrimary = String(primaryRecipient || '').trim().toLowerCase();
  var excludeSender = String(senderAddress || '').trim().toLowerCase();
  var seen = {};
  var out = [];
  var pool = (Array.isArray(extraList) && extraList.length ? extraList : COMPANY_CC_EMAILS).concat(COMPANY_CC_EMAILS);
  for (var i = 0; i < pool.length; i++) {
    var em = String(pool[i] || '').trim();
    var low = em.toLowerCase();
    if (em && low.indexOf('@') !== -1 && low !== excludePrimary && low !== excludeSender && !seen[low]) {
      seen[low] = true;
      out.push(em);
    }
  }
  return out.join(',');
}

function applySenderOptions(mailOpts, requestedSender) {
  var sender = String(requestedSender || SENDER_EMAIL).trim() || SENDER_EMAIL;
  mailOpts.name = SENDER_NAME;
  mailOpts.replyTo = sender;
  try {
    var activeEmail = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
    var aliases = GmailApp.getAliases ? (GmailApp.getAliases() || []).map(function (a) { return String(a || '').toLowerCase(); }) : [];
    var targetLc = sender.toLowerCase();
    if (targetLc && (activeEmail === targetLc || aliases.indexOf(targetLc) !== -1)) {
      mailOpts.from = sender;
    }
  } catch (_aliasErr) {}
  return mailOpts;
}

function getOrCreateContractsFolder(explicitFolderId) {
  if (explicitFolderId) {
    try { return DriveApp.getFolderById(explicitFolderId); } catch (_) {}
  }
  var iter = DriveApp.getFoldersByName(DEFAULT_FOLDER_NAME);
  if (iter.hasNext()) return iter.next();
  var folder = DriveApp.createFolder(DEFAULT_FOLDER_NAME);
  try { folder.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (_) {}
  return folder;
}

function doGet() {
  return ContentService.createTextOutput(JSON.stringify({
    ok: true,
    service: 'Solari Contractor Agreement Bridge',
    senderEmail: SENDER_EMAIL,
    folder: DEFAULT_FOLDER_NAME
  })).setMimeType(ContentService.MimeType.JSON);
}

function styleText(el, opts) {
  if (!el) return;
  if (opts.font) el.setFontFamily(opts.font);
  if (opts.size) el.setFontSize(opts.size);
  if (opts.bold !== undefined) el.setBold(opts.bold);
  if (opts.italic !== undefined) el.setItalic(opts.italic);
  if (opts.color) el.setForegroundColor(opts.color);
  if (opts.bg) el.setBackgroundColor(opts.bg);
}

function addSectionTitle(body, text) {
  var p = body.appendParagraph(text);
  p.setSpacingBefore(12);
  p.setSpacingAfter(4);
  p.setLineSpacing(1.25);
  var t = p.editAsText();
  styleText(t, { font: 'Arial', size: 10.5, bold: true, color: '#991b1b' });
  return p;
}

function addBodyPara(body, text, boldPrefix) {
  var p = body.appendParagraph(boldPrefix ? (boldPrefix + ' ' + text) : text);
  p.setSpacingBefore(0);
  p.setSpacingAfter(6);
  p.setLineSpacing(1.38);
  p.setAlignment(DocumentApp.HorizontalAlignment.JUSTIFY);
  var t = p.editAsText();
  styleText(t, { font: 'Georgia', size: 10, bold: false, color: '#111827' });
  if (boldPrefix) {
    t.setBold(0, boldPrefix.length - 1, true);
  }
  return p;
}

function addBulletPara(body, boldLabel, restText) {
  var full = '\u2022  ' + (boldLabel ? (boldLabel + ' ') : '') + restText;
  var p = body.appendParagraph(full);
  p.setIndentStart(14);
  p.setSpacingBefore(0);
  p.setSpacingAfter(4);
  p.setLineSpacing(1.35);
  p.setAlignment(DocumentApp.HorizontalAlignment.JUSTIFY);
  var t = p.editAsText();
  styleText(t, { font: 'Georgia', size: 9.8, bold: false, color: '#111827' });
  if (boldLabel) {
    t.setBold(3, 3 + boldLabel.length - 1, true);
  }
  return p;
}

function addStyledTableCell(cell, text, opts) {
  cell.setPaddingTop(6);
  cell.setPaddingBottom(6);
  cell.setPaddingLeft(9);
  cell.setPaddingRight(9);
  if (opts.bg) cell.setBackgroundColor(opts.bg);
  if (opts.vAlign) cell.setVerticalAlignment(opts.vAlign);
  var p = cell.getChild(0).asParagraph();
  p.setText(text);
  p.setSpacingBefore(0);
  p.setSpacingAfter(0);
  p.setLineSpacing(1.3);
  if (opts.align) p.setAlignment(opts.align);
  styleText(p.editAsText(), {
    font: opts.font || 'Arial',
    size: opts.size || 9.5,
    bold: !!opts.bold,
    italic: !!opts.italic,
    color: opts.color || '#111827'
  });
}

function doPost(e) {
  try {
    var payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (String(payload.actionMode || '') === 'eod_report_email') {
      return ContentService.createTextOutput(JSON.stringify({
        ok: false,
        emailSent: false,
        error: 'This endpoint is the Recruitment Contractor Agreement Bridge only. Deploy scripts/google-workspace-eod-mailer.gs as a separate project for Reporting EOD emails.'
      })).setMimeType(ContentService.MimeType.JSON);
    }
    var requestedSender = String(payload.senderEmail || SENDER_EMAIL).trim() || SENDER_EMAIL;
    var candidateName = String(payload.candidateName || 'Independent Contractor').trim();
    var candidateEmail = String(payload.candidateEmail || '').trim();
    var roleTitle = String(payload.roleTitle || 'Final Inspections Scheduler').trim();
    var workflowName = String(payload.workflowName || roleTitle).trim();
    var clientName = String(payload.client || 'iPermit').trim();
    var skillset = String(payload.skillset || 'Non-Voice').trim();
    var address = String(payload.contractorAddress || 'The Philippines').trim();
    var startDate = String(payload.startDate || Utilities.formatDate(new Date(), 'Asia/Manila', 'yyyy-MM-dd'));
    var salaryNum = Number(payload.salaryOffered || 32000);
    var stipendNum = payload.includeInternetStipend === false ? 0 : Number(payload.internetStipendAmount || 0);
    var salaryPhp = salaryNum.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    var stipendPhp = stipendNum.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    var companyRep = String(payload.companyRep || 'JP Zapanta').trim();
    var companyRepTitle = String(payload.companyRepTitle || 'CEO / Authorized Representative').trim();
    var ceoSignedBy = String(payload.ceoSignedBy || '').trim();
    var ceoTitle = String(payload.ceoTitle || 'Chief Executive Officer').trim();
    var signedByCandidate = String(payload.signedByCandidate || '').trim();
    var ctrStatus = (signedByCandidate && ceoSignedBy) ? 'Signed' : (signedByCandidate ? 'Pending CEO Signature' : 'Pending Signature');
    var signingUrl = String(payload.signingUrl || '').trim();
    var ceoSigningUrl = String(payload.ceoSigningUrl || '').trim();
    var scope = String(payload.engagementScope || '').trim();
    var actionMode = String(payload.action || 'create_and_send').trim();
    var ccString = buildCcString(candidateEmail, payload.ccEmails, requestedSender);

    // Lightweight notification triggers when contractor or CEO finishes signing via Solari E-Sign Portal
    if (actionMode === 'notify_ceo' || actionMode === 'fully_executed') {
      var notifyHtml = '';
      var notifySub = '';
      var notifyTo = '';
      if (actionMode === 'notify_ceo') {
        notifyTo = 'jp@solaristaffing.com';
        notifySub = 'CEO Signature Needed: ' + candidateName + ' Signed Contract (' + workflowName + ')';
        notifyHtml = '<p><strong>' + candidateName + '</strong> has electronically signed the Independent Contractor Agreement for <strong>' + roleTitle + '</strong> (' + workflowName + ').</p>' +
          (ceoSigningUrl ? ('<div style="margin:16px 0;"><a href="' + ceoSigningUrl + '" style="display:inline-block;padding:12px 20px;background:#991b1b;color:#ffffff;text-decoration:none;font-weight:700;border-radius:6px;">Counter-Sign as CEO Online &rarr;</a></div>') : '') +
          '<p>Please counter-sign in QA or via the link above to complete contract execution.</p>';
      } else {
        notifyTo = candidateEmail || 'jp@solaristaffing.com';
        notifySub = 'Fully Executed: Independent Contractor Agreement — ' + candidateName + ' (' + workflowName + ')';
        notifyHtml = '<p><strong>Notice of Contract Execution:</strong> The Independent Contractor Agreement for <strong>' + candidateName + '</strong> (' + roleTitle + ' · ' + workflowName + ') has now been signed by both <strong>Contractor (' + signedByCandidate + ')</strong> and <strong>CEO (' + ceoSignedBy + ')</strong>.</p>' +
          (signingUrl ? ('<p><a href="' + signingUrl + '">View Executed Contract &amp; Download Signed PDF &rarr;</a></p>') : '');
      }
      if (notifyTo) {
        var nCc = buildCcString(notifyTo, payload.ccEmails, requestedSender);
        var mailOpts = applySenderOptions({ htmlBody: notifyHtml }, requestedSender);
        if (nCc) mailOpts.cc = nCc;
        GmailApp.sendEmail(notifyTo, notifySub, notifySub + ' ' + (ceoSigningUrl || signingUrl), mailOpts);
      }
      return ContentService.createTextOutput(JSON.stringify({ ok: true, emailSent: true, senderEmail: requestedSender, provider: 'google_workspace' })).setMimeType(ContentService.MimeType.JSON);
    }

    var folder = getOrCreateContractsFolder(payload.folderId || '');
    var docName = candidateName + ' - Independent Contractor Agreement (' + workflowName + ')';

    var doc = DocumentApp.create(docName);
    var file = DriveApp.getFileById(doc.getId());
    folder.addFile(file);
    try { DriveApp.getRootFolder().removeFile(file); } catch (_) {}

    var body = doc.getBody();
    body.setPageWidth(612);   // US Letter 8.5in
    body.setPageHeight(792);  // US Letter 11in
    body.setMarginTop(44);
    body.setMarginBottom(44);
    body.setMarginLeft(50);
    body.setMarginRight(50);

    // Clear initial empty paragraph after appending header table
    var hdrTbl = body.appendTable([['', '']]);
    hdrTbl.setBorderWidth(0);
    var hdrRow = hdrTbl.getRow(0);
    var leftCell = hdrRow.getCell(0);
    var rightCell = hdrRow.getCell(1);
    leftCell.setWidth(240);
    rightCell.setWidth(272);
    leftCell.setPaddingTop(0);
    leftCell.setPaddingBottom(8);
    leftCell.setPaddingLeft(0);
    rightCell.setPaddingTop(2);
    rightCell.setPaddingBottom(8);
    rightCell.setPaddingRight(0);

    var logoInserted = false;
    try {
      var logoBlob = UrlFetchApp.fetch(LOGO_URL, { muteHttpExceptions: true });
      if (logoBlob.getResponseCode() === 200) {
        var imgPara = leftCell.getChild(0).asParagraph();
        imgPara.setSpacingBefore(0);
        imgPara.setSpacingAfter(0);
        var inlineImg = imgPara.appendInlineImage(logoBlob.getBlob());
        var origW = inlineImg.getWidth() || 1000;
        var origH = inlineImg.getHeight() || 1000;
        var targetH = 54;
        inlineImg.setHeight(targetH);
        inlineImg.setWidth(Math.round((origW / origH) * targetH));
        logoInserted = true;
      }
    } catch (_) {}
    if (!logoInserted) {
      addStyledTableCell(leftCell, 'SOLARI STAFFING PH', { font: 'Arial', size: 13, bold: true, color: '#991b1b' });
    }

    var metaText = 'SOLARI STAFFING PH\nDTI Registration #8533608\nEffective Date: ' + startDate + '\nStatus: ' + ctrStatus;
    addStyledTableCell(rightCell, metaText, {
      font: 'Arial',
      size: 9,
      bold: false,
      color: '#4b5563',
      align: DocumentApp.HorizontalAlignment.RIGHT,
      vAlign: DocumentApp.VerticalAlignment.CENTER
    });
    // Bold company name on line 1 of meta cell
    rightCell.getChild(0).asParagraph().editAsText().setBold(0, 17, true).setForegroundColor(0, 17, '#111827');

    // Crimson bottom rule under header using 1-cell accent bar table
    var ruleTbl = body.appendTable([['']]);
    ruleTbl.setBorderWidth(0);
    var ruleCell = ruleTbl.getRow(0).getCell(0);
    ruleCell.setBackgroundColor('#991b1b');
    ruleCell.setPaddingTop(1);
    ruleCell.setPaddingBottom(1);
    var rulePara = ruleCell.getChild(0).asParagraph();
    rulePara.editAsText().setFontSize(2);
    rulePara.setSpacingBefore(0);
    rulePara.setSpacingAfter(0);

    // Document Title
    var titleP = body.appendParagraph('INDEPENDENT CONTRACTOR AGREEMENT');
    titleP.setAlignment(DocumentApp.HorizontalAlignment.CENTER);
    titleP.setSpacingBefore(14);
    titleP.setSpacingAfter(10);
    styleText(titleP.editAsText(), { font: 'Georgia', size: 15, bold: true, color: '#111827' });

    addBodyPara(
      body,
      'This Independent Contractor Agreement (the \u201cAgreement\u201d) is entered into and made effective as of ' +
      startDate + ' (the \u201cEffective Date\u201d), by and between:'
    );

    // Parties Summary Table
    var partyTbl = body.appendTable([
      ['Company', 'Solari Staffing, operating in the Philippines under DTI Registration #8533608'],
      ['Independent Contractor', candidateName + ' (' + (candidateEmail || 'On File') + ')'],
      ['Contractor Address', address],
      ['Assigned Client / Workflow', clientName + ' \u2014 ' + workflowName + ' (' + skillset + ')']
    ]);
    partyTbl.setBorderColor('#cbd5e1');
    partyTbl.setBorderWidth(1);
    for (var pi = 0; pi < partyTbl.getNumRows(); pi++) {
      var pRow = partyTbl.getRow(pi);
      pRow.getCell(0).setWidth(175);
      pRow.getCell(1).setWidth(337);
      addStyledTableCell(pRow.getCell(0), pRow.getCell(0).getText(), { font: 'Arial', size: 9.5, bold: true, color: '#334155', bg: '#f8fafc' });
      addStyledTableCell(pRow.getCell(1), pRow.getCell(1).getText(), { font: 'Arial', size: 9.5, bold: pi === 1, color: '#111827', bg: '#ffffff' });
    }

    // Remove initial blank line 0 if empty
    try {
      var firstChild = body.getChild(0);
      if (firstChild.getType() === DocumentApp.ElementType.PARAGRAPH && firstChild.asParagraph().getText() === '') {
        body.removeChild(firstChild);
      }
    } catch (_) {}

    // Section 1
    addSectionTitle(body, '1. ENGAGEMENT & SCOPE OF SERVICES \u2014 ' + roleTitle.toUpperCase());
    addBodyPara(body, 'The Company hereby engages Contractor, and Contractor accepts such engagement, to perform professional services as outlined below or in attached Statements of Work (\u201cSOW\u201d):');
    var scopeLines = (scope || ('Contractor (' + skillset + ', ' + clientName + ') shall perform dedicated ' + workflowName + ' operations deliverables in accordance with Solari Staffing SLA standards.'))
      .split(/\n+/)
      .filter(Boolean);
    for (var si = 0; si < scopeLines.length; si++) {
      addBodyPara(body, scopeLines[si]);
    }
    addBodyPara(body, 'Outlined goals and SLA targets as required by assigned client (' + clientName + ' \u2014 ' + workflowName + ').', 'Deliverables:');

    // Section 2
    addSectionTitle(body, '2. WORK HOURS, REQUIREMENT, & AVAILABILITY');
    addBodyPara(body, 'Contractor agrees to allocate sufficient time, effort, and attention to perform the Services efficiently. Anticipated engagement volume is approximately 40 hours per week. Contractor retains discretion over the specific schedule and manner of performing the Services, provided deliverables and obligations are timely met. Contractor agrees to maintain a quiet, professional, and distraction-free working environment suitable for video calls and conferences (dual monitors, high-performance PC/Laptop, reliable high-speed internet, noise-canceling headset, and operational webcam active during check-ins and team conferences).');
    addBulletPara(body, 'Attendance & Unplanned Absences:', 'If Contractor is unable to perform services due to unforeseen circumstances or illness, Contractor must notify the Company\u2019s designated manager prior to scheduled hours or as early as reasonably practicable.');
    addBulletPara(body, 'No-Call / No-Show:', 'Failure to log in, perform scheduled services, or report to agreed shifts/meetings without prior notice or acceptable emergency justification constitutes a material breach and may result in immediate termination under Section 8.');
    addBulletPara(body, 'Job Abandonment:', 'Failing to perform services or communicate with the Company for three (3) consecutive scheduled business days without notification constitutes voluntary abandonment and results in immediate termination for cause.');

    // Section 3
    addSectionTitle(body, '3. COMPENSATION & FEE SCHEDULE');
    addBodyPara(body, 'In consideration for the Services rendered, Company shall compensate Contractor based on the agreed retainer/fee structure:');
    var compTbl = body.appendTable([
      ['Compensation Component', 'Details & Terms'],
      ['Contract Fee / Compensation', 'Php ' + salaryPhp + ' per Month (pro-rated under the No Work, No Pay principle, representing an estimated 40-hour weekly output)' + (stipendNum > 0 ? (', plus Php ' + stipendPhp + ' Internet stipend per month.') : '.')],
      ['Payment Frequency', 'Processed bi-weekly on the 5th and 20th through Wise or authorized payment portals.'],
      ['Taxes & Withholdings', 'Contractor acknowledges independent contractor status and is solely responsible for all local, income, and self-employment taxes and statutory contributions.']
    ]);
    compTbl.setBorderColor('#cbd5e1');
    compTbl.setBorderWidth(1);
    for (var ci = 0; ci < compTbl.getNumRows(); ci++) {
      var cRow = compTbl.getRow(ci);
      cRow.getCell(0).setWidth(175);
      cRow.getCell(1).setWidth(337);
      if (ci === 0) {
        addStyledTableCell(cRow.getCell(0), cRow.getCell(0).getText(), { font: 'Arial', size: 9, bold: true, color: '#334155', bg: '#f1f5f9' });
        addStyledTableCell(cRow.getCell(1), cRow.getCell(1).getText(), { font: 'Arial', size: 9, bold: true, color: '#334155', bg: '#f1f5f9' });
      } else {
        addStyledTableCell(cRow.getCell(0), cRow.getCell(0).getText(), { font: 'Arial', size: 9.5, bold: true, color: '#334155', bg: '#f8fafc' });
        addStyledTableCell(cRow.getCell(1), cRow.getCell(1).getText(), { font: 'Arial', size: 9.5, bold: ci === 1, color: '#111827', bg: '#ffffff' });
      }
    }

    // Section 4
    addSectionTitle(body, '4. CONTRACTUAL PAID TIME OFF (PTO) & SICK LEAVE (SL) FEE CREDITS ACCRUAL');
    addBodyPara(body, 'Although Contractor is engaged as an independent service provider, the parties agree to a contractual fee structure that includes credited time off as outlined below:');
    addBulletPara(body, 'Paid Time Off (PTO) Accrual:', 'Contractor shall accrue PTO at a rate of 3.0 Hours per completed billing cycle worked, up to a maximum cap of 7 Days (56 Hours) per calendar year.');
    addBulletPara(body, 'Sick Leave (SL) Accrual:', 'Contractor shall accrue SL at a rate of 1.5 Hours per completed billing cycle worked, up to a maximum cap of 5 Days (40 Hours) per calendar year.');
    addBulletPara(body, 'Scheduling & Notice:', 'PTO must be requested at least 2 Weeks in advance and is subject to Company approval. Sick Leave may be used for unexpected illness or emergency health needs with immediate notification.');
    addBulletPara(body, 'Non-Monetary Cashout:', 'Accrued PTO and SL do not carry over across calendar years and carry zero cash value upon termination or expiration unless explicitly required by applicable law.');

    // Section 5
    addSectionTitle(body, '5. CODE OF CONDUCT & PROFESSIONAL EXPECTATIONS');
    addBulletPara(body, 'Professional Integrity:', 'Perform all services ethically, honestly, and in compliance with all applicable laws.');
    addBulletPara(body, 'Confidentiality & Data Protection:', 'Safeguard all proprietary, trade secret, and sensitive information belonging to the Company or its clients.');
    addBulletPara(body, 'Respectful Communication:', 'Maintain professional, non-discriminatory, and courteous communication in all interactions.');
    addBulletPara(body, 'Conflict of Interest:', 'Promptly disclose any potential or existing conflict of interest that might interfere with Contractor\u2019s performance or objectivity.');

    // Section 6 & 7
    addSectionTitle(body, '6. INDEPENDENT CONTRACTOR STATUS');
    addBodyPara(body, 'It is expressly understood and agreed that Contractor is an independent contractor and not an employee, agent, partner, or joint venturer of Company. Contractor shall not be entitled to traditional employee benefits except as explicitly structured as contract credits under Section 4.');

    addSectionTitle(body, '7. INTELLECTUAL PROPERTY RIGHTS');
    addBodyPara(body, 'Contractor agrees that all work product, inventions, designs, code, materials, and documentation created or developed by Contractor specifically for the Company under this Agreement (\u201cWork Product\u201d) shall belong exclusively to the Company upon payment in full.');

    // Section 8 & 9
    addSectionTitle(body, '8. TERM & TERMINATION');
    addBulletPara(body, 'Termination for Convenience:', 'Either party may terminate this Agreement at any time by providing written notice at least 30 days in advance.');
    addBulletPara(body, 'Termination for Cause:', 'Either party may terminate immediately upon material breach, gross misconduct under Section 5, or violation of the Contractor Code of Conduct and Quality Matrix.');
    addBulletPara(body, 'Data Protection:', 'Contractor must immediately surrender, return, or securely destroy all Company and Client data upon termination.');

    addSectionTitle(body, '9. GOVERNING LAW & DISPUTE RESOLUTION');
    addBodyPara(body, 'This Agreement shall be construed and governed in accordance with the laws of the Republic of the Philippines. Any disputes arising hereunder shall be resolved through good-faith negotiation, followed by binding arbitration if necessary.');

    // Non-Solicitation & Data Privacy
    addSectionTitle(body, '10. NON-SOLICITATION, CONFIDENTIALITY & DATA PRIVACY ACT OF 2012 (RA 10173)');
    addBulletPara(body, 'Non-Solicitation of Personnel & Clients (12 Months):', 'During engagement and for twelve (12) months thereafter, Contractor shall not directly or indirectly solicit, recruit, or entice any Company personnel, sub-contractor, or active client.');
    addBulletPara(body, 'Obligations of Confidentiality:', 'Contractor shall hold all trade secrets, workflows, client records, pricing, and technical data in strict confidence indefinitely.');
    addBulletPara(body, 'Compliance with RA 10173 (Data Privacy Act of 2012):', 'Contractor agrees to strictly comply with Republic Act No. 10173 and its Implementing Rules and Regulations, maintaining physical, organizational, and technical safeguards.');
    addBulletPara(body, 'Entire Agreement:', 'This Agreement constitutes the entire agreement between the parties regarding its subject matter and supersedes all prior understandings.');

    var witnessP = body.appendParagraph('IN WITNESS WHEREOF, the parties have executed this Independent Contractor Agreement as of the Effective Date (' + startDate + ').');
    witnessP.setSpacingBefore(10);
    witnessP.setSpacingAfter(10);
    styleText(witnessP.editAsText(), { font: 'Georgia', size: 9.8, italic: true, color: '#334155' });

    // Two-column Signature Box Table matching Formal PDF
    var sigLeft = 'FOR SOLARI STAFFING (COMPANY — CEO)\n\n' + (ceoSignedBy || '______________________________') + '\n' + (ceoSignedBy || companyRep) + '\n' + ceoTitle + '\n' + (ceoSignedBy ? ('CEO Signed: ' + startDate) : ('Pending CEO Signature' + (ceoSigningUrl ? ('\nCEO E-Sign Link: ' + ceoSigningUrl) : '')));
    var sigRight = 'INDEPENDENT CONTRACTOR\n\n' + (signedByCandidate || '______________________________') + '\n' + candidateName + '\n' + (signedByCandidate ? ('Electronically Signed: ' + startDate) : ('Pending Signature' + (signingUrl ? ('\nE-Sign Link: ' + signingUrl) : ''))) + '\nDate: ' + (signedByCandidate ? startDate : '________________');
    var sigTbl = body.appendTable([[sigLeft, sigRight]]);
    sigTbl.setBorderColor('#cbd5e1');
    sigTbl.setBorderWidth(1);
    var sRow = sigTbl.getRow(0);
    sRow.getCell(0).setWidth(256);
    sRow.getCell(1).setWidth(256);
    addStyledTableCell(sRow.getCell(0), sigLeft, { font: 'Arial', size: 9.5, bold: false, color: '#0f172a', bg: '#fafafa' });
    addStyledTableCell(sRow.getCell(1), sigRight, { font: 'Arial', size: 9.5, bold: false, color: '#0f172a', bg: '#fafafa' });
    sRow.getCell(0).getChild(0).asParagraph().editAsText().setBold(0, 34, true).setForegroundColor(0, 34, '#475569');
    sRow.getCell(1).getChild(0).asParagraph().editAsText().setBold(0, 21, true).setForegroundColor(0, 21, '#475569');

    doc.saveAndClose();

    try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (_) {}
    for (var ci2 = 0; ci2 < COMPANY_CC_EMAILS.length; ci2++) {
      try { file.addEditor(COMPANY_CC_EMAILS[ci2]); } catch (_) {}
    }
    if (candidateEmail && candidateEmail.indexOf('@') !== -1) {
      try { file.addViewer(candidateEmail); } catch (_) {}
    }

    var docUrl = doc.getUrl();
    var pdfBlob = file.getAs(MimeType.PDF).setName(docName + '.pdf');

    var emailSent = false;
    if (candidateEmail && candidateEmail.indexOf('@') !== -1) {
      var subject = 'Action Required: Review & E-Sign Independent Contractor Agreement (' + workflowName + ')';
      var ctaBlock = signingUrl
        ? ('<div style="margin:18px 0;">' +
            '<a href="' + signingUrl + '" style="display:inline-block;padding:12px 22px;background:#991b1b;color:#ffffff;text-decoration:none;font-weight:700;border-radius:6px;font-size:14px;">Review &amp; E-Sign Agreement Online &rarr;</a>' +
           '</div>' +
           '<p style="font-size:12px;color:#4b5563;">Note: Once you sign, the agreement routes to the CEO for final counter-signature.<br/>Direct E-Sign Link: <a href="' + signingUrl + '">' + signingUrl + '</a></p>')
        : '';
      var htmlBody =
        '<p>Hi <strong>' + candidateName + '</strong>,</p>' +
        '<p>Your Independent Contractor Agreement for <strong>' + roleTitle + '</strong> (' + workflowName + ' · ' + skillset + ') is ready for your electronic signature.</p>' +
        ctaBlock +
        '<p><strong>Compensation Summary:</strong> Php ' + salaryPhp + '/month' +
        (stipendNum > 0 ? (' + Php ' + stipendPhp + '/month Internet Stipend') : '') +
        ' · Effective Date: ' + startDate + '</p>' +
        '<p><strong>Reference Copy:</strong> <a href="' + docUrl + '">View in Google Docs</a> (a formal PDF copy is also attached).</p>' +
        '<p>Best regards,<br/>Solari Staffing Recruitment Team</p>';

      var plainText = 'Hi ' + candidateName + ',\n\nPlease review and electronically sign your Independent Contractor Agreement (' + roleTitle + '):\n' +
        (signingUrl || docUrl) + '\n\nReference Doc: ' + docUrl;

      var sendOpts = applySenderOptions({
        htmlBody: htmlBody,
        attachments: [pdfBlob]
      }, requestedSender);
      if (ccString) sendOpts.cc = ccString;
      GmailApp.sendEmail(candidateEmail, subject, plainText, sendOpts);
      emailSent = true;
    }

    return ContentService.createTextOutput(JSON.stringify({
      ok: true,
      emailSent: emailSent,
      senderEmail: requestedSender,
      googleDocId: doc.getId(),
      googleDocUrl: docUrl,
      folderUrl: folder.getUrl(),
      provider: 'google_workspace'
    })).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({
      ok: false,
      emailSent: false,
      error: String(err && err.message || err)
    })).setMimeType(ContentService.MimeType.JSON);
  }
}
