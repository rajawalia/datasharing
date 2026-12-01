# Dog Shelter Manager (Google Workspace)

A no-server app that runs entirely inside one Google account: **Sheets** is the database, **Forms** is data entry,
**Drive** stores files, **Docs** makes posters/reports, **Gmail** sends alerts and imports bills.
Built with Google Apps Script (bound to the spreadsheet).

| Need | How it works |
|---|---|
| 1. Medical history, many animals | `Animals` sheet (one row per dog, ID `A-0001`) + `Medical` sheet (one row per visit/vaccine/treatment, linked by AnimalID). *Medical Record* form has an animal dropdown. "Next due" dates drive reminders. Menu → **Medical history report** makes a printable Doc per animal. |
| 2. Bills | `Bills` form/sheet with status (To Review / Unpaid / Paid / Overdue), colour coding, paid-date. Label an invoice email `Shelter/Bills` in Gmail and its attachment is saved to Drive and added as a bill "To Review". Dashboard totals spend by category. |
| 3. Poster creator | Menu → **Create poster**. Types: ADOPTION, LOST, FOUND, FOSTER, URGENT. Pulls photo, breed, age, temperament, description and shelter contacts; makes a Doc + PDF in Drive, logs it in `Posters`, optionally emails the PDF. A variant works for dogs not in your database. |
| 4. Assets & warranty | `Assets` form/sheet; warranty expiry auto-calculated from purchase date + months; service due dates; expiring items highlighted and emailed. |
| Alerts | Daily 7am email digest: vaccines/follow-ups due, bills due/overdue, warranties/service expiring. |

## Install (5 minutes)

1. Create a new Google Sheet (name it e.g. "Dog Shelter") in the shelter's Gmail account.
2. **Extensions → Apps Script.** Delete the default file. For each file in `src/` create a script file with the same name
   (`Config`, `Setup`, `Forms`, `Posters`, `Alerts`, `Code`) and paste the contents.
   In *Project Settings* tick **Show "appsscript.json"** and paste `src/appsscript.json` (set your `timeZone`).
   - Or with [clasp](https://github.com/google/clasp): `npm i -g @google/clasp && clasp login && cd src && clasp create --type sheets --title "Dog Shelter" && clasp push`.
3. Reload the sheet → menu **🐾 Shelter → First-time setup**. Approve the permission prompts (it is your own account).
4. Fill in `Config` (shelter name, phone, email, address, alert email).
5. **Shelter → Open data-entry forms** and bookmark them on your phone. Add your first dog with *Animal Intake*.

Volunteers who should use it share the Sheet and the Drive folder `Dog Shelter - …`; forms can be shared via their fill-in link.

## Daily use

- Add animal / medical visit / bill / asset → use the forms (or type straight into the sheets; derived columns update on edit).
- Photos: drop an image into Drive folder **Animal Photos** with the AnimalID in the filename (`A-0001.jpg`), or paste a Drive link in `PhotoURL`.
- Poster: click the animal's row on `Animals` → **Shelter → Create poster**.
- Bills: tick rows → **Mark selected bills paid**.
- Dropdown values live on the `Lists` sheet; edit them freely.

## Notes & limits

- Forms can't have file-upload questions via script, so they take Drive links; use the Photos/Bills folders above.
- Apps Script quotas (consumer Gmail): ~100 emails/day, 6 min per execution — far above shelter needs.
- Treat the workbook as sensitive (adopter/vendor data): share with named people only.
- I couldn't run this against live Google services from the dev sandbox; syntax was checked with `node --check`.
  Expect to do a first-run pass and report any error to fix.
