import type { Metadata } from "next";

import { SmtpSetupForm } from "@/src/modules/admin/components/smtp-setup-form";
import { getSmtpSetupFormValues } from "@/src/modules/admin/data/get-smtp-setup";

export const metadata: Metadata = {
  title: "Configure SMTP",
};

export const dynamic = "force-dynamic";

export default async function SmtpSetupPage() {
  const initialValues = await getSmtpSetupFormValues();

  return <SmtpSetupForm initialValues={initialValues} />;
}
