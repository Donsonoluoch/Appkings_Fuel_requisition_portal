/**
 * seed-roster.ts
 *
 * Loads a reviewed roster into the Staff table. It accepts the normalized roster format or
 * data/staff-roster.csv; credential columns are deliberately ignored.
 * It creates or updates staff only. It never creates or changes credentials.
 *
 * Usage (dry run is the default and changes nothing):
 *   npx tsx roster-tools/seed-roster.ts data/staff-roster.csv
 * To write:
 *   CONFIRM_HOST=<database host shown by the dry run> npx tsx roster-tools/seed-roster.ts data/staff-roster.csv --apply
 *
 * Connection: private/.env.roster holds ROSTER_DATABASE_URL, the direct (non-pooled) owner-role string
 * for the target Neon branch. Never put this in .env.local or any file the app reads.
 * Needs the Role enum to include ADMIN (see the three-actor change request).
 */
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { config } from 'dotenv'
import { PrismaNeon } from '@prisma/adapter-neon'
import { PrismaClient } from '../src/generated/prisma/client'
import { parseCsv, parseId, parseRole, clean, unsafe } from './roster-lib'

// The owner-role connection lives in a gitignored file, separate from the app's .env files,
// so the app (and anyone or anything working on it) never needs to see it.
config({ path: 'private/.env.roster' })
const ROSTER_URL = process.env.ROSTER_DATABASE_URL
if (!ROSTER_URL) {
  console.error('Set ROSTER_DATABASE_URL in private/.env.roster (the direct, owner-role connection string).')
  process.exit(1)
}
const prisma = new PrismaClient({ adapter: new PrismaNeon({ connectionString: ROSTER_URL }) })

const ROLES = ['STAFF', 'ADMIN', 'FINANCE_MANAGER'] as const
type RoleName = (typeof ROLES)[number]

type Row = { code: string; name: string; role: RoleName; isActive: boolean }

