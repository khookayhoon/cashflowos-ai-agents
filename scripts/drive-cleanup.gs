// KKH OS — Drive cleanup helper (Google Apps Script). Paste this into a new project at
// https://script.google.com while signed in as the OWNER of the Drive folder (khookhtoyota@gmail.com),
// then Deploy → New deployment → Web app → Execute as: Me · Who has access: Anyone.
//
// What it does: KKH OS's "Update" button sends a list of file IDs the sync no longer needs.
// This script moves ONLY those files to the Drive trash (restorable for 30 days), and ONLY if
// (1) the secret word matches and (2) the file sits in the KKH sync folder below. Nothing else.
//
// One-time setting: Project Settings (gear icon) → Script properties → Add property
//   Name: KKH_TOKEN    Value: <your secret word — the same one you put in Vercel as DRIVE_CLEANUP_TOKEN>

const FOLDER_ID = '1_FX5CQ1QhociF3bQ1gbi6iMsUj2n_MGR'; // "03 Testing KKH" — the folder KKH OS syncs

function doPost(e) {
  var body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return json_({ ok: false, error: 'bad request' }); }
  var token = PropertiesService.getScriptProperties().getProperty('KKH_TOKEN');
  if (!token || body.token !== token) return json_({ ok: false, error: 'bad token' });

  var ids = (body.trash || []).slice(0, 100);
  var trashed = [], skipped = [];
  for (var i = 0; i < ids.length; i++) {
    var id = String(ids[i]);
    try {
      var f = DriveApp.getFileById(id);
      var parents = f.getParents(), inFolder = false;
      while (parents.hasNext()) { if (parents.next().getId() === FOLDER_ID) inFolder = true; }
      if (!inFolder) { skipped.push({ id: id, reason: 'not in the KKH folder' }); continue; }
      f.setTrashed(true);
      trashed.push({ id: id, name: f.getName() });
    } catch (err) {
      skipped.push({ id: id, reason: String(err) });
    }
  }
  return json_({ ok: true, trashed: trashed, skipped: skipped });
}

// Visiting the web app address in a browser just shows that it is running.
function doGet() { return json_({ ok: true, app: 'KKH OS Drive cleanup' }); }

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
