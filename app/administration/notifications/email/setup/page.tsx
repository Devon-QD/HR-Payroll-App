import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { SmtpSetupForm } from "@/src/modules/admin/components/smtp-setup-form";
import { getSmtpSetupFormValues } from "@/src/modules/admin/data/get-smtp-setup";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

export const metadata: Metadata = {
  title: "Mail server",
};

export const dynamic = "force-dynamic";

export default async function SmtpSetupPage() {
  const capabilities = await getUserCapabilities();
  if (!capabilities) redirect("/login");
  if (!capabilities.can("administration.view")) notFound();
  const initialValues = await getSmtpSetupFormValues();

  return <SmtpSetupForm initialValues={initialValues} />;
}
