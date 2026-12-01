/**
 * Google Forms for data entry. Question titles are the labels below; submissions are
 * routed into the right sheet by onFormSubmit (no response tabs cluttering the workbook).
 * Note: Apps Script cannot add file-upload questions, so forms take a Drive link; photos
 * dropped into the "Animal Photos" folder named with the AnimalID are picked up automatically.
 */
const FORM_DEFS = {
  intake: {
    title: 'Animal Intake', sheet: 'Animals', prefix: 'A', pad: 4,
    description: 'Register a new animal. Only a name, intake date, type and status are required.',
    items: [
      { col: 'Name', type: 'text', req: true },
      { col: 'Species', type: 'list', list: 'Species' },
      { col: 'Breed', type: 'text' },
      { col: 'Sex', type: 'list', list: 'Sex' },
      { col: 'DOB', label: 'Date of birth (approximate is fine)', type: 'date' },
      { col: 'Color', type: 'text' },
      { col: 'Weight (lb)', type: 'number' },
      { col: 'Microchip', type: 'text' },
      { col: 'IntakeDate', label: 'Intake date', type: 'date', req: true },
      { col: 'IntakeType', label: 'Intake type', type: 'list', list: 'IntakeType', req: true },
      { col: 'Status', type: 'list', list: 'AnimalStatus', req: true },
      { col: 'PhotoURL', label: 'Photo link (Google Drive share link)', type: 'text' },
      { col: 'Temperament', type: 'para' },
      { col: 'Description', label: 'Public description (used on posters)', type: 'para' },
      { col: 'Notes', label: 'Internal notes', type: 'para' }
    ]
  },
  medical: {
    title: 'Medical Record', sheet: 'Medical', prefix: 'M', pad: 5,
    description: 'Log an exam, vaccination, treatment, medication etc. Set "next due" for boosters / re-checks to get reminders.',
    items: [
      { col: 'AnimalID', label: 'Animal', type: 'animal', req: true },
      { col: 'Date', type: 'date', req: true },
      { col: 'Type', type: 'list', list: 'MedType', req: true },
      { col: 'Description', label: 'Description / findings', type: 'para', req: true },
      { col: 'Vet', label: 'Vet / clinic', type: 'text' },
      { col: 'Medication / Dose', type: 'text' },
      { col: 'Cost', type: 'number' },
      { col: 'NextDueDate', label: 'Next due (booster / re-check)', type: 'date' },
      { col: 'Attachment', label: 'Document link (Google Drive)', type: 'text' },
      { col: 'Notes', type: 'para' }
    ]
  },
  bill: {
    title: 'Bill / Invoice', sheet: 'Bills', prefix: 'B', pad: 5,
    description: 'Record a bill or invoice to pay.',
    items: [
      { col: 'Vendor', type: 'text', req: true },
      { col: 'Category', type: 'list', list: 'BillCategory', req: true },
      { col: 'InvoiceNo', label: 'Invoice number', type: 'text' },
      { col: 'InvoiceDate', label: 'Invoice date', type: 'date' },
      { col: 'DueDate', label: 'Due date', type: 'date', req: true },
      { col: 'Amount', type: 'number', req: true },
      { col: 'Status', type: 'list', list: 'BillStatus' },
      { col: 'PaymentMethod', label: 'Payment method', type: 'list', list: 'PaymentMethod' },
      { col: 'AnimalID', label: 'Related animal (optional)', type: 'animal' },
      { col: 'Attachment', label: 'Invoice link (Google Drive)', type: 'text' },
      { col: 'Notes', type: 'para' }
    ]
  },
  asset: {
    title: 'Asset & Warranty', sheet: 'Assets', prefix: 'AS', pad: 4,
    description: 'Register equipment, vehicles, appliances and their warranty.',
    items: [
      { col: 'Name', type: 'text', req: true },
      { col: 'Category', type: 'list', list: 'AssetCategory' },
      { col: 'SerialNo', label: 'Serial / model number', type: 'text' },
      { col: 'PurchaseDate', label: 'Purchase date', type: 'date' },
      { col: 'Cost', type: 'number' },
      { col: 'Vendor', label: 'Purchased from', type: 'text' },
      { col: 'WarrantyMonths', label: 'Warranty length (months)', type: 'number' },
      { col: 'Location', type: 'text' },
      { col: 'Condition', type: 'list', list: 'Condition' },
      { col: 'ServiceDueDate', label: 'Next service due', type: 'date' },
      { col: 'Receipt', label: 'Receipt / manual link (Google Drive)', type: 'text' },
      { col: 'Notes', type: 'para' }
    ]
  }
};

