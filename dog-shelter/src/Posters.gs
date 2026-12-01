/** Poster creator: builds a printable Google Doc + PDF in Drive, logs it, optionally emails it via Gmail. */
const POSTER_TYPES = {
  ADOPTION: { headline: 'ADOPT ME!', color: '#1b7f3b', blurb: 'I am looking for my forever home.' },
  LOST:     { headline: 'LOST DOG', color: '#c62828', blurb: 'Please help bring me home.' },
  FOUND:    { headline: 'FOUND DOG', color: '#1565c0', blurb: 'Do you know me? My family is looking for me.' },
  FOSTER:   { headline: 'FOSTER NEEDED', color: '#e65100', blurb: 'Could you open your home for a little while?' },
  URGENT:   { headline: 'URGENT - NEEDS A HOME', color: '#6a1b9a', blurb: 'My time is running out. Please share.' }
};

/** Menu: poster for an animal in the Animals sheet (uses the selected row if there is one). */
function createPoster() {
  const ui = SpreadsheetApp.getUi();
  let animal = selectedAnimal_();
  if (!animal) {
    const r = ui.prompt('Poster', 'Animal ID (e.g. A-0001):', ui.ButtonSet.OK_CANCEL);
    if (r.getSelectedButton() !== ui.Button.OK) return;
    animal = readRows_(SHEETS.ANIMALS).filter(function (a) { return a.AnimalID === r.getResponseText().trim(); })[0];
    if (!animal) { ui.alert('Animal not found.'); return; }
  }
  const type = askType_(animal.Name);
  if (!type) return;
  const extra = askExtras_(type);
  if (extra === null) return;
  finishPoster_(animal, type, extra);
}

/** Menu: Lost/Found poster for a dog that is NOT in the Animals sheet (e.g. a member of the public). */
function createCustomPoster() {
  const ui = SpreadsheetApp.getUi();
  const ask = function (q, d) { const r = ui.prompt('Custom poster', q, ui.ButtonSet.OK_CANCEL); return r.getSelectedButton() === ui.Button.OK ? r.getResponseText().trim() : null; };
  const name = ask('Dog name (or "Unknown"):'); if (name === null) return;
  const breed = ask('Breed / description (e.g. "Brown labrador mix, red collar"):'); if (breed === null) return;
  const photo = ask('Photo link (Google Drive share link, optional):'); if (photo === null) return;
  const type = askType_(name || 'this dog'); if (!type) return;
  const extra = askExtras_(type); if (extra === null) return;
  finishPoster_({ AnimalID: '', Name: name || 'Unknown', Breed: breed, PhotoURL: photo, Description: '' }, type, extra);
}

function selectedAnimal_() {
  const s = SpreadsheetApp.getActiveSheet();
  if (s.getName() !== SHEETS.ANIMALS) return null;
  const row = s.getActiveCell().getRow();
  if (row < 2) return null;
  return readRows_(SHEETS.ANIMALS).filter(function (a) { return a._row === row; })[0] || null;
}

