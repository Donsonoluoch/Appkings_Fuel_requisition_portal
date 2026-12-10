/**
 * issue-activation-codes.ts
 *
 * Bulk issuance of one-time activation codes for staff accounts.
 * Reads a staff roster or a CSV with code,name columns, generates Crockford-base32 codes (K7QM-2XDF-9HPB),
 * stores SHA-256 hashes in the database, and outputs a CSV with the plaintext codes
 * (shown ONCE - save immediately).
 *
 * Usage (dry run is the default and changes nothing):
 *   npx tsx roster-tools/issue-activation-codes.ts private/activation-roster.csv
 * To write:
 *   CONFIRM_HOST=<database host shown by the dry run> npx tsx roster-tools/issue-activation-codes.ts private/activation-roster.csv --apply
 *
 * Accepts the same roster columns as seed-roster.ts, or a simple code,name CSV.
 * Names and roles (when supplied) must match existing staff exactly. The owner must
 * personally deliver ADMIN and FINANCE_MANAGER activation codes.
 * Optional: --expiry-days 7 (default 7 for bulk, max 7 per spec)
 * Optional: --actor-code PAY-001 (legacy PFN ASL - P001 format is also accepted)
 *
 * Connection: private/.env.roster holds ROSTER_DATABASE_URL, the direct (non-pooled) owner-role string
 * for the target Neon branch. Never put this in .env.local or any file the app reads.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { config } from 'dotenv'
import { PrismaNeon } from '@prisma/adapter-neon'
import { PrismaClient } from '../src/generated/prisma/client'
import { parseCsv, csvCell, parseId, parseRole, clean, type RosterRole } from './roster-lib'
import { generateActivationCode, hashActivationCode } from '../src/lib/auth-utils'

// The owner-role connection lives in a gitignored file, separate from the app's .env files,
// so the app (and anyone or anything working on it) never needs to see it.
config({ path: 'private/.env.roster' })
const ROSTER_URL = process.env.ROSTER_DATABASE_URL
if (!ROSTER_URL) {
  console.error('Set ROSTER_DATABASE_URL in private/.env.roster (the direct, owner-role connection string).')
  process.exit(1)
}
const prisma = new PrismaClient({ adapter: new PrismaNeon({ connectionString: ROSTER_URL }) })

type InputRow = { code: string; name: string; role?: RosterRole }

async function main() {
  const args = process.argv.slice(2)
  const file = args[0]
  const apply = args.includes('--apply')
  const expiryDays = parseInt(args.find(a => a.startsWith('--expiry-days='))?.split('=')[1] ?? '7', 10)
  const actorCode = args.find(a => a.startsWith('--actor-code='))?.split('=')[1]

  if (!file || file.startsWith('--')) {
    console.error('Usage: npx tsx roster-tools/issue-activation-codes.ts <activation-roster.csv> [--apply] [--expiry-days 7] [--actor-code PAY-001]')
    process.exit(1)
  }

  if (expiryDays < 1 || expiryDays > 7) {
    console.error('Expiry days must be between 1 and 7 (spec maximum for bulk issuance).')
    process.exit(1)
  }

  const t = parseCsv(readFileSync(file, 'utf8'))
  const h = (t[0] ?? []).map((x) => x.trim().toLowerCase().replace(/[_\s]+/g, ' ').trim())
  const col = (...names: string[]) => h.findIndex(value => names.includes(value))
  const codeCol = col('code', 'payroll number')
  const nameCol = col('name')
  const firstNameCol = col('firstname', 'first name')
  const lastNameCol = col('lastname', 'last name')
  const roleCol = col('role')
  if (codeCol < 0 || (nameCol < 0 && (firstNameCol < 0 || lastNameCol < 0))) {
    console.error(`Missing payroll number, name (or first and last name) columns in ${file}`)
    process.exit(1)
  }

  const problems: string[] = []
  const rows: InputRow[] = []
  const codes = new Set<string>()
  const names = new Set<string>()

  t.slice(1).forEach((r, i) => {
    const line = i + 2
    const raw = (r[codeCol] ?? '').trim()
    const code = parseId(raw)
    const name = clean(nameCol >= 0
      ? r[nameCol] ?? ''
      : `${r[firstNameCol] ?? ''} ${r[lastNameCol] ?? ''}`)
    const rawRole = roleCol < 0 ? undefined : (r[roleCol] ?? '')
    const role = rawRole === undefined ? undefined : parseRole(rawRole)

    if (!code) problems.push(`line ${line}: payroll ID "${raw}" must be PAY-001, ASL-PF001, or PFN ASL - P001`)
    if (rawRole !== undefined && !role) problems.push(`line ${line}: role must be STAFF, ADMIN, FINANCE_MANAGER, or blank for STAFF`)
    if (code && codes.has(code)) problems.push(`line ${line}: duplicate ID ${code}`)
    if (!name || name.length > 120) problems.push(`line ${line}: name is empty or longer than 120 characters`)
    else if (names.has(name.toLowerCase())) problems.push(`line ${line}: duplicate name "${name}"`)

    if (code) codes.add(code)
    names.add(name.toLowerCase())
    if (code && name && (rawRole === undefined || role)) rows.push({ code, name, ...(role ? { role } : {}) })
  })

  if (!rows.length) {
    console.error('No valid roster rows found to issue activation codes.')
    process.exit(1)
  }

  if (problems.length) {
    console.error(`Input not ready (${problems.length} problem${problems.length === 1 ? '' : 's'}):`)
    problems.forEach((p) => console.error(` - ${p}`))
    process.exit(1)
  }

  // ---- Verify staff exist in database and get their IDs ----
  const existingStaff = new Map((await prisma.staff.findMany({ where: { code: { in: rows.map(r => r.code) } } })).map((s) => [s.code, s]))
  const missing = rows.filter(r => !existingStaff.has(r.code))
  if (missing.length) {
    console.error('Staff not found in database:')
    missing.forEach(m => console.error(` - ${m.code} (${m.name})`))
    process.exit(1)
  }
  const notIssueable = rows.filter(r => {
    const staff = existingStaff.get(r.code)!
    return !staff.isActive || staff.name !== r.name || (r.role !== undefined && staff.role !== r.role)
  })
  if (notIssueable.length) {
    console.error('Activation codes can only be issued to active accounts whose names and supplied roles match the database:')
    notIssueable.forEach(row => console.error(` - ${row.code}`))
    process.exit(1)
  }

  // ---- Verify actor (must be ADMIN or FINANCE_MANAGER) ----
  let actor: { id: string; code: string; name: string; role: RosterRole } | undefined
  if (actorCode) {
    const parsedActorCode = parseId(actorCode)
    if (!parsedActorCode) {
      console.error(`Actor code "${actorCode}" must be PAY-001 or PFN ASL - P001`)
      process.exit(1)
    }
    const actorStaff = await prisma.staff.findUnique({ where: { code: parsedActorCode } })
    if (!actorStaff || !actorStaff.isActive || (actorStaff.role !== 'ADMIN' && actorStaff.role !== 'FINANCE_MANAGER')) {
      console.error('Actor must be an existing active ADMIN or FINANCE_MANAGER staff member.')
      process.exit(1)
    }
    actor = { id: actorStaff.id, code: actorStaff.code, name: actorStaff.name, role: actorStaff.role }
  } else {
    // Fallback: use first ADMIN in the database
    const adminStaff = await prisma.staff.findFirst({ where: { role: 'ADMIN', isActive: true } })
    if (!adminStaff) {
      console.error('No active ADMIN found in database. Specify --actor-code.')
      process.exit(1)
    }
    actor = { id: adminStaff.id, code: adminStaff.code, name: adminStaff.name, role: 'ADMIN' }
    console.warn(`No --actor-code provided. Using ${actor.code} (${actor.name}) as actor.`)
  }

  // ---- Build a plan without generating codes until apply is confirmed ----
  const now = new Date()
  const expiresAt = new Date(now.getTime() + expiryDays * 24 * 60 * 60 * 1000)

  const issuancePlan: Array<{
    code: string
    name: string
    status: 'new' | 'reissued'
  }> = []

  for (const row of rows) {
    const staff = existingStaff.get(row.code)!
    const existingCredential = await prisma.credential.findUnique({ where: { staffId: staff.id } })
    issuancePlan.push({
      code: row.code,
      name: row.name,
      status: existingCredential ? 'reissued' : 'new',
    })
  }

  // ---- Dry run report ----
  const host = new URL(ROSTER_URL!).hostname
  console.log(`Target database host: ${host}`)
  console.log(`Actor: ${actor.code} (${actor.name}, ${actor.role})`)
  console.log(`Expiry: ${expiryDays} day${expiryDays > 1 ? 's' : ''} (${expiresAt.toISOString()})`)
  console.log(`Codes to issue: ${issuancePlan.filter(r => r.status === 'new').length} new, ${issuancePlan.filter(r => r.status === 'reissued').length} reissued`)
  console.log('')

  if (!apply) {
    console.log('DRY RUN - no activation codes were generated or stored.')
    console.log('To issue codes, re-run with --apply and CONFIRM_HOST=<host shown above>.')
    return
  }

  // ---- Apply to database ----
  if (process.env.CONFIRM_HOST !== host) {
    console.error(`Refusing to write. Set CONFIRM_HOST=${host} to confirm this is the right database.`)
    process.exit(1)
  }

  if (!actor) {
    console.error('Actor verification failed.')
    process.exit(1)
  }

  const outputRows = issuancePlan.map(row => ({
    ...row,
    activationCode: generateActivationCode(),
    expiresAt: expiresAt.toISOString(),
  }))

  await prisma.$transaction(async (tx) => {
    const previousAudit = await tx.auditEvent.findFirst({
      where: { hash: { not: null } },
      orderBy: [{ timestamp: 'desc' }, { id: 'desc' }],
      select: { hash: true },
    })
    let previousHash: string | null = previousAudit?.hash ?? null
    const auditStart = Date.now()

    for (const [index, r] of outputRows.entries()) {
      const staff = existingStaff.get(r.code)!
      const existingCredential = await tx.credential.findUnique({ where: { staffId: staff.id } })

      if (existingCredential) {
        // Reissue: update activation hash and timestamps
        await tx.credential.update({
          where: { staffId: staff.id },
          data: {
            passwordHash: null,
            passwordChangedAt: null,
            activationHash: hashActivationCode(r.activationCode),
            activationIssuedAt: now,
            activationExpiresAt: expiresAt,
            activationFailedAttempts: 0,
            activationLockedUntil: null,
            failedAttempts: 0,
            lockedUntil: null,
            resetNoticeAt: now, // Set notice so user sees it at next sign-in
            updatedAt: now,
          },
        })
      } else {
        // New: create credential record
        await tx.credential.create({
          data: {
            staffId: staff.id,
            passwordHash: null, // Not activated yet
            activationHash: hashActivationCode(r.activationCode),
            activationIssuedAt: now,
            activationExpiresAt: expiresAt,
            activationFailedAttempts: 0,
            failedAttempts: 0,
            resetNoticeAt: now,
            updatedAt: now,
          },
        })
      }

      await tx.session.updateMany({
        where: { staffId: staff.id, revokedAt: null },
        data: { revokedAt: now },
      })

      const timestamp = new Date(auditStart + index)
      const hash: string = createHash('sha256')
        .update(`${previousHash ?? ''}${timestamp.toISOString()}CREDENTIAL_ISSUED${actor.id}`)
        .digest('hex')

      // Audit log
      await tx.auditEvent.create({
        data: {
          action: 'CREDENTIAL_ISSUED',
          requestId: `cred-${staff.id}-${Date.now()}`,
          actorRole: actor.role,
          actor: { connect: { id: actor.id } },
          timestamp,
          prevHash: previousHash,
          hash,
          meta: { source: 'bulk-issue', staffId: staff.id, code: staff.code, reissued: r.status === 'reissued' },
        },
      })
      previousHash = hash
    }
  }, { maxWait: 10_000, timeout: 60_000 })

  // ---- Output the codes (ONLY TIME THEY ARE SHOWN) ----
  console.log('')
  console.log('ACTIVATION CODES (SAVE NOW - NEVER SHOWN AGAIN):')
  console.log('')
  console.log(['code', 'name', 'activationCode', 'expiresAt', 'status'].join(','))
  for (const r of outputRows) {
    console.log([r.code, r.name, r.activationCode, r.expiresAt, r.status].map(csvCell).join(','))
  }
  console.log('')
  console.log('IMPORTANT: Distribute these codes securely (e.g., sealed envelopes, secure messaging).')
  console.log('Each code is single-use and expires in ' + expiryDays + ' day(s).')
}

main().catch((e) => { console.error(e); process.exit(1) }).finally(() => prisma.$disconnect())