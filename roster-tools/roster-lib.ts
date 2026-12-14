// Shared helpers for the roster scripts. No dependencies.

/** Minimal RFC 4180 CSV parser (quotes, commas and newlines inside quotes, BOM). */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '')
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const endRow = () => {
    row.push(cell)
    cell = ''
    if (row.some((x) => x !== '')) rows.push(row)
    row = []
  }
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++ } else quoted = false
      } else cell += c
    } else if (c === '"') quoted = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++
      endRow()
    } else cell += c
  }
  if (cell !== '' || row.length) endRow()
  return rows
}

/** Write a CSV cell. Cells starting with = + - @ get a leading ' so a spreadsheet never runs them as formulas. */
export function csvCell(v: string | number | boolean): string {
  let s = String(v)
  if (/^[=+\-@]/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** Undo the protective quote added by csvCell when reading a file back. */
export const unsafe = (s: string) => (/^'[=+\-@]/.test(s) ? s.slice(1) : s)

/** Tidy a name: Unicode-normalise, drop zero-width characters, collapse whitespace. */
export const clean = (s: string) =>
  s.normalize('NFC').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, ' ').trim()

/** Matching key: case-insensitive, punctuation ignored. */
export const keyOf = (s: string) =>
  clean(s).toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim()

/** Normalizes current and legacy payroll IDs to the canonical ASL-PF001 database code. */
export function parseId(raw: string): string | null {
  const payMatch = /^\s*PAY-?(\d{3})\s*$/i.exec(raw ?? '')
  if (payMatch) return `ASL-PF${payMatch[1]}`
  const aslMatch = /^\s*ASL\s*-\s*PF(\d{3})\s*$/i.exec(raw ?? '')
  if (aslMatch) return `ASL-PF${aslMatch[1]}`
  const m = /^\s*PFN\s*ASL\s*-?\s*P(\d{3})\s*$/i.exec(raw ?? '')
  return m ? `ASL-PF${m[1]}` : null
}

export type RosterRole = 'STAFF' | 'ADMIN' | 'FINANCE_MANAGER'

export function parseRole(raw: string): RosterRole | null {
  const normalized = (raw ?? '').trim().toUpperCase()
  if (!normalized) return 'STAFF'
  return normalized === 'STAFF' || normalized === 'ADMIN' || normalized === 'FINANCE_MANAGER'
    ? normalized
    : null
}

export function planRoleChanges(
  rows: Array<{ code: string; role: RosterRole }>,
  currentRoles: ReadonlyMap<string, RosterRole>
): Array<{ code: string; roleFrom: RosterRole; roleTo: RosterRole }> {
  return rows.flatMap(({ code, role }) => {
    const roleFrom = currentRoles.get(code)
    return roleFrom && roleFrom !== role ? [{ code, roleFrom, roleTo: role }] : []
  })
}

/** Levenshtein distance, used only to flag possible duplicate names for a human to review. */
export function distance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) dp[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
  }
  return dp[a.length][b.length]
}