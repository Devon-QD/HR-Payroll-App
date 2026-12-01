/**
 * One pass of the communication jobs (same as the scheduled jobs
 * `announcements-publish-and-remind` and `inbox-daily-digest`):
 * publishes due scheduled announcements, sends the day-3 / day-1
 * acknowledgement reminders, and queues daily digests (only where the
 * organisation switched digests on and the person opted in).
 *   npx tsx scripts/communication/run-communication-jobs.ts
 */
import "dotenv/config";

import { prisma } from "../../lib/prisma";
import { runAnnouncementJobs } from "../../src/modules/communication/announcements/services/announcement-service";
import { sendInboxDigests } from "../../src/modules/communication/inbox/services/send-inbox-digest";

async function main() {
  const announcements = await runAnnouncementJobs();
  const digests = await sendInboxDigests();
  console.log(JSON.stringify({ announcements, digests }));
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
