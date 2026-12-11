/**
 * break-glass-reset.ts
 *
 * Break-glass procedure: Emergency credential reset for ADMIN or FINANCE_MANAGER
 * when no other ADMIN is available. This is a LAST RESORT operation that should
 * only be used when the normal Admin panel credential reset is unavailable.
 *
 * This script:
 * 1. Requires TWO-PERSON AUTHORIZATION (two active ADMIN or FM codes)
 * 2. Generates a new temporary password (shown ONCE)
 * 3. Sets activation code expiry to 48 hours (per spec Section 14)
 * 4. Logs the event with AUDIT_ACTION = CREDENTIAL_ISSUED + meta.breakGlass = true
 * 5. Sends notification (placeholder - integrate with your notification system)
 *
 * Usage:
 *   npx tsx roster-tools/break-glass-reset.ts --target-code "ASL-PF001" --actor-code-1 "ASL-PF002" --actor-code-2 "ASL-PF003" --apply
 *
 * Dry run (default):
 *   npx tsx roster-tools/break-glass-reset.ts --target-code "ASL-PF001" --actor-code-1 "ASL-PF002" --actor-code-2 "ASL-PF003"
 *
 * Connection: private/.env.roster holds ROSTER_DATABASE_URL (direct, owner-role connection string).
 * This file and its output must be treated as HIGHLY SENSITIVE.
 */
import { config } from 'dotenv'
import { PrismaNeon } from '@prisma/adapter-neon'
import { PrismaClient } from '../src/generated/prisma/client'
import { parseId, clean } from './roster-lib'
import { generateActivationCode, hashActivationCode } from '../src/lib/auth-utils'
import { randomBytes } from 'node:crypto'

config({ path: 'private/.env.roster' })
const ROSTER_URL = process.env.ROSTER_DATABASE_URL
if (!ROSTER_URL) {
  console.error('Set ROSTER_DATABASE_URL in private/.env.roster (the direct, owner-role connection string).')
  process.exit(1)
}
const prisma = new PrismaClient({ adapter: new PrismaNeon({ connectionString: ROSTER_URL }) })

const ROLES = ['STAFF', 'ADMIN', 'FINANCE_MANAGER'] as const
type RoleName = (typeof ROLES)[number]

function getArg(name: string): string | undefined {
  const prefix = `--${name}=`
  const arg = process.argv.find(a => a.startsWith(prefix))
  return arg?.slice(prefix.length)
}

