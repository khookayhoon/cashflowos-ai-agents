// Google Drive access for the dealer-export sync, using a Google "service account"
// (a robot Google account). The owner shares the Drive folder with the robot's
// email as Viewer; the robot can then list + download files in that folder only.
//
// Env (server only):
//   GOOGLE_SERVICE_ACCOUNT_JSON — the whole JSON key file content (or base64 of it)
//   DRIVE_FOLDER_ID             — the folder to read
// No external libraries: we sign the Google OAuth JWT with Node crypto.
import crypto from 'crypto'

type Sa = { client_email: string; private_key: string }

export function driveConfigured(): boolean {
  return Boolean(process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim() && process.env.DRIVE_FOLDER_ID?.trim())
}

function serviceAccount(): Sa {
  let raw = (process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? '').trim()
  if (!raw) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not set.')
  if (!raw.startsWith('{')) raw = Buffer.from(raw, 'base64').toString('utf8') // allow base64
  const j = JSON.parse(raw)
  if (!j.client_email || !j.private_key) throw new Error('Service account JSON is missing client_email / private_key.')
  return { client_email: j.client_email, private_key: String(j.private_key).replace(/\\n/g, '\n') }
}

export function robotEmail(): string | null {
  try { return serviceAccount().client_email } catch { return null }
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url')

// Google tokens last an hour — reuse one instead of signing in for every file.
let cached: { token: string; exp: number } | null = null

async function accessToken(): Promise<string> {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token
  const sa = serviceAccount()
  const now = Math.floor(Date.now() / 1000)
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claim = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/drive.readonly',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }))
  const sig = crypto.createSign('RSA-SHA256').update(`${header}.${claim}`).sign(sa.private_key)
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${header}.${claim}.${b64url(sig)}` }),
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok || !j.access_token) throw new Error(`Google sign-in failed: ${j.error_description || j.error || res.status}`)
  cached = { token: j.access_token, exp: Date.now() + Number(j.expires_in || 3600) * 1000 }
  return j.access_token
}

export type DriveFile = { id: string; name: string; mimeType: string; modifiedTime: string; size?: string }

export async function listFolder(folderId = process.env.DRIVE_FOLDER_ID!.trim()): Promise<DriveFile[]> {
  const token = await accessToken()
  const files: DriveFile[] = []
  let pageToken: string | undefined
  do {
    const q = encodeURIComponent(`'${folderId.replace(/'/g, '')}' in parents and trashed = false`)
    const url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=nextPageToken,files(id,name,mimeType,modifiedTime,size)` +
      `&pageSize=200&supportsAllDrives=true&includeItemsFromAllDrives=true${pageToken ? `&pageToken=${pageToken}` : ''}`
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
    const j = await res.json()
    if (!res.ok) throw new Error(`Drive list failed: ${j.error?.message || res.status}. Is the folder shared with ${robotEmail()}?`)
    files.push(...(j.files ?? []))
    pageToken = j.nextPageToken
  } while (pageToken)
  return files
}

const GOOGLE_SHEET = 'application/vnd.google-apps.spreadsheet'

export async function downloadFile(f: DriveFile): Promise<Buffer> {
  const token = await accessToken()
  // A native Google Sheet must be exported; uploaded .xls/.xlsx/.csv download as-is.
  const url = f.mimeType === GOOGLE_SHEET
    ? `https://www.googleapis.com/drive/v3/files/${f.id}/export?mimeType=${encodeURIComponent('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')}`
    : `https://www.googleapis.com/drive/v3/files/${f.id}?alt=media&supportsAllDrives=true`
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
  if (!res.ok) throw new Error(`Download of "${f.name}" failed: ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}
