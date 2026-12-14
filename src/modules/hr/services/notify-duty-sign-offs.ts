import { NotificationSeverity } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { loadHolidaySet } from "@/src/modules/communication/helpdesk/services/help-desk-directory";
import { dutyHrPermissions } from "@/src/modules/hr/lib/duty-access";
import { DUTY_SETTING_CODE, dutyName, OPEN_DUTY, parseDutyDetails, parseDutySettings } from "@/src/modules/hr/lib/duty-sign-off";
import { addIsoDays, countWorkingDays } from "@/src/modules/hr/lib/whos-out-live";
import { resolveRecipientsByPermissions } from "@/src/modules/notifications/lib/resolve-notification-recipients";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

const at = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const iso = (date: Date) => date.toISOString().slice(0, 10);
const include = { employee: { select: { user: { select: { id: true, isActive: true } } } } } as const;
const find = (id: string) => prisma.dutySignOff.findUniqueOrThrow({ where: { id }, include });
type Row = Awaited<ReturnType<typeof find>>;
type Message = { title: string; message: string; to: (string | null | undefined)[]; warn?: boolean; every?: number; /** They may not open the app: they are away. */ email?: boolean };

const employeeUser = (row: Row) => (row.employee.user?.isActive ? row.employee.user.id : null);
/** HR, never the person the form is about. */
const hrUsers = async (row: Row) => (await resolveRecipientsByPermissions(row.organizationId, [...dutyHrPermissions(row.kind)])).map((u) => u.userId).filter((id) => id !== row.employee.user?.id);

async function send(row: Row, { title, message, to, warn, every, email = false }: Message, today = todayIsoDate()): Promise<boolean> {
  const ids = [...new Set(to.filter((id): id is string => Boolean(id)))];
  if (ids.length === 0) return false;
  if (every && (await prisma.notification.findFirst({ where: { relatedType: "DutySignOff", relatedId: row.id, title, createdAt: { gte: at(addIsoDays(today, 1 - every)) } }, select: { id: true } }))) return false;
  const address = new Map(email ? (await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true } })).map((u) => [u.id, u.email]) : []);
  await createSystemNotification({ title, message, severity: warn ? NotificationSeverity.WARNING : NotificationSeverity.INFORMATION, moduleKey: "hr", actionUrl: `/me/duty/${row.id}`, relatedType: "DutySignOff", relatedId: row.id, recipients: ids.map((userId) => ({ userId, email: address.get(userId) ?? null, sendEmail: email })), ...(email ? { email: { actionLabel: "Open the form" } } : {}) });
  return true;
}

export type DutyNews = "STARTED" | "SIGNED" | "FOR_HR" | "NOT_BACK" | "COMPLETED" | "RECALLED" | "RECALL_DROPPED";

/** Tell whoever is next. Never throws: the form is on their To do either way. */
export async function tellAboutDuty(id: string, news: DutyNews): Promise<void> {
  try {
    const row = await find(id);
    const { name } = parseDutyDetails(row.details);
    const own = employeeUser(row);
    const form = dutyName(row.kind);
    const saidSo = row.notBackByUserId != null && row.notBackByUserId === row.employee.user?.id;
    const message: Message =
      news === "STARTED" ? (own
        ? { title: `Sign your ${form}`, message: row.kind === "LEAVE" ? "Say which day you came back to work, and sign." : "Say which day you started work, and sign.", to: [own] }
        : { title: `${row.kind === "LEAVE" ? "Resumption" : "Assumption"} of duty needed: ${name}`, message: "They have no login. Record the form they sign on paper.", to: await hrUsers(row) })
      : news === "SIGNED" ? { title: `Confirm ${form}: ${name}`, message: `They signed that they were at work from ${formatDisplayDate(row.resumedOn)}.`, to: row.supervisorUserId ? [row.supervisorUserId] : await hrUsers(row) }
      : news === "FOR_HR" ? { title: `${row.kind === "LEAVE" ? "Resumption" : "Assumption"} of duty to settle: ${name}`, message: `At work from ${formatDisplayDate(row.confirmedOn)}. Expected ${formatDisplayDate(row.expectedOn)}.`, to: await hrUsers(row), warn: true }
      : news === "NOT_BACK" ? { title: `Not at work: ${name}`, message: `Expected ${formatDisplayDate(row.expectedOn)}. ${saidSo ? "They say" : "Their supervisor says"} they are not at work.${row.notBackNote ? ` ${row.notBackNote}` : ""}`, to: [...(await hrUsers(row)), saidSo ? row.supervisorUserId : null], warn: true }
      : news === "RECALLED" ? (own
        ? { title: `You are called back to work on ${formatDisplayDate(row.recalledFor)}`, message: `${row.recallReason ?? ""} Sign your resumption of duty that day. The leave you don't take goes back to your balance once your return is confirmed.`.trim(), to: [own], warn: true, email: true }
        : { title: `Called back to work: ${name}`, message: `For ${formatDisplayDate(row.recalledFor)}. They have no login, so tell them yourself and record the form they sign on paper.`, to: await hrUsers(row), warn: true })
      : news === "RECALL_DROPPED" ? { title: "You are no longer called back to work", message: `Your leave goes on as approved. You are expected at work on ${formatDisplayDate(row.expectedOn)}.`, to: [own], email: true }
      : { title: `Your ${form} is complete`, message: `${row.reference}: at work from ${formatDisplayDate(row.confirmedOn)}.${row.leaveEndWas ? ` Your leave ended early${Number(row.leaveDaysReturned) > 0 ? `. Days given back to your balance: ${Number(row.leaveDaysReturned)}` : ""}.` : ""}`, to: [own] };
    await send(row, message);
  } catch (error) {
    console.error("[duty] could not send a notification:", error);
  }
}