function buildForms_() {
  Object.keys(FORM_DEFS).forEach(function (key) {
    const def = FORM_DEFS[key];
    const propKey = 'FORM_' + key;
    const props = PropertiesService.getDocumentProperties();
    let form = null;
    if (props.getProperty(propKey)) { try { form = FormApp.openById(props.getProperty(propKey)); } catch (e) { form = null; } }
    if (!form) {
      form = FormApp.create(ss_().getName() + ' - ' + def.title);
      form.setDescription(def.description).setCollectEmail(false).setShowLinkToRespondAgain(true);
      def.items.forEach(function (it) { addFormItem_(form, it); });
      try { DriveApp.getFileById(form.getId()).moveTo(folder_('FOLDER_ROOT')); } catch (e) { }
      props.setProperty(propKey, form.getId());
      ScriptApp.newTrigger('onFormSubmit').forForm(form).onFormSubmit().create();
    }
    setConfig_('FORM_' + key.toUpperCase() + '_FILL_IN_URL', form.getPublishedUrl());
    setConfig_('FORM_' + key.toUpperCase() + '_EDIT_URL', form.getEditUrl());
  });
}

function addFormItem_(form, it) {
  const label = it.label || it.col;
  let item;
  switch (it.type) {
    case 'text': item = form.addTextItem(); break;
    case 'para': item = form.addParagraphTextItem(); break;
    case 'date': item = form.addDateItem(); break;
    case 'number':
      item = form.addTextItem();
      item.setValidation(FormApp.createTextValidation().requireNumber().setHelpText('Enter a number').build());
      break;
    case 'list': item = form.addListItem().setChoiceValues(LISTS[it.list]); break;
    case 'animal': item = form.addListItem().setChoiceValues(['(no animals yet)']); break;
  }
  item.setTitle(label).setRequired(!!it.req);
}

/** Keeps each form's "Animal" dropdown in sync with the Animals sheet. */
function refreshFormChoices() {
  const props = PropertiesService.getDocumentProperties();
  const animals = readRows_(SHEETS.ANIMALS);
  const choices = animals.map(function (a) { return a.AnimalID + ' | ' + a.Name; });
  if (!choices.length) choices.push('(no animals yet)');
  ['medical', 'bill'].forEach(function (key) {
    const id = props.getProperty('FORM_' + key);
    if (!id) return;
    const form = FormApp.openById(id);
    FORM_DEFS[key].items.forEach(function (it) {
      if (it.type !== 'animal') return;
      form.getItems(FormApp.ItemType.LIST).forEach(function (fi) {
        if (fi.getTitle() === (it.label || it.col)) fi.asListItem().setChoiceValues(choices);
      });
    });
  });
}

/** Installable trigger: route a form response into its sheet. */
function onFormSubmit(e) {
  const formId = e.source.getId();
  const props = PropertiesService.getDocumentProperties();
  const key = Object.keys(FORM_DEFS).filter(function (k) { return props.getProperty('FORM_' + k) === formId; })[0];
  if (!key) return;
  const def = FORM_DEFS[key];
  const byLabel = {};
  def.items.forEach(function (it) { byLabel[it.label || it.col] = it; });
  const rec = {};
  e.response.getItemResponses().forEach(function (ir) {
    const it = byLabel[ir.getItem().getTitle()];
    if (!it) return;
    let v = ir.getResponse();
    if (it.type === 'date') v = toDate_(v);
    else if (it.type === 'number') v = v === '' ? '' : Number(v);
    else if (it.type === 'animal') v = /^[A-Z]+-\d+/.test(v) ? v.split(' | ')[0] : '';
    rec[it.col] = v;
  });
  appendRecord_(def.sheet, rec, def.prefix, def.pad);
  if (key === 'intake') refreshFormChoices();
}

function openFormsDialog() {
  const rows = Object.keys(FORM_DEFS).map(function (k) {
    return '<li><b>' + esc_(FORM_DEFS[k].title) + '</b> &mdash; <a target="_blank" href="' + getConfig_('FORM_' + k.toUpperCase() + '_FILL_IN_URL') +
      '">fill in</a> &middot; <a target="_blank" href="' + getConfig_('FORM_' + k.toUpperCase() + '_EDIT_URL') + '">edit form</a></li>';
  }).join('');
  SpreadsheetApp.getUi().showModalDialog(
    HtmlService.createHtmlOutput('<div style="font-family:sans-serif"><p>Bookmark these on your phone for quick entry:</p><ul>' + rows + '</ul></div>').setWidth(480).setHeight(260),
    'Data-entry forms');
}