async function main() {
  const args = process.argv.slice(2)
  const file = args[0]
  const apply = args.includes('--apply')
  if (!file || file.startsWith('--')) {
    console.error('Usage: npx tsx roster-tools/seed-roster.ts <roster.csv> [--apply]')
    process.exit(1)
  }

  const t = parseCsv(readFileSync(file, 'utf8'))
  const h = (t[0] ?? []).map((x) => x.trim())
  const normalizedHeaders = h.map((value) => value.toLowerCase().replace(/[_\s]+/g, ' ').trim())
  const col = (...names: string[]) => normalizedHeaders.findIndex((value) => names.includes(value))
  const codeCol = col('code', 'payroll number')
  const nameCol = col('name')
  const firstNameCol = col('firstname', 'first name')
  const lastNameCol = col('lastname', 'last name')
  const roleCol = col('role')
  const isActiveCol = col('isactive', 'is active')
  const flagsCol = col('flags')
  if (codeCol < 0 || roleCol < 0 || (nameCol < 0 && (firstNameCol < 0 || lastNameCol < 0))) {
    console.error(`Missing required payroll number, name (or first and last name), or role column in ${file}`)
    process.exit(1)
  }

  const problems: string[] = []
  const rows: Row[] = []
  const codes = new Set<string>()
  const names = new Set<string>()

  t.slice(1).forEach((r, i) => {
    const line = i + 2
    const raw = unsafe((r[codeCol] ?? '').trim())
    const code = parseId(raw)
    const name = clean(nameCol >= 0
      ? unsafe(r[nameCol] ?? '')
      : `${unsafe(r[firstNameCol] ?? '')} ${unsafe(r[lastNameCol] ?? '')}`)
    const rawRole = (r[roleCol] ?? '').trim()
    const role = parseRole(rawRole)
    const flags = flagsCol >= 0 ? (r[flagsCol] ?? '').trim() : ''
    const isActive = isActiveCol < 0 || (r[isActiveCol] ?? 'true').trim().toLowerCase() !== 'false'

    if (!code) problems.push(`line ${line}: payroll ID "${raw}" must be PAY-001, ASL-PF001, or PFN ASL - P001`)
    else if (code.startsWith('DEMO-')) problems.push(`line ${line}: demo IDs are not allowed in a real roster`)
    else if (codes.has(code)) problems.push(`line ${line}: duplicate ID ${code}`)
    if (!name || name.length > 120) problems.push(`line ${line}: name is empty or longer than 120 characters`)
    else if (names.has(name.toLowerCase())) problems.push(`line ${line}: duplicate name "${name}"`)
    if (!role) problems.push(`line ${line}: role must be one of ${ROLES.join(', ')} or blank for STAFF`)
    if (flags) problems.push(`line ${line}: unresolved flags "${flags}". Fix the row, then clear the flags cell.`)

    if (code) codes.add(code)
    names.add(name.toLowerCase())
    if (code && name && role) rows.push({ code, name, role, isActive })
  })

  const count = (r: RoleName) => rows.filter((x) => x.role === r && x.isActive).length
  if (count('FINANCE_MANAGER') < 1) problems.push('No active FINANCE_MANAGER in the roster')
  if (count('ADMIN') !== 1) problems.push(`Roster must contain exactly one active ADMIN (found ${count('ADMIN')})`)
  if (problems.length) {
    console.error(`Roster not ready (${problems.length} problem${problems.length === 1 ? '' : 's'}):`)
    problems.forEach((p) => console.error(` - ${p}`))
    process.exit(1)
  }
  console.warn('The single active ADMIN is a single point of failure; verify the break-glass recovery procedure is available.')

  // ---- compare with the database ----
  const host = new URL(ROSTER_URL!).hostname
  const existingRecords = await prisma.staff.findMany({
    include: {
      credential: { select: { passwordHash: true, activationHash: true } },
      _count: {
        select: {
          requests: true,
          processedRequests: true,
          storedRequests: true,
          closedRequests: true,
          auditEvents: true,
        },
      },
    },
  })
  const existing = new Map<string, (typeof existingRecords)[number]>()
  const duplicateCodes = new Map<string, (typeof existingRecords)[number][]>()
  for (const staff of existingRecords) {
    const canonicalCode = parseId(staff.code) ?? staff.code
    const first = existing.get(canonicalCode)
    if (first) {
      const duplicates = duplicateCodes.get(canonicalCode) ?? [first]
      duplicates.push(staff)
      duplicateCodes.set(canonicalCode, duplicates)
    } else {
      existing.set(canonicalCode, staff)
    }
  }
  if (duplicateCodes.size > 0) {
    console.error('Multiple database accounts normalize to the same payroll code. No changes were made. Review each account before importing:')
    for (const [code, accounts] of duplicateCodes) {
      console.error(` - ${code}:`)
      for (const account of accounts) {
        const credentialState = account.credential?.passwordHash
          ? 'password set'
          : account.credential?.activationHash
            ? 'activation pending'
            : 'no credential'
        console.error(
          `   stored code=${account.code}; role=${account.role}; active=${account.isActive}; ${credentialState}; requests opened=${account._count.requests}; processed=${account._count.processedRequests}; stored=${account._count.storedRequests}; closed=${account._count.closedRequests}; audit events=${account._count.auditEvents}`
        )
      }
    }
    console.error('Do not delete or merge these accounts blindly; requests and audit history may be attached to either account.')
    process.exit(1)
  }
  const plan = rows.map((r) => {
    const cur = existing.get(r.code)
    if (!cur) return { r, kind: 'create' as const }
    const changed = cur.code !== r.code || cur.name !== r.name || cur.role !== r.role || cur.isActive !== r.isActive
    return { r, kind: changed ? ('update' as const) : ('same' as const) }
  })
  const n = (k: string) => plan.filter((p) => p.kind === k).length
  console.log(`Target database host: ${host}`)
  console.log(`Plan: ${n('create')} to create, ${n('update')} to update, ${n('same')} unchanged.`)
  for (const p of plan.filter((x) => x.kind === 'update')) {
    const cur = existing.get(p.r.code)!
    console.log(` update ${p.r.code}: role ${cur.role} -> ${p.r.role}, active ${cur.isActive} -> ${p.r.isActive}, name changed: ${cur.name !== p.r.name}`)
  }

  if (!apply) { console.log('Dry run only. Nothing was written.'); return }
  if (process.env.CONFIRM_HOST !== host) {
    console.error(`Refusing to write. Set CONFIRM_HOST=${host} to confirm this is the right database.`)
    process.exit(1)
  }
  const actorCode = process.env.ROSTER_ACTOR_CODE
  const actor = actorCode ? existing.get(parseId(actorCode) ?? actorCode) : undefined
  if (!actor || !actor.isActive || actor.role !== 'ADMIN') {
    console.error('Refusing to write. Set ROSTER_ACTOR_CODE to the code of an existing active ADMIN staff member.')
    process.exit(1)
  }

  await prisma.$transaction(async (tx) => {
    for (const { r, kind } of plan) {
      if (kind === 'same') continue
      if (kind === 'create') {
        await tx.staff.create({ data: r })
        await tx.auditEvent.create({ data: {
          action: 'STAFF_CREATED',
          requestId: randomUUID(),
          actorRole: actor.role,
          actor: { connect: { id: actor.id } },
          meta: { source: 'roster-seed', code: r.code, role: r.role },
        } })
      } else {
        const cur = existing.get(r.code)!
        await tx.staff.update({ where: { code: r.code }, data: r })
        await tx.auditEvent.create({
          data: {
            action: 'STAFF_UPDATED',
            requestId: randomUUID(),
            actorRole: actor.role,
            actor: { connect: { id: actor.id } },
            meta: { source: 'roster-seed', code: r.code, roleFrom: cur.role, roleTo: r.role, activeFrom: cur.isActive, activeTo: r.isActive },
          },
        })
      }
    }
  })
  console.log('Roster applied. No credentials were created or changed.')
}

main().catch((e) => { console.error(e); process.exit(1) }).finally(() => prisma.$disconnect())