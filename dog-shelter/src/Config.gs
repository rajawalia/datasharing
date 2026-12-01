/**
 * Schema + shared helpers. Everything in the app is driven by these tables,
 * so adding a column or a dropdown value is a one-line change here.
 */
const SHEETS = {
  ANIMALS: 'Animals', MEDICAL: 'Medical', BILLS: 'Bills', ASSETS: 'Assets',
  POSTERS: 'Posters', LISTS: 'Lists', CONFIG: 'Config', DASH: 'Dashboard'
};

const HEADERS = {
  Animals: ['AnimalID', 'Name', 'Species', 'Breed', 'Sex', 'DOB', 'Color', 'Weight (lb)', 'Microchip',
            'IntakeDate', 'IntakeType', 'Status', 'PhotoURL', 'Temperament', 'Description', 'Notes', 'Created'],
  Medical: ['RecordID', 'AnimalID', 'AnimalName', 'Date', 'Type', 'Description', 'Vet', 'Medication / Dose',
            'Cost', 'NextDueDate', 'Attachment', 'Notes', 'Created'],
  Bills:   ['BillID', 'Vendor', 'Category', 'InvoiceNo', 'InvoiceDate', 'DueDate', 'Amount', 'Status',
            'PaidDate', 'PaymentMethod', 'AnimalID', 'Attachment', 'Notes', 'Created'],
  Assets:  ['AssetID', 'Name', 'Category', 'SerialNo', 'PurchaseDate', 'Cost', 'Vendor', 'WarrantyMonths',
            'WarrantyExpiry', 'Location', 'Condition', 'ServiceDueDate', 'Receipt', 'Notes', 'Created'],
  Posters: ['PosterID', 'Created', 'AnimalID', 'Type', 'DocURL', 'PDFURL']
};

// Dropdown values (edit freely on the Lists sheet afterwards).
const LISTS = {
  Species: ['Dog', 'Puppy', 'Cat', 'Other'],
  Sex: ['Male', 'Female', 'Male (neutered)', 'Female (spayed)', 'Unknown'],
  IntakeType: ['Stray', 'Owner surrender', 'Transfer in', 'Born in care', 'Seized', 'Returned adoption'],
  AnimalStatus: ['Intake', 'Medical hold', 'Available', 'Foster', 'Adopt pending', 'Adopted', 'Lost', 'Returned to owner', 'Transferred', 'Deceased'],
  MedType: ['Vaccination', 'Exam', 'Surgery / Spay-Neuter', 'Medication', 'Treatment', 'Lab / Test', 'Dental', 'Deworming / Flea-Tick', 'Behavior', 'Other'],
  BillCategory: ['Veterinary', 'Food', 'Supplies', 'Utilities', 'Rent / Mortgage', 'Insurance', 'Payroll / Contractors', 'Maintenance', 'Marketing', 'Other'],
  BillStatus: ['To Review', 'Unpaid', 'Paid', 'Overdue', 'Void'],
  PaymentMethod: ['Card', 'Bank transfer', 'Check', 'Cash', 'Other'],
  AssetCategory: ['Kennel / Crate', 'Vehicle', 'Medical equipment', 'Appliance', 'Computer / IT', 'Tools', 'Furniture', 'Other'],
  Condition: ['New', 'Good', 'Fair', 'Needs repair', 'Retired']
};

// sheet -> { column header -> list name } for dropdown validation
const COLUMN_LISTS = {
  Animals: { Species: 'Species', Sex: 'Sex', IntakeType: 'IntakeType', Status: 'AnimalStatus' },
  Medical: { Type: 'MedType' },
  Bills:   { Category: 'BillCategory', Status: 'BillStatus', PaymentMethod: 'PaymentMethod' },
  Assets:  { Category: 'AssetCategory', Condition: 'Condition' }
};

const DATE_HEADERS = ['DOB', 'IntakeDate', 'Date', 'NextDueDate', 'InvoiceDate', 'DueDate', 'PaidDate',
                      'PurchaseDate', 'WarrantyExpiry', 'ServiceDueDate'];
const MONEY_HEADERS = ['Cost', 'Amount'];

const DEFAULT_CONFIG = [
  ['SHELTER_NAME', 'My Dog Shelter', 'Shown on posters and emails'],
  ['SHELTER_PHONE', '', 'Shown on posters'],
  ['SHELTER_EMAIL', '', 'Shown on posters'],
  ['SHELTER_ADDRESS', '', 'Shown on posters'],
  ['ADOPTION_URL', '', 'Optional website printed on adoption posters'],
  ['ALERT_EMAIL', '', 'Who gets the daily digest (blank = the account that ran setup)'],
  ['ALERT_DAYS_VACCINE', '14', 'Warn this many days before a medical follow-up / booster is due'],
  ['ALERT_DAYS_BILL', '7', 'Warn this many days before a bill is due'],
  ['ALERT_DAYS_WARRANTY', '60', 'Warn this many days before a warranty / service date'],
  ['BILL_GMAIL_LABEL', 'Shelter/Bills', 'Gmail label whose attachments are imported as bills'],
  ['FOLDER_ROOT', '', '(auto) Drive folder id'],
  ['FOLDER_PHOTOS', '', '(auto) Drive folder id'],
  ['FOLDER_MEDICAL', '', '(auto) Drive folder id'],
  ['FOLDER_BILLS', '', '(auto) Drive folder id'],
  ['FOLDER_ASSETS', '', '(auto) Drive folder id'],
  ['FOLDER_POSTERS', '', '(auto) Drive folder id']
];

