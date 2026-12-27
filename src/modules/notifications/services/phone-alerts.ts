import { prisma } from "@/lib/prisma";
import { mayAlert, PHONE_ALERT_GAP_MS, PHONE_ALERTS_SETTING_CODE, parsePhoneAlertsSetting, phoneAlertEndpoint } from "@/src/modules/notifications/lib/phone-alerts";
import { type AlertKey, makeAlertKey, signAlert } from "@/src/modules/notifications/lib/phone-alert-key";
import { decryptAccountNumber, encryptAccountNumber } from "@/src/modules/payroll/lib/bank-account-crypto";

const KEY_ID = "server";

/** The organisation's switch: Settings → Communication → Phone alerts. */
export async function phoneAlertsAllowed(organizationId: string): Promise<boolean> {
  const row = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: PHONE_ALERTS_SETTING_CODE } },
    select: { value: true, status: true },
  });
  return parsePhoneAlertsSetting(row?.status === "ACTIVE" ? row.value : null);
}

async function readKey(): Promise<AlertKey | null> {
  const row = await prisma.phoneAlertKey.findUnique({ where: { id: KEY_ID } });
  if (!row) return null;
  try {
    const privateKey = decryptAccountNumber(row.privateKeyEncrypted);
    return privateKey ? { publicKey: row.publicKey, privateKey } : null;
  } catch {
    // A backup restored where the encryption key differs: this key is of no use here.
    return null;
  }
}

/** The key phones subscribe with; made the first time it is needed. */
export async function phoneAlertPublicKey(): Promise<string> {
  const known = await readKey();
  if (known) return known.publicKey;
  const made = makeAlertKey();
  const unusable = await prisma.phoneAlertKey.findUnique({ where: { id: KEY_ID }, select: { publicKey: true } });
  if (unusable) {
    // Phones signed up with the lost key can't be reached any more; they turn alerts on again.
    await prisma.$transaction([
      prisma.phoneAlertDevice.deleteMany({}),
      prisma.phoneAlertKey.deleteMany({ where: { id: KEY_ID, publicKey: unusable.publicKey } }),
    ]);
  }
  await prisma.phoneAlertKey.createMany({
    data: [{ id: KEY_ID, publicKey: made.publicKey, privateKeyEncrypted: encryptAccountNumber(made.privateKey)! }],
    skipDuplicates: true,
  });
  // Someone else may have made it at the same moment: use the one that was kept.
  return (await readKey())?.publicKey ?? made.publicKey;
}

type SendResult = "sent" | "gone" | "failed";

/** One alert, with nothing in it: the phone shows its own fixed line. */
async function send(key: AlertKey, endpoint: string): Promise<SendResult> {
  const address = phoneAlertEndpoint(endpoint);
  if (!address) return "gone";
  try {
    const response = await fetch(address, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: `vapid t=${signAlert(key, address, new Date())}, k=${key.publicKey}`,
        TTL: "43200",
        Urgency: "normal",
        // A phone that was off gets one alert when it comes back, not a pile.
        Topic: "new",
      },
    });
    if (response.status === 404 || response.status === 410) return "gone";
    return response.ok ? "sent" : "failed";
  } catch {
    return "failed";
  }
}

/** Buzz the phones of these people, where they and their organisation have it on. */
export async function sendPhoneAlerts(userIds: readonly string[]): Promise<void> {
  const now = new Date();
  const devices = await prisma.phoneAlertDevice.findMany({
    where: { userId: { in: [...userIds] }, user: { isActive: true } },
    select: { id: true, endpoint: true, lastSentAt: true, user: { select: { organizationId: true } } },
  });
  const due = devices.filter((device) => mayAlert(device.lastSentAt, now));
  if (due.length === 0) return;
  const organizations = [...new Set(due.map((device) => device.user.organizationId))];
  const allowed = new Set((await Promise.all(organizations.map(async (id) => ((await phoneAlertsAllowed(id)) ? id : null)))).filter(Boolean));
  const key = allowed.size > 0 ? await readKey() : null;
  if (!key) return;
  await Promise.all(
    due.filter((device) => allowed.has(device.user.organizationId)).map(async (device) => {
      // Take the turn first, so two notices at once still make one buzz.
      const turn = await prisma.phoneAlertDevice.updateMany({
        where: { id: device.id, OR: [{ lastSentAt: null }, { lastSentAt: { lte: new Date(now.getTime() - PHONE_ALERT_GAP_MS) } }] },
        data: { lastSentAt: now },
      });
      if (turn.count === 0) return;
      const result = await send(key, device.endpoint);
      if (result === "gone") await prisma.phoneAlertDevice.deleteMany({ where: { id: device.id } });
      if (result === "failed") await prisma.phoneAlertDevice.updateMany({ where: { id: device.id }, data: { lastSentAt: device.lastSentAt } });
    }),
  );
}

/** "Send a test" to one of this person's own phones. */
export async function sendTestAlert(userId: string, endpoint: string): Promise<SendResult> {
  const [device, key] = await Promise.all([prisma.phoneAlertDevice.findFirst({ where: { userId, endpoint }, select: { id: true } }), readKey()]);
  if (!device || !key) return "gone";
  const result = await send(key, endpoint);
  if (result === "gone") await prisma.phoneAlertDevice.deleteMany({ where: { id: device.id } });
  return result;
}
