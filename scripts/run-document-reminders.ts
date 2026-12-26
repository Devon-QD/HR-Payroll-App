/**
 * Runs the document expiry reminders once, as the scheduler does. Staging
 * has its background jobs off, so its tests start this by hand.
 */
import "dotenv/config";

import { prisma } from "../lib/prisma";
import { notifyExpiringDocuments } from "../src/modules/hr/services/notify-expiring-documents";

notifyExpiringDocuments()
  .then((result) => console.log(JSON.stringify(result)))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
