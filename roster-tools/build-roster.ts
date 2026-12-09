/**
 * build-roster.ts
 *
 * Turns the Google Form "responses" CSV into a staff roster for HUMAN REVIEW.
 * It reads only the Staff and Timestamp columns. Routes, km and litres are never read or copied.
 * The form has no staff IDs, so the code column starts empty. Merge IDs later with --ids.
 *
 * Usage:
 *   npx tsx roster-tools/build-roster.ts responses.csv
 *   npx tsx roster-tools/build-roster.ts responses.csv --ids ids.csv
 *
 * Options:
 *   --staff-col "Staff"        name of the staff column in the CSV
 *   --ts-col "Timestamp"       name of the timestamp column
 *   --date-order dmy|mdy       only needed if the script cannot tell (see warning)
 *   --out private/roster.csv   output path (keep it out of git)
 *
 * ids.csv columns: name, code, and optionally role (STAFF, ADMIN or FINANCE_MANAGER).
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { dirname } from 'node:path'
import { parseCsv, csvCell, clean, keyOf, parseId, distance } from './roster-lib'

const ROLES = ['STAFF', 'ADMIN', 'FINANCE_MANAGER']
const args = process.argv.slice(2)
const opt = (name: string, fallback = '') => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}

const input = args[0]
if (!input || input.startsWith('--')) {
  console.error('Usage: npx tsx roster-tools/build-roster.ts <responses.csv> [--ids ids.csv] [--out private/roster.csv]')
  process.exit(1)
}
const staffCol = opt('staff-col', 'Staff').toLowerCase()
const tsCol = opt('ts-col', 'Timestamp').toLowerCase()
const out = opt('out', 'private/roster.csv')
const idsFile = opt('ids')
let order = opt('date-order') as 'dmy' | 'mdy' | ''

type Entry = {
  code: string; name: string; role: string; isActive: boolean
  requests: number; first: string; last: string; variants: string[]; flags: string[]
}
const newEntry = (name: string, flags: string[] = []): Entry => ({
  code: '', name, role: 'STAFF', isActive: true, requests: 0, first: '', last: '', variants: [], flags,
})

// ---- read the responses ----
const table = parseCsv(readFileSync(input, 'utf8'))
const header = (table[0] ?? []).map((h) => h.trim().toLowerCase())
const iStaff = header.indexOf(staffCol)
const iTs = header.indexOf(tsCol)
if (iStaff < 0) {
  console.error(`No column named "${staffCol}". Columns found: ${(table[0] ?? []).join(' | ')}`)
  process.exit(1)
}
const rows = table.slice(1)

// ---- dates: Google exports follow the Sheet's locale, so d/m and m/d can be confused ----
const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/
const ymd = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/
if (!order && iTs >= 0) {
  let dayFirst = false, monthFirst = false
  for (const r of rows) {
    const m = slash.exec((r[iTs] ?? '').trim())
    if (!m) continue
    if (+m[1] > 12) dayFirst = true
    if (+m[2] > 12) monthFirst = true
  }
  order = dayFirst && !monthFirst ? 'dmy' : monthFirst && !dayFirst ? 'mdy' : ''
}
function toIso(v: string): string {
  const s = v.trim()
  const a = ymd.exec(s)
  if (a) return `${a[1]}-${a[2].padStart(2, '0')}-${a[3].padStart(2, '0')}`
  const b = slash.exec(s)
  if (!b || !order) return ''
  const day = order === 'dmy' ? b[1] : b[2]
  const mon = order === 'dmy' ? b[2] : b[1]
  return `${b[3]}-${mon.padStart(2, '0')}-${day.padStart(2, '0')}`
}

// ---- group by normalised name ----
type Group = { variants: Map<string, number>; count: number; first: string; last: string }
const groups = new Map<string, Group>()
let skipped = 0
for (const r of rows) {
  const name = clean(r[iStaff] ?? '')
  if (!name) { skipped++; continue }
  const key = keyOf(name)
  const g = groups.get(key) ?? { variants: new Map(), count: 0, first: '', last: '' }
  g.count++
  g.variants.set(name, (g.variants.get(name) ?? 0) + 1)
  const d = iTs >= 0 ? toIso(r[iTs] ?? '') : ''
  if (d && (!g.first || d < g.first)) g.first = d
  if (d && d > g.last) g.last = d
  groups.set(key, g)
}

const entries: Entry[] = [...groups.values()].map((g) => {
  const variants = [...g.variants.entries()].sort((a, b) => b[1] - a[1])
  const e = newEntry(variants[0][0])
  e.requests = g.count
  e.first = g.first
  e.last = g.last
  e.variants = variants.map(([v]) => v)
  if (variants.length > 1) e.flags.push('spelling-variants')
  // Real names use letters, spaces, dots, apostrophes and hyphens. Anything else needs a human look.
  if (/[^\p{L}\p{M} .'\u2019-]/u.test(e.name)) e.flags.push('suspicious-name')
  return e
})

// ---- flag possible duplicates (never merged automatically) ----
for (let i = 0; i < entries.length; i++) {
  for (let j = i + 1; j < entries.length; j++) {
    const a = keyOf(entries[i].name), b = keyOf(entries[j].name)
    if (a.length >= 5 && b.length >= 5 && distance(a, b) <= 2) {
      entries[i].flags.push(`possible-duplicate-of:${entries[j].name}`)
      entries[j].flags.push(`possible-duplicate-of:${entries[i].name}`)
    }
  }
}

// ---- optionally merge IDs (and roles) once they are shared ----
if (idsFile) {
  const t = parseCsv(readFileSync(idsFile, 'utf8'))
  const h = (t[0] ?? []).map((x) => x.trim().toLowerCase())
  const iN = h.indexOf('name'), iC = h.indexOf('code'), iR = h.indexOf('role')
  if (iN < 0 || iC < 0) { console.error('ids file needs columns: name, code (role optional)'); process.exit(1) }
  const byKey = new Map(entries.map((e) => [keyOf(e.name), e]))
  const seen = new Map<string, Entry>()
  for (const r of t.slice(1)) {
    const name = clean(r[iN] ?? '')
    if (!name) continue
    let e = byKey.get(keyOf(name))
    if (!e) { e = newEntry(name, ['not-in-form']); entries.push(e); byKey.set(keyOf(name), e) }
    if (iR >= 0 && (r[iR] ?? '').trim()) {
      const role = r[iR].trim().toUpperCase()
      if (ROLES.includes(role)) e.role = role
      else e.flags.push(`invalid-role:${r[iR].trim()}`)
    }
    const code = parseId(r[iC] ?? '')
    if (!code) { e.flags.push(`invalid-id:${(r[iC] ?? '').trim()}`); continue }
    const clash = seen.get(code)
    if (clash) { e.flags.push(`duplicate-id:${code}`); clash.flags.push(`duplicate-id:${code}`) }
    seen.set(code, e)
    e.code = code
  }
  for (const e of entries) if (!e.code) e.flags.push('no-id')
}

// ---- write the roster ----
entries.sort((a, b) => a.name.localeCompare(b.name))
const lines = [['code', 'name', 'role', 'isActive', 'requests', 'firstSeen', 'lastSeen', 'variants', 'flags'].join(',')]
for (const e of entries) {
  lines.push([e.code, e.name, e.role, e.isActive, e.requests, e.first, e.last, e.variants.join(' | '), e.flags.join(';')].map(csvCell).join(','))
}
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, lines.join('\n') + '\n', 'utf8')

// ---- report ----
const flagged = entries.filter((e) => e.flags.length).length
console.log(`Read ${rows.length} responses (${skipped} with no staff name).`)
console.log(`Wrote ${entries.length} people to ${out}; ${flagged} need review.`)
if (iTs >= 0 && !order) {
  console.warn('Could not tell whether dates are day/month or month/day, so firstSeen and lastSeen are blank. Re-run with --date-order dmy or mdy.')
}
const top = (out.split(/[\\/]/)[0] || '').trim()
const gitignore = existsSync('.gitignore') ? readFileSync('.gitignore', 'utf8') : ''
if (!gitignore.split(/\r?\n/).some((l) => l.trim().replace(/\/$/, '') === top)) {
  console.warn(`This file holds personal data. Add "${top}/" to .gitignore before you commit anything.`)
}
console.log('Next: open the roster, fix flagged rows, set roles, clear the flags cell once resolved.')