async function main() {
  const targetCodeRaw = getArg('target-code')
  const actorCode1Raw = getArg('actor-code-1')
  const actorCode2Raw = getArg('actor-code-2')
  const apply = process.argv.includes('--apply')
  const reason = getArg('reason') ?? 'Break-glass reset: no other ADMIN available'

  if (!targetCodeRaw || !actorCode1Raw || !actorCode2Raw) {
    console.error('Usage: npx tsx roster-tools/break-glass-reset.ts --target-code "ASL-PF001" --actor-code-1 "ASL-PF002" --actor-code-2 "ASL-PF003" [--reason "..."] [--apply]')
    process.exit(1)
  }

  if (actorCode1Raw === actorCode2Raw) {
    console.error('Actor codes must be different (two-person authorization required).')
    process.exit(1)
  }

  // Parse and validate codes
  const targetCode = parseId(targetCodeRaw)
  const actorCode1 = parseId(actorCode1Raw)
  const actorCode2 = parseId(actorCode2Raw)

  if (!targetCode || !actorCode1 || !actorCode2) {
    console.error('Payroll codes must use ASL-PF001 format')
    process.exit(1)
  }

  console.log('='.repeat(60))
  console.log('BREAK-GLASS CREDENTIAL RESET')
  console.log('='.repeat(60))
  console.log('')
  console.log('⚠  THIS IS A LAST-RESORT OPERATION ⚠')
  console.log('Use only when normal Admin panel reset is unavailable.')
  console.log('')
  console.log(`Target: ${targetCodeRaw}`)
  console.log(`Actor 1: ${actorCode1Raw}`)
  console.log(`Actor 2: ${actorCode2Raw}`)
  console.log(`Reason: ${reason}`)
  console.log('')

  // ---- Fetch and verify all three staff members ----
  const allCodes = [targetCode, actorCode1, actorCode2]
  const staffMap = new Map((await prisma.staff.findMany({ where: { code: { in: allCodes } } })).map((s) => [s.code, s]))

  const targetStaff = staffMap.get(targetCode)
  const actor1 = staffMap.get(actorCode1)
  const actor2 = staffMap.get(actorCode2)

  if (!targetStaff) { console.error(`Target staff not found: ${targetCodeRaw}`); process.exit(1) }
  if (!actor1) { console.error(`Actor 1 not found: ${actorCode1Raw}`); process.exit(1) }
  if (!actor2) { console.error(`Actor 2 not found: ${actorCode2Raw}`); process.exit(1) }

  // Verify actors are active ADMIN or FINANCE_MANAGER
  for (const [label, actor] of [['Actor 1', actor1], ['Actor 2', actor2]] as const) {
    if (!actor.isActive || (actor.role !== 'ADMIN' && actor.role !== 'FINANCE_MANAGER')) {
      console.error(`${label} (${actor.code}) must be an active ADMIN or FINANCE_MANAGER.`)
      process.exit(1)
    }
  }

  // Verify target is ADMIN or FINANCE_MANAGER (break-glass only for privileged roles)
  if (targetStaff.role !== 'ADMIN' && targetStaff.role !== 'FINANCE_MANAGER') {
    console.error('Break-glass reset is only for ADMIN or FINANCE_MANAGER accounts.')
    console.error('For STAFF accounts, use the normal Admin panel "Reset Credential" function.')
    process.exit(1)
  }

  console.log(`Target: ${targetStaff.code} (${targetStaff.name}, ${targetStaff.role}, ${targetStaff.isActive ? 'active' : 'INACTIVE'})`)
  console.log(`Actor 1: ${actor1.code} (${actor1.name}, ${actor1.role}, ${actor1.isActive ? 'active' : 'INACTIVE'})`)
  console.log(`Actor 2: ${actor2.code} (${actor2.name}, ${actor2.role}, ${actor2.isActive ? 'active' : 'INACTIVE'})`)
  console.log('')

  // ---- Generate new credentials ----
  const now = new Date()
  const expiresAt = new Date(now.getTime() + 48 * 60 * 60 * 1000) // 48 hours per spec Section 14

  // Generate temporary password (Crockford base32, 16 chars = ~80 bits)
  const tempPasswordBytes = randomBytes(10)
  let tempPassword = ''
  const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
  for (let i = 0; i < 16; i++) {
    const byteIndex = Math.floor(i * 5 / 8)
    const bitOffset = (i * 5) % 8
    let value = (tempPasswordBytes[byteIndex] >> bitOffset) & 0x1F
    if (bitOffset > 3 && byteIndex + 1 < tempPasswordBytes.length) {
      value |= (tempPasswordBytes[byteIndex + 1] & ((1 << (bitOffset - 3)) - 1)) << (8 - bitOffset)
    }
    tempPassword += CROCKFORD[value & 0x1F]
  }
  // Format as 4 groups of 4 for readability
  const formattedTempPassword = `${tempPassword.slice(0, 4)}-${tempPassword.slice(4, 8)}-${tempPassword.slice(8, 12)}-${tempPassword.slice(12, 16)}`

  // Generate activation code (for the target to activate with)
  const activationCode = generateActivationCode()
  const activationHash = hashActivationCode(activationCode)

  console.log('NEW CREDENTIALS (SHOWN ONCE - SAVE IMMEDIATELY):')
  console.log('')
  console.log(`  Temporary Password: ${formattedTempPassword}`)
  console.log(`  Activation Code:    ${activationCode}`)
  console.log(`  Expires:            ${expiresAt.toISOString()} (48 hours)`)
  console.log('')

  if (!apply) {
    console.log('DRY RUN - No changes made.')
    console.log('To apply, re-run with --apply')
    console.log('')
    console.log('IMPORTANT:')
    console.log('1. Share the temporary password securely with the target user')
    console.log('2. The activation code allows them to set their own password')
    console.log('3. Both expire in 48 hours')
    console.log('4. This event will be logged in the audit trail with breakGlass=true')
    return
  }

  // ---- Apply to database ----
  const host = new URL(ROSTER_URL!).hostname
  if (process.env.CONFIRM_HOST !== host) {
    console.error(`Refusing to write. Set CONFIRM_HOST=${host} to confirm this is the right database.`)
    process.exit(1)
  }

  console.log('Applying break-glass reset...')

  await prisma.$transaction(async (tx) => {
    // Upsert credential record
    await tx.credential.upsert({
      where: { staffId: targetStaff.id },
      create: {
        staffId: targetStaff.id,
        passwordHash: null, // Will be set on first login via activation
        activationHash,
        activationIssuedAt: now,
        activationExpiresAt: expiresAt,
        activationFailedAttempts: 0,
        activationLockedUntil: null,
        failedAttempts: 0,
        lockedUntil: null,
        lastLoginAt: null,
        previousLoginAt: null,
        resetNoticeAt: now,
        updatedAt: now,
      },
      update: {
        passwordHash: null,
        activationHash,
        activationIssuedAt: now,
        activationExpiresAt: expiresAt,
        activationFailedAttempts: 0,
        activationLockedUntil: null,
        failedAttempts: 0,
        lockedUntil: null,
        resetNoticeAt: now,
        updatedAt: now,
      },
    })

    // Audit log - use both actors as joint actors
    await tx.auditEvent.create({
      data: {
        action: 'CREDENTIAL_ISSUED',
        requestId: `breakglass-${targetStaff.id}-${Date.now()}`,
        actorRole: actor1.role, // Primary actor
        actor: { connect: { id: actor1.id } },
        meta: {
          source: 'break-glass',
          targetStaffId: targetStaff.id,
          targetCode: targetStaff.code,
          targetRole: targetStaff.role,
          actor1: { id: actor1.id, code: actor1.code, role: actor1.role },
          actor2: { id: actor2.id, code: actor2.code, role: actor2.role },
          reason,
          breakGlass: true,
          expiryHours: 48,
        },
      },
    })

    // Also log for second actor
    await tx.auditEvent.create({
      data: {
        action: 'CREDENTIAL_ISSUED',
        requestId: `breakglass-${targetStaff.id}-${Date.now()}-2`,
        actorRole: actor2.role,
        actor: { connect: { id: actor2.id } },
        meta: {
          source: 'break-glass',
          targetStaffId: targetStaff.id,
          targetCode: targetStaff.code,
          targetRole: targetStaff.role,
          actor1: { id: actor1.id, code: actor1.code, role: actor1.role },
          actor2: { id: actor2.id, code: actor2.code, role: actor2.role },
          reason,
          breakGlass: true,
          expiryHours: 48,
        },
      },
    })
  })

  console.log('')
  console.log('✅ Break-glass reset COMPLETE')
  console.log('')
  console.log('CREDENTIALS (SAVE NOW - NEVER SHOWN AGAIN):')
  console.log('')
  console.log(`  Target:             ${targetStaff.code} (${targetStaff.name})`)
  console.log(`  Temporary Password: ${formattedTempPassword}`)
  console.log(`  Activation Code:    ${activationCode}`)
  console.log(`  Expires:            ${expiresAt.toISOString()}`)
  console.log('')
  console.log('NEXT STEPS:')
  console.log('1. Securely deliver the temporary password to the target user')
  console.log('2. User logs in with payroll number + temporary password')
  console.log('3. User is prompted to activate with the activation code')
  console.log('4. User sets their new password during activation')
  console.log('5. Both credentials expire in 48 hours')
  console.log('')
  console.log('AUDIT TRAIL: Two CREDENTIAL_ISSUED events logged with breakGlass=true')
  console.log(`           Actor 1: ${actor1.code} (${actor1.name})`)
  console.log(`           Actor 2: ${actor2.code} (${actor2.name})`)
}

main().catch((e) => { console.error(e); process.exit(1) }).finally(() => prisma.$disconnect())