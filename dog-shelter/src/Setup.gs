/** First-time setup: sheets, dropdowns, Drive folders, forms, triggers, dashboard. Safe to re-run. */
function setupApp() {
  const ui = SpreadsheetApp.getUi();
  buildSheets_();
  buildFolders_();
  buildForms_();
  installTriggers_();
  buildDashboard_();
  refreshFormChoices();
  ui.alert('Setup complete',
    'Sheets, Drive folders, 4 forms and daily alerts are ready.\n\n' +
    '1. Fill in shelter name/phone on the Config sheet.\n' +
    '2. Find the form links under Shelter > Open data-entry forms.\n' +
    '3. Add your first animal with the Intake form.', ui.ButtonSet.OK);
}

function buildSheets_() {
  const book = ss_();
  Object.keys(HEADERS).forEach(function (name) {
    const s = book.getSheetByName(name) || book.insertSheet(name);
    const h = HEADERS[name];
    if (s.getRange(1, 1).getValue() === '') s.getRange(1, 1, 1, h.length).setValues([h]);
    s.getRange(1, 1, 1, h.length).setFontWeight('bold').setBackground('#37474f').setFontColor('#fff');
    s.setFrozenRows(1);
    s.setFrozenColumns(name === SHEETS.POSTERS ? 0 : 2);
    if (s.getMaxRows() < 1000) s.insertRowsAfter(s.getMaxRows(), 1000 - s.getMaxRows());
    h.forEach(function (k, i) {
      const rng = s.getRange(2, i + 1, 999, 1);
      if (DATE_HEADERS.indexOf(k) >= 0 || k === 'Created') rng.setNumberFormat(k === 'Created' ? 'yyyy-mm-dd hh:mm' : 'mmm d, yyyy');
      if (MONEY_HEADERS.indexOf(k) >= 0) rng.setNumberFormat('$#,##0.00');
    });
    s.autoResizeColumns(1, h.length);
  });

  // Lists
  const ls = book.getSheetByName(SHEETS.LISTS) || book.insertSheet(SHEETS.LISTS);
  Object.keys(LISTS).forEach(function (k, i) {
    if (ls.getRange(1, i + 1).getValue() === '') {
      ls.getRange(1, i + 1).setValue(k).setFontWeight('bold');
      ls.getRange(2, i + 1, LISTS[k].length, 1).setValues(LISTS[k].map(function (v) { return [v]; }));
    }
  });
  ls.setFrozenRows(1);

  // Config
  const cs = book.getSheetByName(SHEETS.CONFIG) || book.insertSheet(SHEETS.CONFIG);
  if (cs.getLastRow() === 0) {
    cs.getRange(1, 1, 1, 3).setValues([['Setting', 'Value', 'Notes']]).setFontWeight('bold');
    cs.getRange(2, 1, DEFAULT_CONFIG.length, 3).setValues(DEFAULT_CONFIG);
    cs.setColumnWidth(1, 180); cs.setColumnWidth(2, 320); cs.setColumnWidth(3, 480);
  } else {
    DEFAULT_CONFIG.forEach(function (d) { if (!configHasKey_(cs, d[0])) cs.appendRow(d); });
  }

  // Dropdown validation (reads from Lists so users can edit the lists)
  Object.keys(COLUMN_LISTS).forEach(function (sheetName) {
    const s = book.getSheetByName(sheetName);
    Object.keys(COLUMN_LISTS[sheetName]).forEach(function (col) {
      const li = Object.keys(LISTS).indexOf(COLUMN_LISTS[sheetName][col]) + 1;
      const src = ls.getRange(2, li, 200, 1);
      const rule = SpreadsheetApp.newDataValidation().requireValueInRange(src, true).setAllowInvalid(false).build();
      s.getRange(2, colIndex_(sheetName, col), 999, 1).setDataValidation(rule);
    });
  });
  const animalIds = SpreadsheetApp.newDataValidation()
    .requireValueInRange(book.getSheetByName(SHEETS.ANIMALS).getRange('A2:A1000'), true).setAllowInvalid(true).build();
  [SHEETS.MEDICAL, SHEETS.BILLS].forEach(function (n) {
    sh_(n).getRange(2, colIndex_(n, 'AnimalID'), 999, 1).setDataValidation(animalIds);
  });

  addConditionalFormats_();
  const def = book.getSheetByName('Sheet1');
  if (def && def.getLastRow() === 0 && book.getSheets().length > 1) book.deleteSheet(def);
}

function configHasKey_(cs, key) {
  return cs.getDataRange().getValues().some(function (r) { return r[0] === key; });
}

