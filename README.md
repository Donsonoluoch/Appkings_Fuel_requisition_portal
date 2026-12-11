This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Importing the roster and activating accounts

The production login checks staff and credential records in the configured database. It does not read passwords from a CSV at login. `data/staff-roster.csv` is the account roster; its password column is ignored. Blank role cells default to `STAFF`. The roster importer accepts `ASL-PF001`, `PAY-001`, and `PFN ASL - P001`, canonicalizes all of them to `ASL-PF001` in the database, and login accepts all three formats. Existing `ASL-PFXXX` records remain unchanged; legacy `PAY-XXX` records are migrated to `ASL-PFXXX` when the roster is applied. Staff need a one-time activation code before they can set their own password.

The roster and activation tools use the direct owner-role database URL from `private/.env.roster`, separate from the app's `DATABASE_URL`.

1. Preview the roster import (dry run; no database changes):

   ```powershell
   npm run seed:roster
   ```

2. If the printed database host is correct, apply the roster. Set `ROSTER_ACTOR_CODE` to an existing active Admin code in that database:

   ```powershell
   $env:CONFIRM_HOST = "<host printed by the dry run>"
   $env:ROSTER_ACTOR_CODE = "ASL-PF001"
   npm run seed:roster -- --apply
   ```

3. Preview activation-code issuance for the roster:

   ```powershell
   npm run issue:activation-codes -- data/staff-roster.csv
   ```

4. Applying code issuance invalidates the existing passwords and sessions for every listed account, requiring each person to activate and choose a new password. Do this only when intended. Confirm the target host, then issue the codes. Use an active Admin code as the audit actor. Codes are printed only after a successful apply, are single-use, and expire after seven days:

   ```powershell
   $env:CONFIRM_HOST = "<host printed by the dry run>"
   npm run issue:activation-codes -- data/staff-roster.csv --apply --actor-code=ASL-PF001
   ```

   Deliver Admin and Finance Manager codes personally. Store and distribute all codes securely; they cannot be recovered after issuance.

5. Each user opens `/activate`, enters their payroll number and activation code, and chooses a new password. After activation, they sign in at `/login` with that payroll number and the password they chose. A CSV password is not a login password.

The roster importer updates and adds roster accounts; it does not delete database accounts absent from the CSV. Review and remove obsolete test accounts separately before production use. The old password-based CSV importer and hard-coded development seeder are retired; `data/users-to-add.csv` is not read by login or either roster tool.

### Full production data reset (destructive)

Use this only when intentionally erasing **all application data** while keeping the database schema and migrations. This permanently deletes staff, credentials/password hashes, activation codes, sessions, throttles, fuel requests, and the complete audit trail. The script does not reset or modify the schema. It recreates staff from `data/staff-roster.csv` only; issue activation codes separately afterward.

1. In your database provider, create and verify a restorable production backup/snapshot. Record its reference. Do not continue without a backup.
2. Preview the exact production host, database name, row counts, and roster totals. This command is read-only:

   ```powershell
   npm run reset:production-roster
   ```

3. Carefully verify the displayed host and database name identify the intended production database, and that the row counts and roster are expected. Then set the confirmations using those exact displayed values and your verified backup reference:

   ```powershell
   $env:CONFIRM_HOST = "<exact production host from dry run>"
   $env:CONFIRM_DATABASE = "<exact database name from dry run>"
   $env:CONFIRM_PRODUCTION_WIPE = "DELETE_ALL_PRODUCTION_DATA"
   $env:PRODUCTION_BACKUP_REFERENCE = "<verified provider backup/snapshot reference>"
   ```

4. Only after the backup and checks above, run the destructive command:

   ```powershell
   npm run reset:production-roster -- --apply
   ```

   The transaction clears all six current application tables and seeds the roster. If any database write fails, the transaction rolls back. The previous audit chain is erased; a new audit trail begins with the roster-bootstrap events.

5. Issue activation codes as a separate step. Verify the same host is printed, then apply with the canonical payroll number of the roster's Admin as the audit actor (replace `ASL-PF001` below if the Admin has a different payroll number):

   ```powershell
   npm run issue:activation-codes -- data/staff-roster.csv
   $env:CONFIRM_HOST = "<exact production host printed by the activation-code dry run>"
   npm run issue:activation-codes -- data/staff-roster.csv --apply --actor-code=ASL-PF001
   ```

   Codes are printed once. Save and deliver them securely; Admin and Finance Manager codes should be handed out personally. Users then activate at `/activate`, set their own passwords, and log in at `/login`.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