function askType_(name) {
  const ui = SpreadsheetApp.getUi();
  const r = ui.prompt('Poster type for ' + name, 'Type one of: ' + Object.keys(POSTER_TYPES).join(', '), ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return null;
  const t = r.getResponseText().trim().toUpperCase();
  if (!POSTER_TYPES[t]) { ui.alert('Unknown type "' + t + '".'); return null; }
  return t;
}

/** Extra prompts for LOST / FOUND posters. Returns {} / object, or null if cancelled. */
function askExtras_(type) {
  if (type !== 'LOST' && type !== 'FOUND') return {};
  const ui = SpreadsheetApp.getUi();
  const q = function (m) { const r = ui.prompt(type + ' poster', m, ui.ButtonSet.OK_CANCEL); return r.getSelectedButton() === ui.Button.OK ? r.getResponseText().trim() : null; };
  const where = q((type === 'LOST' ? 'Last seen' : 'Found') + ' where?'); if (where === null) return null;
  const when = q('Date (e.g. Dec 1):'); if (when === null) return null;
  const reward = type === 'LOST' ? q('Reward (optional):') : '';
  if (reward === null) return null;
  return { where: where, when: when, reward: reward };
}

function finishPoster_(animal, type, extra) {
  const ui = SpreadsheetApp.getUi();
  const res = buildPoster_(animal, type, extra);
  const log = appendRecord_(SHEETS.POSTERS, { AnimalID: animal.AnimalID, Type: type, DocURL: res.docUrl, PDFURL: res.pdfUrl }, 'P', 4);
  const r = ui.prompt('Poster ' + log.id + ' created',
    'PDF: ' + res.pdfUrl + '\n\nEmail the PDF to someone (e.g. a printer or volunteer)? Enter address or leave blank:', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() === ui.Button.OK && r.getResponseText().trim()) {
    GmailApp.sendEmail(r.getResponseText().trim(), POSTER_TYPES[type].headline + ': ' + animal.Name,
      'Poster attached. Please print and share.\n\n' + getConfig_('SHELTER_NAME'), { attachments: [res.pdfBlob], name: getConfig_('SHELTER_NAME') });
    ui.alert('Emailed.');
  }
}

function buildPoster_(animal, type, extra) {
  const t = POSTER_TYPES[type];
  const doc = DocumentApp.create(t.headline + ' - ' + animal.Name + ' - ' + fmtDate_(new Date()));
  const body = doc.getBody();
  body.clear();
  body.setMarginTop(36).setMarginBottom(36).setMarginLeft(42).setMarginRight(42);

  const center = DocumentApp.HorizontalAlignment.CENTER;
  const head = body.appendParagraph(t.headline).setAlignment(center);
  head.editAsText().setFontSize(54).setBold(true).setForegroundColor(t.color);

  const blob = photoBlob_(animal);
  const photoPar = body.appendParagraph('').setAlignment(center);
  if (blob) {
    try {
      const img = photoPar.appendInlineImage(blob);
      const w = 400, ratio = img.getHeight() / img.getWidth();
      img.setWidth(w).setHeight(Math.min(w * ratio, 420) );
      if (w * ratio > 420) img.setWidth(420 / ratio);
    } catch (e) { photoPar.appendText('[photo could not be loaded]'); }
  } else {
    photoPar.appendText('[add a photo link on the Animals sheet]').editAsText().setItalic(true).setForegroundColor('#999999');
  }

  body.appendParagraph(animal.Name).setAlignment(center).editAsText().setFontSize(40).setBold(true);
  body.appendParagraph(t.blurb).setAlignment(center).editAsText().setFontSize(16).setItalic(true);

  const facts = [];
  const bits = [animal.Breed, animal.Sex, ageText_(animal.DOB), animal['Weight (lb)'] ? animal['Weight (lb)'] + ' lb' : '', animal.Color].filter(Boolean);
  if (bits.length) facts.push(bits.join('  •  '));
  if (type === 'ADOPTION' || type === 'FOSTER' || type === 'URGENT') {
    if (animal.Temperament) facts.push(animal.Temperament);
    if (animal.Description) facts.push(animal.Description);
  } else if (animal.Description) facts.push(animal.Description);
  if (extra && extra.where) facts.push((type === 'LOST' ? 'Last seen: ' : 'Found: ') + extra.where + (extra.when ? ' on ' + extra.when : ''));
  if (extra && extra.reward) facts.push('REWARD: ' + extra.reward);
  if (animal.Microchip && type === 'FOUND') facts.push('Microchip scan: ask us to verify');
  facts.forEach(function (f) { body.appendParagraph(f).setAlignment(center).editAsText().setFontSize(18); });

  const phone = getConfig_('SHELTER_PHONE'), email = getConfig_('SHELTER_EMAIL'), addr = getConfig_('SHELTER_ADDRESS'), url = getConfig_('ADOPTION_URL');
  body.appendParagraph('');
  const cell = body.appendTable([[getConfig_('SHELTER_NAME') + '\n' + [phone && 'Call: ' + phone, email, addr, url].filter(Boolean).join('\n')]]).getCell(0, 0);
  cell.setBackgroundColor(t.color);
  cell.editAsText().setForegroundColor('#ffffff').setFontSize(20).setBold(true);
  cell.getChild(0).asParagraph().setAlignment(center);

  doc.saveAndClose();
  const file = DriveApp.getFileById(doc.getId());
  file.moveTo(folder_('FOLDER_POSTERS'));
  const pdfBlob = file.getAs('application/pdf').setName(t.headline + ' - ' + animal.Name + '.pdf');
  const pdf = folder_('FOLDER_POSTERS').createFile(pdfBlob);
  return { docUrl: file.getUrl(), pdfUrl: pdf.getUrl(), pdfBlob: pdfBlob };
}

/** Photo: PhotoURL if set, otherwise any file in the Photos folder whose name contains the AnimalID. */
function photoBlob_(animal) {
  try {
    const id = driveIdFromUrl_(animal.PhotoURL);
    if (id) return DriveApp.getFileById(id).getBlob();
  } catch (e) { console.warn('PhotoURL failed: ' + e); }
  try {
    if (animal.AnimalID) {
      const it = folder_('FOLDER_PHOTOS').searchFiles("title contains '" + animal.AnimalID + "' and mimeType contains 'image/'");
      if (it.hasNext()) return it.next().getBlob();
    }
  } catch (e) { console.warn('Photo search failed: ' + e); }
  return null;
}

function ageText_(dob) {
  const d = toDate_(dob);
  if (!d) return '';
  const now = new Date();
  let months = (now.getFullYear() - d.getFullYear()) * 12 + now.getMonth() - d.getMonth();
  if (months < 0) return '';
  if (months < 12) return months + ' mo';
  const y = Math.floor(months / 12), m = months % 12;
  return y + ' yr' + (y > 1 ? 's' : '') + (m ? ' ' + m + ' mo' : '');
}

/** Menu: printable medical history for the selected animal (handy for vets / adopters). */
function medicalHistoryReport() {
  const ui = SpreadsheetApp.getUi();
  let animal = selectedAnimal_();
  if (!animal) {
    const r = ui.prompt('Medical history', 'Animal ID (e.g. A-0001):', ui.ButtonSet.OK_CANCEL);
    if (r.getSelectedButton() !== ui.Button.OK) return;
    animal = readRows_(SHEETS.ANIMALS).filter(function (a) { return a.AnimalID === r.getResponseText().trim(); })[0];
    if (!animal) { ui.alert('Animal not found.'); return; }
  }
  const recs = readRows_(SHEETS.MEDICAL).filter(function (m) { return m.AnimalID === animal.AnimalID; })
    .sort(function (a, b) { return toDate_(a.Date) - toDate_(b.Date); });
  const doc = DocumentApp.create('Medical history - ' + animal.Name + ' (' + animal.AnimalID + ')');
  const body = doc.getBody();
  body.appendParagraph(getConfig_('SHELTER_NAME') + ' - Medical History').setHeading(DocumentApp.ParagraphHeading.TITLE);
  body.appendParagraph(animal.Name + '  (' + animal.AnimalID + ')').setHeading(DocumentApp.ParagraphHeading.HEADING1);
  body.appendParagraph([animal.Breed, animal.Sex, ageText_(animal.DOB), animal.Color, animal.Microchip && 'Chip: ' + animal.Microchip].filter(Boolean).join('  •  '));
  body.appendParagraph('Generated ' + fmtDate_(new Date()));
  const rows = [['Date', 'Type', 'Details', 'Vet', 'Medication', 'Next due']];
  recs.forEach(function (m) { rows.push([fmtDate_(m.Date), m.Type, m.Description, m.Vet, m['Medication / Dose'], fmtDate_(m.NextDueDate)]); });
  if (recs.length) body.appendTable(rows).getRow(0).editAsText().setBold(true);
  else body.appendParagraph('No medical records yet.');
  const total = recs.reduce(function (s, m) { return s + (Number(m.Cost) || 0); }, 0);
  body.appendParagraph('Total recorded cost: ' + money_(total));
  doc.saveAndClose();
  const f = DriveApp.getFileById(doc.getId());
  f.moveTo(folder_('FOLDER_MEDICAL'));
  ui.alert('Report created', f.getUrl(), ui.ButtonSet.OK);
}
