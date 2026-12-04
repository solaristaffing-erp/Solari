/**
 * SOLARI STAFFING ERP — Google Workspace Contract Doc + Automated Email Bridge (Option A)
 * Deploy as Web App in script.google.com (Execute as: Me | Who has access: Anyone)
 * Auto-creates & uses an accessible "Solari Contractor Agreements" folder in your Drive.
 */
var DEFAULT_FOLDER_NAME = 'Solari Contractor Agreements';
var COMPANY_CC_EMAIL = 'jp@solaristaffing.com';

function getOrCreateContractsFolder(explicitFolderId) {
  if (explicitFolderId) {
    try {
      return DriveApp.getFolderById(explicitFolderId);
    } catch (_) {}
  }
  var iter = DriveApp.getFoldersByName(DEFAULT_FOLDER_NAME);
  if (iter.hasNext()) {
    return iter.next();
  }
  var folder = DriveApp.createFolder(DEFAULT_FOLDER_NAME);
  try {
    folder.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (_) {}
  return folder;
}

function doGet() {
  return ContentService.createTextOutput(JSON.stringify({
    ok: true,
    service: 'Solari Contractor Agreement Bridge',
    folder: DEFAULT_FOLDER_NAME
  })).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    var payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var candidateName = String(payload.candidateName || 'Independent Contractor').trim();
    var candidateEmail = String(payload.candidateEmail || '').trim();
    var roleTitle = String(payload.roleTitle || 'Final Inspections Scheduler').trim();
    var workflowName = String(payload.workflowName || roleTitle).trim();
    var clientName = String(payload.client || 'iPermit').trim();
    var skillset = String(payload.skillset || 'Non-Voice').trim();
    var address = String(payload.contractorAddress || 'The Philippines').trim();
    var startDate = String(payload.startDate || Utilities.formatDate(new Date(), 'Asia/Manila', 'yyyy-MM-dd'));
    var salaryPhp = Number(payload.salaryOffered || 32000).toLocaleString('en-US', { minimumFractionDigits: 2 });
    var stipendPhp = Number(payload.internetStipendAmount || 0).toLocaleString('en-US', { minimumFractionDigits: 2 });
    var companyRep = String(payload.companyRep || 'JP Zapanta').trim();
    var companyRepTitle = String(payload.companyRepTitle || 'CEO / Authorized Representative').trim();
    var scope = String(payload.engagementScope || '').trim();

    var folder = getOrCreateContractsFolder(payload.folderId || '');
    var docName = candidateName + ' - Independent Contractor Agreement (' + workflowName + ')';

    var doc = DocumentApp.create(docName);
    var file = DriveApp.getFileById(doc.getId());
    folder.addFile(file);
    try { DriveApp.getRootFolder().removeFile(file); } catch (_) {}

    var body = doc.getBody();
    body.setMarginTop(54);
    body.setMarginBottom(54);
    body.setMarginLeft(54);
    body.setMarginRight(54);

    var titlePara = body.appendParagraph('INDEPENDENT CONTRACTOR AGREEMENT');
    titlePara.setHeading(DocumentApp.ParagraphHeading.HEADING1);
    titlePara.setAlignment(DocumentApp.HorizontalAlignment.CENTER);

    body.appendParagraph('SOLARI STAFFING PH · DTI Registration #8533608')
      .setAlignment(DocumentApp.HorizontalAlignment.CENTER);
    body.appendParagraph('');

    body.appendParagraph(
      'This Independent Contractor Agreement (the "Agreement") is entered into and made effective as of ' +
      startDate + ' (the "Effective Date"), by and between Solari Staffing ("Company"), with DTI Registration #8533608, ' +
      'and ' + candidateName + ' ("Contractor"), located at ' + address + ' (' + (candidateEmail || 'On File') + ').'
    );

    body.appendParagraph('1. Engagement & Scope of Services — ' + roleTitle + ' (' + workflowName + ')')
      .setHeading(DocumentApp.ParagraphHeading.HEADING2);
    body.appendParagraph(
      'Assigned Account: ' + clientName + ' | Workflow: ' + workflowName + ' | Skillset: ' + skillset
    );
    body.appendParagraph(scope || 'Contractor shall perform dedicated ' + workflowName + ' operations deliverables in accordance with Solari Staffing SLA standards.');

    body.appendParagraph('2. Work Hours, Requirements & Availability')
      .setHeading(DocumentApp.ParagraphHeading.HEADING2);
    body.appendParagraph(
      'Anticipated engagement volume is approximately 40 hours per week. Contractor shall maintain a quiet professional workspace (dual monitors, high-performance PC/laptop, reliable broadband internet, noise-canceling headset, operational webcam on during check-ins).'
    );

    body.appendParagraph('3. Compensation & Fee Schedule')
      .setHeading(DocumentApp.ParagraphHeading.HEADING2);
    body.appendParagraph(
      'Monthly Contractor Retainer: Php ' + salaryPhp + ' / Month (pro-rated under No Work, No Pay; est. 40 hrs/week)\n' +
      'Monthly Internet Stipend: Php ' + stipendPhp + ' / Month\n' +
      'Remittance: Processed bi-weekly on the 5th and 20th via Wise or agreed channels. Contractor is solely responsible for local self-employment taxes.'
    );

    body.appendParagraph('4. Contractual Leave Credits, Conduct, IP, Non-Solicitation & RA 10173 Confidentiality')
      .setHeading(DocumentApp.ParagraphHeading.HEADING2);
    body.appendParagraph(
      'PTO accrues at 3.0h/cycle (56h/yr cap; >=2 weeks advance notice). Sick Leave accrues at 1.5h/cycle (40h/yr cap). Non-carryover & non-cashable. Independent Contractor status applies; all paid Work Product is Company/Client IP; 12-month non-solicitation; full Republic Act 10173 (Data Privacy Act of 2012) confidentiality and Republic of the Philippines governing law apply.'
    );

    body.appendParagraph('Execution Signatures')
      .setHeading(DocumentApp.ParagraphHeading.HEADING2);
    body.appendParagraph('FOR SOLARI STAFFING: ' + companyRep + ' (' + companyRepTitle + ')');
    body.appendParagraph('CONTRACTOR: ' + candidateName + ' — Status: Pending E-Signature / Execution');

    doc.saveAndClose();

    try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (_) {}
    if (COMPANY_CC_EMAIL && COMPANY_CC_EMAIL.indexOf('@') !== -1) {
      try { file.addEditor(COMPANY_CC_EMAIL); } catch (_) {}
    }
    if (candidateEmail && candidateEmail.indexOf('@') !== -1) {
      try { file.addViewer(candidateEmail); } catch (_) {}
    }

    var docUrl = doc.getUrl();
    var pdfBlob = file.getAs(MimeType.PDF).setName(docName + '.pdf');

    var emailSent = false;
    if (candidateEmail && candidateEmail.indexOf('@') !== -1) {
      var subject = 'Solari Staffing — Independent Contractor Agreement (' + workflowName + ')';
      var htmlBody =
        '<p>Hi <strong>' + candidateName + '</strong>,</p>' +
        '<p>Congratulations! Your Independent Contractor Agreement for <strong>' + roleTitle + '</strong> (' + workflowName + ' · ' + skillset + ') has been prepared by Solari Staffing.</p>' +
        '<p><strong>Document Link:</strong> <a href="' + docUrl + '">Open Contractor Agreement in Google Docs</a><br/>' +
        'A formal PDF copy is also attached to this email.</p>' +
        '<p><strong>Compensation Summary:</strong> Php ' + salaryPhp + '/month' +
        (Number(payload.internetStipendAmount || 0) > 0 ? (' + Php ' + stipendPhp + '/month Internet Stipend') : '') +
        ' · Effective Date: ' + startDate + '</p>' +
        '<p>Please review the agreement and watch for the Google eSignature request from <strong>' + companyRep + '</strong>.</p>' +
        '<p>Best regards,<br/>Solari Staffing Recruitment Team</p>';

      GmailApp.sendEmail(candidateEmail, subject, 'Please review your Independent Contractor Agreement: ' + docUrl, {
        htmlBody: htmlBody,
        attachments: [pdfBlob],
        name: 'Solari Staffing ERP'
      });
      emailSent = true;
    }

    return ContentService.createTextOutput(JSON.stringify({
      ok: true,
      emailSent: emailSent,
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
