import 'dotenv/config'
import mongoose from 'mongoose'
import { runNoShowSweep } from '../services/noShowService.js'

/**
 * One-time cleanup of accepted jobs that were never started.
 *   node src/scripts/cleanupStuckBookings.js [hours]          → only LISTS what it would remove (default 24h overdue)
 *   node src/scripts/cleanupStuckBookings.js [hours] --apply  → removes them
 * Does not change any timing in the running app.
 */
const hours = Number(process.argv.find((a) => /^\d+(\.\d+)?$/.test(a))) || 24
const apply = process.argv.includes('--apply')

await mongoose.connect(process.env.MONGODB_URI)
const extraMinutes = hours * 60
if (!apply) {
  const rows = await runNoShowSweep(new Date(), { dryRun: true, extraMinutes })
  console.log(`DRY RUN — ${rows.length} worker assignment(s) more than ${hours}h past their start deadline:`)
  rows.forEach((r) => console.log(`  booking …${r.bookingId.slice(-6)} ${r.type} ${r.status}/${r.assignment} worker …${r.labourId.slice(-4)} deadline ${r.deadline.toISOString()}`))
  console.log('Nothing was changed. Re-run with --apply to remove them.')
} else {
  const n = await runNoShowSweep(new Date(), { extraMinutes })
  console.log(`Removed ${n} stuck assignment(s).`)
}
await mongoose.disconnect()
process.exit(0)
