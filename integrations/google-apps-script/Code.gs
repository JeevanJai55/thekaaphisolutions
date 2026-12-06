const BROCHURE_SPREADSHEET_ID = '1i4gA-dz_Asva1H_kSnVRnpCknhe3HLiJXiqDf52qZWE';
const BROCHURE_TAB = 'Brochure leads';
const BROCHURE_HEADERS = ['Lead ID', 'Submitted at (UTC)', 'Name', 'Email', 'Phone', 'Business', 'Page', 'Status', 'Notes', 'Consent'];

function brochureJson_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

function brochureSheet_() {
  const spreadsheet = SpreadsheetApp.openById(BROCHURE_SPREADSHEET_ID);
  const sheet = spreadsheet.getSheetByName(BROCHURE_TAB) || spreadsheet.insertSheet(BROCHURE_TAB);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, BROCHURE_HEADERS.length).setValues([BROCHURE_HEADERS]);
    sheet.setFrozenRows(1);
  } else {
    const headers = sheet.getRange(1, 1, 1, BROCHURE_HEADERS.length).getValues()[0];
    if (headers.some((value, index) => value !== BROCHURE_HEADERS[index])) {
      throw new Error('The Brochure leads tab has different headers. Rename that tab to preserve it, then run setupBrochureLeads again.');
    }
  }
  return sheet;
}

// Run once in the Apps Script editor as the spreadsheet owner before redeploying.
function setupBrochureLeads() {
  const sheet = brochureSheet_();
  return { tab: sheet.getName(), spreadsheetId: BROCHURE_SPREADSHEET_ID };
}

// Public health information only. Never return spreadsheet rows or contact details.
function doGet() {
  return brochureJson_({ service: 'Kaphi brochure leads', accepts: 'POST' });
}

function brochureField_(value, limit, optional) {
  if (optional && value === undefined) return '';
  if (typeof value !== 'string') throw new Error('Invalid request.');
  const text = value.trim();
  if ((!optional && !text) || text.length > limit || /[\u0000-\u001f\u007f]/.test(text)) throw new Error('Invalid request.');
  return text;
}

function brochurePayload_(event) {
  if (!event) throw new Error('Invalid request.');
  const data = /application\/json/i.test(event.postData && event.postData.type || '')
    ? JSON.parse(event.postData.contents) : event.parameter;
  if (!data || typeof data !== 'object' || Array.isArray(data) || data.website) throw new Error('Invalid request.');
  const name = brochureField_(data.name, 100, false);
  const email = brochureField_(data.email, 254, false);
  const phone = brochureField_(data.phone, 40, false);
  const company = brochureField_(data.company, 120, true);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^[+\d\s().-]+$/.test(phone) ||
      !/^\d{7,15}$/.test(phone.replace(/\D/g, '')) || ![true, 'true'].includes(data.consent)) {
    throw new Error('Invalid request.');
  }
  const requestId = data.requestId || Utilities.getUuid();
  if (typeof requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) {
    throw new Error('Invalid request.');
  }
  return { name, email, phone, company, requestId,
    source: ['/', '/index.html', '/machines.html'].includes(data.source) ? data.source : '/' };
}

function brochureText_(value) {
  // Prevent a visitor's name/company/phone being interpreted as a spreadsheet formula.
  return /^\s*[=+\-@]/.test(value) ? "'" + value : value;
}

function doPost(event) {
  let lead;
  try { lead = brochurePayload_(event); }
  catch (error) { return brochureJson_({ result: 'error', error: 'Invalid request.' }); }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return brochureJson_({ result: 'error', error: 'Please retry shortly.' });
  try {
    const sheet = brochureSheet_();
    const lastRow = sheet.getLastRow();
    if (lastRow > 1) {
      const previous = sheet.getRange(2, 1, lastRow - 1, 1).createTextFinder(lead.requestId)
        .matchEntireCell(true).useRegularExpression(false).findNext();
      if (previous) return brochureJson_({ result: 'success', requestId: lead.requestId, duplicate: true });
    }
    const values = [lead.requestId, new Date().toISOString(), lead.name, lead.email, lead.phone,
      lead.company, lead.source, 'New', '', 'Agreed to private storage and product/equipment follow-up (brochure-follow-up-v1)'];
    sheet.getRange(lastRow + 1, 1, 1, values.length).setNumberFormat('@').setValues([values.map(brochureText_)]);
    return brochureJson_({ result: 'success', requestId: lead.requestId });
  } catch (error) {
    console.error('Brochure lead write failed. Check spreadsheet access and the Brochure leads tab headers.');
    return brochureJson_({ result: 'error', error: 'Unable to save the request. Check spreadsheet configuration.' });
  } finally {
    lock.releaseLock();
  }
}