/** Employee and supervisor from the day after; HR once two working days have passed. */
export async function notifyDutySignOffs(today = todayIsoDate()): Promise<{ considered: number; sent: number }> {
  const [rows, settings] = await Promise.all([
    prisma.dutySignOff.findMany({ where: { status: { in: [...OPEN_DUTY] }, expectedOn: { lt: at(today) } }, include }),
    prisma.domainSetting.findMany({ where: { settingCode: DUTY_SETTING_CODE }, select: { organizationId: true, value: true } }),
  ]);
  const off = new Set(settings.filter((s) => parseDutySettings(s.value)?.on === false).map((s) => s.organizationId));
  const holidays = new Map<string, Set<string>>();
  let sent = 0;
  for (const row of rows) {
    if (off.has(row.organizationId)) continue;
    if (!holidays.has(row.organizationId)) holidays.set(row.organizationId, await loadHolidaySet(row.organizationId, at(addIsoDays(today, -90))));
    const { name } = parseDutyDetails(row.details);
    const form = dutyName(row.kind), Form = form.replace(/^./, (letter) => letter.toUpperCase());
    const due = formatDisplayDate(row.expectedOn);
    const worked = (since: Date) => countWorkingDays(addIsoDays(iso(since), 1), today, holidays.get(row.organizationId)!);
    const messages: Message[] = [];
    if (row.status === "AWAITING_EMPLOYEE" && worked(row.expectedOn) > 0) {
      messages.push({ title: `Your ${form} is not signed`, message: `You were expected at work on ${due}. Sign it, or tell HR if you are not at work.`, to: [employeeUser(row)], warn: true, every: 3 });
      if (!row.notBackAt) messages.push({ title: `Is ${name} at work?`, message: `Expected ${due}, and nothing is signed. Ask them to sign, or tell HR they are not at work.`, to: [row.supervisorUserId], every: 3 });
      if (worked(row.expectedOn) > 2) messages.push({ title: `${Form} not signed: ${name}`, message: `Expected ${due}.`, to: await hrUsers(row), warn: true, every: 7 });
    } else if (row.status === "AWAITING_SUPERVISOR" && worked(row.employeeSignedAt!) > 0) {
      messages.push({ title: `Confirm ${form}: ${name}`, message: `They signed that they were at work from ${formatDisplayDate(row.resumedOn)}.`, to: [row.supervisorUserId], every: 3 });
      if (worked(row.employeeSignedAt!) > 4) messages.push({ title: `${Form} not confirmed: ${name}`, message: "Their supervisor has not confirmed it. HR can confirm it instead.", to: await hrUsers(row), warn: true, every: 7 });
    } else if (row.status === "AWAITING_HR") {
      messages.push({ title: `${Form} to settle: ${name}`, message: `Expected ${due}.`, to: await hrUsers(row), warn: true, every: 7 });
    }
    for (const message of messages) if (await send(row, message, today)) sent += 1;
  }
  return { considered: rows.length, sent };
}
