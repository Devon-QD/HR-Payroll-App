"use server";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

import { revalidatePath } from "next/cache";

import { getApplicationChrome } from "@/src/modules/admin/data/get-application-chrome";
import { queueEmail } from "@/src/modules/notifications/services/email-queue";
import { processEmailQueue } from "@/src/modules/notifications/services/process-email-queue";
import { wrapSystemEmailHtml } from "@/src/modules/notifications/services/render-email-template";
import { verifySmtpConnection } from "@/src/modules/notifications/services/smtp-transport";

export type SystemEmailActionState = {
  status: "idle" | "success" | "error";
  message: string;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export async function sendSystemTestEmail(
  _previousState: SystemEmailActionState,
  formData: FormData,
): Promise<SystemEmailActionState> {
  const actor = await requireActor(
    "administration.manage",
    "administration.manage_domain_setting",
  );

  if (!actor.ok) {
    return {
      status: "error",
      message: actor.message,
    };
  }

  const recipientEmail = textValue(formData, "recipientEmail");

  if (!recipientEmail || !recipientEmail.includes("@")) {
    return {
      status: "error",
      message: "Enter the email address to send the test to, for example name@example.com.",
    };
  }

  try {
    await verifySmtpConnection();

    const chrome = await getApplicationChrome();
    const brandName = chrome.organizationName;

    await queueEmail({
      organizationId: await getSessionOrganizationId(),
      moduleKey: "administration",
      relatedType: "SMTP_TEST",
      recipientEmail,
      subject: `${brandName} SMTP test`,
      textBody: `This message confirms that ${brandName} SMTP delivery is configured.`,
      htmlBody: wrapSystemEmailHtml({
        heading: "SMTP test successful",
        brandName,
        bodyHtml: `<p>This message confirms that ${brandName} can connect to the configured SMTP service and deliver system notifications.</p>`,
      }),
      priority: "HIGH",
      maximumAttempts: 1,
    });

    const result = await processEmailQueue(5);

    revalidatePath("/administration/notifications/email");

    if (result.sent < 1) {
      return {
        status: "error",
        message:
          "The test email is waiting to go out but hasn't been sent yet. Check the delivery list on this page for the reason.",
      };
    }

    return {
      status: "success",
      message: `Test email sent to ${recipientEmail}.`,
    };
  } catch (error: unknown) {
    console.error("SMTP test failed:", error);

    return {
      status: "error",
      message: error instanceof Error
          ? `The test email couldn't be sent: ${error.message}. Check the email server settings and try again.`
          : "The test email couldn't be sent. Check the email server settings and try again.",
    };
  }
}

export async function processSystemEmailQueue(): Promise<
  { ok: true } | { ok: false; message: string }
> {
  const actor = await requireActor(
    "administration.manage",
    "administration.manage_domain_setting",
  );
  if (!actor.ok) {
    return { ok: false, message: actor.message };
  }

  await processEmailQueue(50);

  revalidatePath("/administration/notifications/email");
  return { ok: true };
}
