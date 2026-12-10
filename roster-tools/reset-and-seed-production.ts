/**
 * Destructive production reset: delete all application rows, then recreate staff from the roster.
 *
 * Dry-run by default. Applying requires an exact host/database match, a recorded backup reference,
 * an explicit production-wipe token, and --apply. This script never issues activation codes.
 */
import { readFileSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { config } from 'dotenv'
import { PrismaNeon } from '@prisma/adapter-neon'
import { PrismaClient } from '../src/generated/prisma/client'
import { parseCsv, parseId, parseRole, clean, unsafe } from './roster-lib'

config({ path: 'private/.env.roster' })
const rosterUrl = process.env.ROSTER_DATABASE_URL
if (!rosterUrl) {
  console.error('Set ROSTER_DATABASE_URL in private/.env.roster.')
  process.exit(1)
}

const prisma = new PrismaClient({ adapter: new PrismaNeon({ connectionString: rosterUrl }) })

type RosterEntry = {
  code: string
  name: string
  role: 'STAFF' | 'ADMIN' | 'FINANCE_MANAGER'
  isActive: boolean
}

function readRoster(file: string): RosterEntry[] {
  const rows = parseCsv(readFileSync(file, 'utf8'))
  const headers = (rows[0] ?? []).map(value => value.trim().toLowerCase().replace(/[_\s]+/g, ' ').trim())
  const column = (...names: string[]) => headers.findIndex(value => names.includes(value))
  const codeColumn = column('code', 'payroll number')
  const nameColumn = column('name')
  const firstNameColumn = column('firstname', 'first name')
  const lastNameColumn = column('lastname', 'last name')
  const roleColumn = column('role')
  const activeColumn = column('isactive', 'is active')
  const flagsColumn = column('flags')

  if (
    codeColumn < 0
    || roleColumn < 0
    || (nameColumn < 0 && (firstNameColumn < 0 || lastNameColumn < 0))
  ) {
    throw new Error('Roster must include payroll number, role, and name (or first and last name) columns.')
  }

  const problems: string[] = []
  const codes = new Set<string>()
  const names = new Set<string>()
  const roster: RosterEntry[] = []

  rows.slice(1).forEach((row, index) => {
    const line = index + 2
    const rawCode = unsafe((row[codeColumn] ?? '').trim())
    const code = parseId(rawCode)
    const name = clean(nameColumn >= 0
      ? unsafe(row[nameColumn] ?? '')
      : `${unsafe(row[firstNameColumn] ?? '')} ${unsafe(row[lastNameColumn] ?? '')}`)
    const role = parseRole(row[roleColumn] ?? '')
    const flags = flagsColumn >= 0 ? (row[flagsColumn] ?? '').trim() : ''
    const activeValue = activeColumn >= 0 ? (row[activeColumn] ?? '').trim().toLowerCase() : ''
    const isActive = activeValue !== 'false'

    if (!code) problems.push(`line ${line}: unsupported payroll number "${rawCode}"`)
    else if (codes.has(code)) problems.push(`line ${line}: duplicate payroll number after normalization`)
    if (!name || name.length > 120) problems.push(`line ${line}: name is empty or too long`)
    else if (names.has(name.toLowerCase())) problems.push(`line ${line}: duplicate name`)
    if (!role) problems.push(`line ${line}: role must be STAFF, ADMIN, FINANCE_MANAGER, or blank for STAFF`)
    if (activeValue && activeValue !== 'true' && activeValue !== 'false') {
      problems.push(`line ${line}: isActive must be true or false`)
    }
    if (flags) problems.push(`line ${line}: unresolved flags must be cleared before reset`)

    if (code) codes.add(code)
    if (name) names.add(name.toLowerCase())
    if (code && name && role) roster.push({ code, name, role, isActive })
  })

  const activeCount = (role: RosterEntry['role']) => roster.filter(row => row.role === role && row.isActive).length
  if (activeCount('ADMIN') !== 1) problems.push(`roster must contain exactly one active ADMIN (found ${activeCount('ADMIN')})`)
  if (activeCount('FINANCE_MANAGER') < 1) problems.push('roster must contain at least one active FINANCE_MANAGER')
  if (problems.length) {
    throw new Error(`Roster validation failed (${problems.length} problem${problems.length === 1 ? '' : 's'}):\n${problems.map(problem => ` - ${problem}`).join('\n')}`)
  }

  return roster
}

async function getDatabaseCounts() {
  const [staff, credentials, sessions, throttles, requests, auditEvents] = await Promise.all([
    prisma.staff.count(),
    prisma.credential.count(),
    prisma.session.count(),
    prisma.authThrottle.count(),
    prisma.fuelRequest.count(),
    prisma.auditEvent.count(),
  ])
  return { staff, credentials, sessions, throttles, requests, auditEvents }
}

async function main() {
  const args = process.argv.slice(2)
  const file = args.find(arg => !arg.startsWith('--')) ?? 'data/staff-roster.csv'
  const apply = args.includes('--apply')
  const roster = readRoster(file)
  const database = new URL(rosterUrl!)
  const host = database.hostname
  const databaseName = decodeURIComponent(database.pathname.replace(/^\/+/, ''))
  const counts = await getDatabaseCounts()

  console.log(`Target production database host: ${host}`)
  console.log(`Database name: ${databaseName}`)
  console.log(`Roster rows to seed: ${roster.length}`)
  console.log(`Active ADMIN rows: ${roster.filter(row => row.role === 'ADMIN' && row.isActive).length}`)
  console.log(`Active FINANCE_MANAGER rows: ${roster.filter(row => row.role === 'FINANCE_MANAGER' && row.isActive).length}`)
  console.log('Current application row counts:')
  for (const [table, count] of Object.entries(counts)) console.log(`  ${table}: ${count}`)
  console.log('This operation deletes every row in these six tables, including the complete audit trail, then seeds staff only.')

  if (!apply) {
    console.log('DRY RUN ONLY. Nothing was changed.')
    console.log('Before applying: take and verify a production backup, then set the required confirmation variables.')
    return
  }

  const requiredConfirmation = {
    CONFIRM_HOST: host,
    CONFIRM_DATABASE: databaseName,
    CONFIRM_PRODUCTION_WIPE: 'DELETE_ALL_PRODUCTION_DATA',
  } as const
  for (const [key, expected] of Object.entries(requiredConfirmation)) {
    if (process.env[key] !== expected) {
      throw new Error(`Refusing to reset production. Set ${key} to the exact required value after reviewing the dry run.`)
    }
  }
  if (!process.env.PRODUCTION_BACKUP_REFERENCE?.trim()) {
    throw new Error('Refusing to reset production. Set PRODUCTION_BACKUP_REFERENCE to the verified backup/snapshot reference.')
  }

  const activeAdmin = roster.find(row => row.role === 'ADMIN' && row.isActive)
  if (!activeAdmin) throw new Error('Roster has no active Admin to anchor the initial audit entries.')

  await prisma.$transaction(async tx => {
    await tx.auditEvent.deleteMany()
    await tx.fuelRequest.deleteMany()
    await tx.session.deleteMany()
    await tx.credential.deleteMany()
    await tx.authThrottle.deleteMany()
    await tx.staff.deleteMany()

    const createdStaff: Array<{ id: string; code: string; role: RosterEntry['role'] }> = []
    for (const entry of roster) {
      const created = await tx.staff.create({ data: entry, select: { id: true, code: true, role: true } })
      createdStaff.push(created)
    }

    const auditActor = createdStaff.find(row => row.code === activeAdmin.code)
    if (!auditActor) throw new Error('The active Admin account was not created from the roster.')
    const auditActorId = auditActor.id
    const auditStart = Date.now()
    let previousHash: string | null = null
    for (const [index, created] of createdStaff.entries()) {
      const timestamp = new Date(auditStart + index)
      const hash: string = createHash('sha256')
        .update(`${previousHash ?? ''}${timestamp.toISOString()}STAFF_CREATED${auditActorId}`)
        .digest('hex')
      await tx.auditEvent.create({
        data: {
          action: 'STAFF_CREATED',
          requestId: randomUUID(),
          actorId: auditActorId,
          actorRole: 'ADMIN',
          timestamp,
          prevHash: previousHash,
          hash,
          meta: {
            source: 'owner-production-reset',
            ownerPerformedReset: true,
            backupReferenceProvided: true,
            createdStaffId: created.id,
            code: created.code,
            role: created.role,
          },
        },
      })
      previousHash = hash
    }
  }, { maxWait: 10_000, timeout: 60_000 })

  console.log(`Reset and roster seed completed for ${host}/${databaseName}.`)
  console.log('No passwords, credentials, sessions, or activation codes were created.')
  console.log('Next, issue one-time activation codes from the roster using the separate activation-code tool.')
}

main()
  .catch(error => {
    console.error(error instanceof Error ? error.message : 'Production reset failed.')
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
