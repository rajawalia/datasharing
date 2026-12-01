/** Menu entry point. */
function onOpen() {
  const ui = SpreadsheetApp.getUi();
  const menu = ui.createMenu('🐾 Shelter');
  if (!ss_().getSheetByName(SHEETS.CONFIG)) {
    menu.addItem('First-time setup', 'setupApp').addToUi();
    return;
  }
  menu.addItem('Open data-entry forms', 'openFormsDialog')
    .addItem('Refresh form dropdowns', 'refreshFormChoices')
    .addSeparator()
    .addItem('Create poster (selected animal)', 'createPoster')
    .addItem('Create poster (dog not in database)', 'createCustomPoster')
    .addItem('Medical history report (selected animal)', 'medicalHistoryReport')
    .addSeparator()
    .addItem('Mark selected bills paid', 'markSelectedBillsPaid')
    .addItem('Import bills from Gmail now', 'importBillsFromGmail')
    .addItem('Send alert digest now', 'sendDigest')
    .addSeparator()
    .addItem('Re-run setup / repair', 'setupApp')
    .addToUi();
}