function addConditionalFormats_() {
  const red = '#f8d7da', amber = '#fff3cd', green = '#d4edda';
  function rule(sheetName, formula, color) {
    const s = sh_(sheetName);
    return SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied(formula)
      .setBackground(color).setRanges([s.getRange(2, 1, 999, s.getLastColumn())]).build();
  }
  const b = function (k) { return colLetter_(colIndex_(SHEETS.BILLS, k)); };
  const a = function (k) { return colLetter_(colIndex_(SHEETS.ASSETS, k)); };
  const m = function (k) { return colLetter_(colIndex_(SHEETS.MEDICAL, k)); };
  const an = function (k) { return colLetter_(colIndex_(SHEETS.ANIMALS, k)); };
  sh_(SHEETS.BILLS).setConditionalFormatRules([
    rule(SHEETS.BILLS, '=$' + b('Status') + '2="Paid"', green),
    rule(SHEETS.BILLS, '=AND($' + b('DueDate') + '2<>"",$' + b('Status') + '2<>"Paid",$' + b('Status') + '2<>"Void",$' + b('DueDate') + '2<TODAY())', red),
    rule(SHEETS.BILLS, '=AND($' + b('DueDate') + '2<>"",$' + b('Status') + '2<>"Paid",$' + b('Status') + '2<>"Void",$' + b('DueDate') + '2<=TODAY()+7)', amber)
  ]);
  sh_(SHEETS.ASSETS).setConditionalFormatRules([
    rule(SHEETS.ASSETS, '=AND($' + a('WarrantyExpiry') + '2<>"",$' + a('WarrantyExpiry') + '2<TODAY())', red),
    rule(SHEETS.ASSETS, '=AND($' + a('WarrantyExpiry') + '2<>"",$' + a('WarrantyExpiry') + '2<=TODAY()+60)', amber)
  ]);
  sh_(SHEETS.MEDICAL).setConditionalFormatRules([
    rule(SHEETS.MEDICAL, '=AND($' + m('NextDueDate') + '2<>"",$' + m('NextDueDate') + '2<TODAY())', red),
    rule(SHEETS.MEDICAL, '=AND($' + m('NextDueDate') + '2<>"",$' + m('NextDueDate') + '2<=TODAY()+14)', amber)
  ]);
  sh_(SHEETS.ANIMALS).setConditionalFormatRules([
    rule(SHEETS.ANIMALS, '=$' + an('Status') + '2="Medical hold"', amber),
    rule(SHEETS.ANIMALS, '=$' + an('Status') + '2="Adopted"', green)
  ]);
}

function buildFolders_() {
  let root = getConfig_('FOLDER_ROOT') && safeFolder_(getConfig_('FOLDER_ROOT'));
  if (!root) {
    root = DriveApp.createFolder('Dog Shelter - ' + ss_().getName());
    setConfig_('FOLDER_ROOT', root.getId());
  }
  [['FOLDER_PHOTOS', 'Animal Photos'], ['FOLDER_MEDICAL', 'Medical Documents'], ['FOLDER_BILLS', 'Bills & Receipts'],
   ['FOLDER_ASSETS', 'Asset Manuals & Warranties'], ['FOLDER_POSTERS', 'Posters']].forEach(function (p) {
    if (getConfig_(p[0]) && safeFolder_(getConfig_(p[0]))) return;
    const f = root.createFolder(p[1]);
    setConfig_(p[0], f.getId());
  });
  // keep the spreadsheet itself inside the root folder
  try { DriveApp.getFileById(ss_().getId()).moveTo(root); } catch (e) { /* already placed / no permission */ }
}

function safeFolder_(id) { try { return DriveApp.getFolderById(id); } catch (e) { return null; } }
function folder_(key) { return DriveApp.getFolderById(getConfig_(key)); }

function installTriggers_() {
  const have = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); });
  if (have.indexOf('dailyJob') < 0) ScriptApp.newTrigger('dailyJob').timeBased().everyDays(1).atHour(7).create();
  // form triggers are installed in buildForms_
  SpreadsheetApp.getActive().toast('Triggers installed', 'Shelter', 3);
}

/** Daily: flag overdue bills, import bills from Gmail, send the digest. */
function dailyJob() {
  try { markOverdueBills_(); } catch (e) { console.error(e); }
  try { importBillsFromGmail(true); } catch (e) { console.error(e); }
  sendDigest(true);
}

function markOverdueBills_() {
  const s = sh_(SHEETS.BILLS), sc = colIndex_(SHEETS.BILLS, 'Status');
  readRows_(SHEETS.BILLS).forEach(function (b) {
    if (b.Status === 'Unpaid' && toDate_(b.DueDate) && daysUntil_(b.DueDate) < 0) s.getRange(b._row, sc).setValue('Overdue');
  });
}

