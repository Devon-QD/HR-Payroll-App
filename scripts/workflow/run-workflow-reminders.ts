/**
 * One pass of the workflow reminders / escalation job (same as the scheduled
 * job `workflow-reminders-escalation`). Does nothing unless an organisation's
 * `workflow.engine` setting enables reminders or escalation.
 *   npx tsx scripts/workflow/run-workflow-reminders.ts
 */
import "dotenv/config";

import { prisma } from "../../lib/prisma";
import { runWorkflowReminders } from "../../src/modules/workflow/services/run-workflow-reminders";

runWorkflowReminders()
  .then(async (result) => {
    console.log(JSON.stringify(result));
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
