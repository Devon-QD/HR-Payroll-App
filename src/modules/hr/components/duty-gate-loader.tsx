import { todayIsoDate } from "@/src/lib/today";
import { getSessionContext } from "@/src/modules/auth/data/get-session-context";
import { DutyGate } from "@/src/modules/hr/components/duty-gate";
import { getDutyDue } from "@/src/modules/hr/data/get-duty-sign-offs";

/** In the root layout. If it can't be read, nobody is kept out of the app. */
export async function DutyGateLoader() {
  const { capabilities } = await getSessionContext();
  if (!capabilities?.employeeId) return null;
  const today = todayIsoDate();
  const due = await getDutyDue(capabilities, today).catch((error: unknown) => {
    console.error("[duty] could not look for a form to sign:", error);
    return null;
  });
  return <DutyGate due={due} today={today} />;
}