function buildDashboard_() {
  const book = ss_();
  const d = book.getSheetByName(SHEETS.DASH) || book.insertSheet(SHEETS.DASH, 0);
  d.clear();
  const A = function (k) { return SHEETS.ANIMALS + '!' + colLetter_(colIndex_(SHEETS.ANIMALS, k)) + ':' + colLetter_(colIndex_(SHEETS.ANIMALS, k)); };
  const B = function (k) { return SHEETS.BILLS + '!' + colLetter_(colIndex_(SHEETS.BILLS, k)) + ':' + colLetter_(colIndex_(SHEETS.BILLS, k)); };
  const bl = function (k) { return colLetter_(colIndex_(SHEETS.BILLS, k)); };
  const ml = function (k) { return colLetter_(colIndex_(SHEETS.MEDICAL, k)); };
  const al = function (k) { return colLetter_(colIndex_(SHEETS.ASSETS, k)); };
  const lastB = colLetter_(HEADERS.Bills.length), lastM = colLetter_(HEADERS.Medical.length), lastA = colLetter_(HEADERS.Assets.length);
  const range30 = function (col) {
    return ' and ' + col + ' >= date \'"&TEXT(TODAY(),"yyyy-mm-dd")&"\' and ' + col + ' <= date \'"&TEXT(TODAY()+';
  };

  d.getRange('A1').setValue('Dog Shelter Dashboard').setFontSize(20).setFontWeight('bold');
  d.getRange('A3:B3').setValues([['Animals in care (not adopted / transferred / deceased)', '']]).setFontWeight('bold');
  d.getRange('B3').setFormula('=COUNTIFS(' + A('AnimalID') + ',"<>",' + A('Status') + ',"<>Adopted",' + A('Status') + ',"<>Returned to owner",' + A('Status') + ',"<>Transferred",' + A('Status') + ',"<>Deceased")-1');
  d.getRange('A4').setValue('Animals by status').setFontWeight('bold');
  d.getRange('A5').setFormula('=IFERROR(QUERY(' + SHEETS.ANIMALS + '!A:' + colLetter_(HEADERS.Animals.length) +
    ',"select ' + colLetter_(colIndex_(SHEETS.ANIMALS, 'Status')) + ', count(A) where A is not null and A != \'AnimalID\' group by ' +
    colLetter_(colIndex_(SHEETS.ANIMALS, 'Status')) + ' label count(A) \'\'",0),"No animals yet")');

  d.getRange('D3').setValue('Money').setFontWeight('bold');
  d.getRange('D4:D7').setValues([['Unpaid / overdue / to review'], ['Overdue only'], ['Paid this year'], ['Vet costs logged (medical records)']]);
  d.getRange('E4').setFormula('=SUMIFS(' + B('Amount') + ',' + B('Status') + ',"Unpaid")+SUMIFS(' + B('Amount') + ',' + B('Status') + ',"Overdue")+SUMIFS(' + B('Amount') + ',' + B('Status') + ',"To Review")');
  d.getRange('E5').setFormula('=SUMIFS(' + B('Amount') + ',' + B('Status') + ',"Overdue")');
  d.getRange('E6').setFormula('=SUMIFS(' + B('Amount') + ',' + B('Status') + ',"Paid",' + B('PaidDate') + ',">="&DATE(YEAR(TODAY()),1,1))');
  d.getRange('E7').setFormula('=SUM(' + SHEETS.MEDICAL + '!' + ml('Cost') + ':' + ml('Cost') + ')');
  d.getRange('E4:E7').setNumberFormat('$#,##0.00');

  d.getRange('D9').setValue('Spend by category (paid bills)').setFontWeight('bold');
  d.getRange('D10').setFormula('=IFERROR(QUERY(' + SHEETS.BILLS + '!A:' + lastB + ',"select ' + bl('Category') + ', sum(' + bl('Amount') + ') where ' + bl('Status') + ' = \'Paid\' group by ' + bl('Category') + ' label sum(' + bl('Amount') + ') \'\'",0),"No paid bills yet")');

  d.getRange('A14').setValue('Medical follow-ups due in the next 30 days').setFontWeight('bold');
  d.getRange('A15').setFormula('=IFERROR(QUERY(' + SHEETS.MEDICAL + '!A:' + lastM + ',"select ' + ml('NextDueDate') + ', ' + ml('AnimalName') + ', ' + ml('Type') + ', ' + ml('Description') + ' where ' + ml('NextDueDate') + ' is not null' +
    range30(ml('NextDueDate')) + '30,"yyyy-mm-dd")&"\' order by ' + ml('NextDueDate') + ' label ' + ml('NextDueDate') + ' \'Due\', ' + ml('AnimalName') + ' \'Animal\', ' + ml('Type') + ' \'Type\', ' + ml('Description') + ' \'What\'",0),"Nothing due")');

  d.getRange('A24').setValue('Warranties expiring in the next 90 days').setFontWeight('bold');
  d.getRange('A25').setFormula('=IFERROR(QUERY(' + SHEETS.ASSETS + '!A:' + lastA + ',"select ' + al('WarrantyExpiry') + ', ' + al('Name') + ', ' + al('Location') + ' where ' + al('WarrantyExpiry') + ' is not null' +
    range30(al('WarrantyExpiry')) + '90,"yyyy-mm-dd")&"\' order by ' + al('WarrantyExpiry') + ' label ' + al('WarrantyExpiry') + ' \'Expires\', ' + al('Name') + ' \'Asset\', ' + al('Location') + ' \'Where\'",0),"Nothing expiring")');

  d.setColumnWidth(1, 300); d.setColumnWidth(4, 260); d.setColumnWidth(5, 120);
  d.getRange('A:A').setHorizontalAlignment('left');
}
