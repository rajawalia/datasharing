/** Gmail-powered features: daily digest + bill import from labeled emails. */

function sendDigest(quiet) {
  const dV = Number(getConfig_('ALERT_DAYS_VACCINE', '14')), dB = Number(getConfig_('ALERT_DAYS_BILL', '7')), dW = Number(getConfig_('ALERT_DAYS_WARRANTY', '60'));
  const med = readRows_(SHEETS.MEDICAL).filter(function (m) { const n = daysUntil_(m.NextDueDate); return n !== null && n <= dV; })
    .sort(function (a, b) { return toDate_(a.NextDueDate) - toDate_(b.NextDueDate); });
  const bills = readRows_(SHEETS.BILLS).filter(function (b) {
    if (b.Status === 'Paid' || b.Status === 'Void') return false;
    const n = daysUntil_(b.DueDate); return n !== null && n <= dB;
  }).sort(function (a, b) { return toDate_(a.DueDate) - toDate_(b.DueDate); });
  const assets = readRows_(SHEETS.ASSETS).map(function (a) {
    const w = daysUntil_(a.WarrantyExpiry), s = daysUntil_(a.ServiceDueDate);
    return { a: a, w: (w !== null && w <= dW && w >= -30) ? w : null, s: (s !== null && s <= dW) ? s : null };
  }).filter(function (x) { return x.w !== null || x.s !== null; });

  const total = med.length + bills.length + assets.length;
  if (!total) { if (!quiet) SpreadsheetApp.getUi().alert('Nothing needs attention right now.'); return; }

  const rel = function (n) { return n < 0 ? '<b style="color:#c62828">' + (-n) + ' d overdue</b>' : n === 0 ? '<b>today</b>' : 'in ' + n + ' d'; };
  const table = function (title, head, rows) {
    if (!rows.length) return '';
    return '<h3>' + title + '</h3><table cellpadding="6" style="border-collapse:collapse;font-size:14px"><tr>' +
      head.map(function (h) { return '<th align="left" style="border-bottom:2px solid #444">' + h + '</th>'; }).join('') + '</tr>' +
      rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td style="border-bottom:1px solid #ddd">' + c + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>';
  };
  const html = '<div style="font-family:Arial,sans-serif"><h2>' + esc_(getConfig_('SHELTER_NAME')) + ' - daily digest</h2>' +
    table('Medical follow-ups', ['Animal', 'What', 'Due'], med.map(function (m) { return [esc_(m.AnimalName || m.AnimalID), esc_(m.Type + ': ' + m.Description), fmtDate_(m.NextDueDate) + ' (' + rel(daysUntil_(m.NextDueDate)) + ')']; })) +
    table('Bills', ['Vendor', 'Amount', 'Due', 'Status'], bills.map(function (b) { return [esc_(b.Vendor), money_(b.Amount), fmtDate_(b.DueDate) + ' (' + rel(daysUntil_(b.DueDate)) + ')', esc_(b.Status)]; })) +
    table('Assets', ['Asset', 'Warranty ends', 'Service due'], assets.map(function (x) { return [esc_(x.a.Name), x.w !== null ? fmtDate_(x.a.WarrantyExpiry) + ' (' + rel(x.w) + ')' : '', x.s !== null ? fmtDate_(x.a.ServiceDueDate) + ' (' + rel(x.s) + ')' : '']; })) +
    '<p><a href="' + ss_().getUrl() + '">Open the shelter workbook</a></p></div>';
  const to = getConfig_('ALERT_EMAIL') || Session.getEffectiveUser().getEmail();
  GmailApp.sendEmail(to, getConfig_('SHELTER_NAME') + ': ' + total + ' item(s) need attention', 'Open this email in an HTML-capable client.', { htmlBody: html, name: getConfig_('SHELTER_NAME') });
  if (!quiet) SpreadsheetApp.getUi().alert('Digest sent to ' + to);
}

/**
 * Imports attachments from Gmail threads carrying the label in Config (BILL_GMAIL_LABEL).
 * Each attachment is saved to Drive and added to Bills with Status "To Review".
 * Workflow: label an invoice email "Shelter/Bills" (or set a Gmail filter) and it appears here.
 */
function importBillsFromGmail(quiet) {
  const labelName = getConfig_('BILL_GMAIL_LABEL', 'Shelter/Bills');
  const doneName = labelName + '-Imported';
  const label = GmailApp.getUserLabelByName(labelName);
  if (!label) { if (!quiet) SpreadsheetApp.getUi().alert('Gmail label "' + labelName + '" does not exist yet. Create it in Gmail and apply it to invoice emails.'); return; }
  const done = GmailApp.getUserLabelByName(doneName) || GmailApp.createLabel(doneName);
  const dest = folder_('FOLDER_BILLS');
  let n = 0;
  label.getThreads(0, 50).forEach(function (th) {
    const already = th.getLabels().some(function (l) { return l.getName() === doneName; });
    if (already) return;
    th.getMessages().forEach(function (msg) {
      const files = msg.getAttachments({ includeInlineImages: false }).filter(function (a) { return /pdf|image|word|excel|spreadsheet/i.test(a.getContentType()); });
      const from = (msg.getFrom().match(/^"?([^"<]+)"?\s*</) || [, msg.getFrom()])[1].trim();
      const links = files.map(function (a) { return dest.createFile(a).getUrl(); });
      if (!links.length) links.push(th.getPermalink());
      appendRecord_(SHEETS.BILLS, {
        Vendor: from, Category: '', InvoiceDate: msg.getDate(), Status: 'To Review',
        Attachment: links.join('\n'), Notes: 'Imported from Gmail: ' + msg.getSubject()
      }, 'B', 5);
      n++;
    });
    th.addLabel(done);
  });
  if (!quiet) SpreadsheetApp.getUi().alert(n + ' bill(s) imported. Review them on the Bills sheet (Status = To Review) and fill in amount and due date.');
}

/** Menu: mark selected Bills rows paid today. */
function markSelectedBillsPaid() {
  const s = SpreadsheetApp.getActiveSheet();
  if (s.getName() !== SHEETS.BILLS) { SpreadsheetApp.getUi().alert('Select rows on the Bills sheet first.'); return; }
  const r = s.getActiveRange(), st = colIndex_(SHEETS.BILLS, 'Status'), pd = colIndex_(SHEETS.BILLS, 'PaidDate');
  for (let row = Math.max(2, r.getRow()); row <= r.getLastRow(); row++) {
    s.getRange(row, st).setValue('Paid');
    s.getRange(row, pd).setValue(new Date());
  }
}