// ---------- helpers ----------
function ss_() { return SpreadsheetApp.getActive(); }

function sh_(name) {
  const s = ss_().getSheetByName(name);
  if (!s) throw new Error('Sheet "' + name + '" not found. Run Shelter > First-time setup.');
  return s;
}

function headers_(name) {
  const s = sh_(name);
  return s.getRange(1, 1, 1, s.getLastColumn()).getValues()[0];
}

function colIndex_(name, header) {
  const i = headers_(name).indexOf(header);
  if (i < 0) throw new Error('Column "' + header + '" missing on ' + name);
  return i + 1;
}

function colLetter_(n) {
  let s = '';
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

/** Rows as objects (with _row = sheet row number). Skips rows with empty first column. */
function readRows_(name) {
  const s = sh_(name);
  if (s.getLastRow() < 2) return [];
  const v = s.getDataRange().getValues();
  const h = v.shift();
  return v.map(function (r, i) {
    const o = { _row: i + 2 };
    h.forEach(function (k, j) { o[k] = r[j]; });
    return o;
  }).filter(function (o) { return o[h[0]] !== '' && o[h[0]] !== null; });
}

/** Appends an object as a row, generating the ID. Returns {id,row}. */
function appendRecord_(name, rec, idPrefix, pad) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const s = sh_(name);
    const h = headers_(name);
    const id = nextId_(name, idPrefix, pad);
    rec = Object.assign({}, rec);
    rec[h[0]] = id;
    if (h.indexOf('Created') >= 0) rec.Created = new Date();
    const row = h.map(function (k) { return rec[k] === undefined ? '' : rec[k]; });
    s.appendRow(row);
    const r = s.getLastRow();
    refreshDerived_(name, r);
    return { id: id, row: r };
  } finally { lock.releaseLock(); }
}

function nextId_(name, prefix, pad) {
  const s = sh_(name);
  const n = s.getLastRow() - 1;
  let max = 0;
  if (n > 0) {
    s.getRange(2, 1, n, 1).getValues().forEach(function (r) {
      const m = String(r[0]).match(/(\d+)$/);
      if (m) max = Math.max(max, parseInt(m[1], 10));
    });
  }
  return prefix + '-' + ('0000000' + (max + 1)).slice(-pad);
}

function getConfig_(key, fallback) {
  const s = ss_().getSheetByName(SHEETS.CONFIG);
  if (!s) return fallback || '';
  const v = s.getDataRange().getValues();
  for (let i = 0; i < v.length; i++) if (v[i][0] === key) return v[i][1] === '' ? (fallback || '') : String(v[i][1]);
  return fallback || '';
}

function setConfig_(key, value) {
  const s = sh_(SHEETS.CONFIG);
  const v = s.getDataRange().getValues();
  for (let i = 0; i < v.length; i++) if (v[i][0] === key) { s.getRange(i + 1, 2).setValue(value); return; }
  s.appendRow([key, value, '']);
}

function toDate_(v) {
  if (v instanceof Date) return v;
  if (!v) return null;
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  const d = new Date(v);
  return isNaN(d) ? null : d;
}

function fmtDate_(d) {
  d = toDate_(d);
  return d ? Utilities.formatDate(d, Session.getScriptTimeZone(), 'MMM d, yyyy') : '';
}

function daysUntil_(d) {
  d = toDate_(d);
  if (!d) return null;
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const x = new Date(d); x.setHours(0, 0, 0, 0);
  return Math.round((x - t) / 86400000);
}

function money_(n) { return '$' + (Number(n) || 0).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

function driveIdFromUrl_(url) {
  const m = String(url || '').match(/[-\w]{25,}/);
  return m ? m[0] : null;
}

function esc_(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
  });
}

/** Fill computed columns for one row (AnimalName, WarrantyExpiry, default bill status). */
function refreshDerived_(name, row) {
  const s = sh_(name);
  const h = headers_(name);
  const get = function (k) { return s.getRange(row, h.indexOf(k) + 1).getValue(); };
  const set = function (k, v) { s.getRange(row, h.indexOf(k) + 1).setValue(v); };
  if (name === SHEETS.MEDICAL) {
    const a = readRows_(SHEETS.ANIMALS).filter(function (x) { return x.AnimalID === get('AnimalID'); })[0];
    set('AnimalName', a ? a.Name : '');
  } else if (name === SHEETS.ASSETS) {
    const p = toDate_(get('PurchaseDate')), mo = Number(get('WarrantyMonths'));
    if (p && mo > 0) set('WarrantyExpiry', new Date(p.getFullYear(), p.getMonth() + mo, p.getDate()));
    else set('WarrantyExpiry', '');
  } else if (name === SHEETS.BILLS) {
    if (!get('Status')) set('Status', 'Unpaid');
  }
}

/** Simple trigger: keep derived columns right when a person edits the sheet by hand. */
function onEdit(e) {
  try {
    const s = e.range.getSheet(), name = s.getName();
    if (e.range.getRow() < 2 || !HEADERS[name] || name === SHEETS.POSTERS) return;
    for (let r = e.range.getRow(); r <= e.range.getLastRow(); r++) refreshDerived_(name, r);
  } catch (err) { /* never block an edit */ }
}
