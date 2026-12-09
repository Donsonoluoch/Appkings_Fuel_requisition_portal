/**
 * seed-staff.ts
 *
 * Seeds the database with staff members and issues activation codes.
 * This is a one-time setup script for development.
 *
 * Usage:
 *   npx tsx roster-tools/seed-staff.ts
 */

import { config } from 'dotenv'
import { PrismaNeon } from '@prisma/adapter-neon'
import { PrismaClient } from '../src/generated/prisma/client'
import { generateActivationCode, hashActivationCode } from '../src/lib/auth-utils'

// The owner-role connection lives in a gitignored file
config({ path: 'private/.env.roster' })
const ROSTER_URL = process.env.ROSTER_DATABASE_URL
if (!ROSTER_URL) {
  console.error('Set ROSTER_DATABASE_URL in private/.env.roster (the direct, owner-role connection string).')
  process.exit(1)
}
const prisma = new PrismaClient({ adapter: new PrismaNeon({ connectionString: ROSTER_URL }) })

type RoleName = 'STAFF' | 'ADMIN' | 'FINANCE_MANAGER'

interface StaffInput {
  code: string
  name: string
  role: RoleName
}

const STAFF: StaffInput[] = [
  // Payroll codes in PFN ASL - P001 format
  { code: 'PFN ASL - P001', name: 'Bernard Onyango', role: 'STAFF' },
  { code: 'PFN ASL - P002', name: 'Collins Kiprop', role: 'STAFF' },
  { code: 'PFN ASL - P003', name: 'David Ochieng', role: 'STAFF' },
  { code: 'PFN ASL - P004', name: 'Dennis Mutua', role: 'STAFF' },
  { code: 'PFN ASL - P005', name: 'Eliud Kosgei', role: 'STAFF' },
  { code: 'PFN ASL - P006', name: 'Eric Wanyama', role: 'STAFF' },
  { code: 'PFN ASL - P007', name: 'Geoffrey Otieno', role: 'STAFF' },
  { code: 'PFN ASL - P008', name: 'Hillary Kibet', role: 'STAFF' },
  { code: 'PFN ASL - P009', name: 'James Mwangi', role: 'ADMIN' },
  { code: 'PFN ASL - P010', name: 'Kevin Cheruiyot', role: 'FINANCE_MANAGER' },
  { code: 'PFN ASL - P011', name: 'Shadrack Ngetich', role: 'STAFF' },
]

async function main() {
  console.log('Seeding staff members...')

  // Check if staff already exist
  const existingStaff = await prisma.staff.findMany()
  if (existingStaff.length > 0) {
    console.log(`Found ${existingStaff.length} existing staff members. Skipping staff creation.`)
  } else {
    // Create staff members
    for (const s of STAFF) {
      await prisma.staff.create({
        data: {
          code: s.code,
          name: s.name,
          role: s.role,
          isActive: true,
        },
      })
      console.log(`Created staff: ${s.code} - ${s.name} (${s.role})`)
    }
    console.log('Staff creation complete.')
  }

  // Now create credentials and issue activation codes
  console.log('\nIssuing activation codes...')

  const allStaff = await prisma.staff.findMany()
  const now = new Date()
  const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000) // 7 days for bulk issuance

  // Find an ADMIN to act as the actor for audit logging
  const adminStaff = allStaff.find(s => s.role === 'ADMIN' && s.isActive)
  if (!adminStaff) {
    console.error('No active ADMIN found in database.')
    process.exit(1)
  }

  const outputRows: Array<{
    code: string
    name: string
    activationCode: string
    expiresAt: string
    role: string
  }> = []

  // Use a longer transaction timeout (15 seconds)
  await prisma.$transaction(
    async (tx) => {
      for (const staff of allStaff) {
        const existingCredential = await tx.credential.findUnique({ where: { staffId: staff.id } })

        const activationCode = generateActivationCode()
        const activationHash = hashActivationCode(activationCode)

        if (existingCredential) {
          // Update existing credential
          await tx.credential.update({
            where: { staffId: staff.id },
            data: {
              activationHash,
              activationIssuedAt: now,
              activationExpiresAt: expiresAt,
              activationFailedAttempts: 0,
              activationLockedUntil: null,
              resetNoticeAt: now,
              updatedAt: now,
            },
          })
        } else {
          // Create new credential
          await tx.credential.create({
            data: {
              staffId: staff.id,
              passwordHash: null, // Not activated yet
              activationHash,
              activationIssuedAt: now,
              activationExpiresAt: expiresAt,
              activationFailedAttempts: 0,
              failedAttempts: 0,
              resetNoticeAt: now,
              updatedAt: now,
            },
          })
        }

        // Audit log
        await tx.auditEvent.create({
          data: {
            action: 'CREDENTIAL_ISSUED',
            requestId: `cred-${staff.id}-${Date.now()}`,
            actorRole: 'ADMIN',
            actor: { connect: { id: adminStaff.id } },
            meta: { source: 'seed-script', staffId: staff.id, code: staff.code },
          },
        })

        outputRows.push({
          code: staff.code,
          name: staff.name,
          activationCode,
          expiresAt: expiresAt.toISOString(),
          role: staff.role,
        })

        console.log(`Created credential for: ${staff.code} - ${staff.name} (${staff.role})`)
      }
    },
    { timeout: 15000 }
  )

  // Output the codes (ONLY TIME THEY ARE SHOWN)
  console.log('\n========================================')
  console.log('ACTIVATION CODES (SAVE NOW - NEVER SHOWN AGAIN):')
  console.log('========================================\n')
  console.log(['code', 'name', 'role', 'activationCode', 'expiresAt'].join(', '))
  for (const r of outputRows) {
    console.log([r.code, r.name, r.role, r.activationCode, r.expiresAt].join(', '))
  }
  console.log('\n========================================')
  console.log('IMPORTANT: Distribute these codes securely (e.g., sealed envelopes, secure messaging).')
  console.log('Each code is single-use and expires in 7 days.')
  console.log('========================================\n')

  await prisma.$disconnect()
}

main().catch((e) => { console.error(e); process.exit(1) })