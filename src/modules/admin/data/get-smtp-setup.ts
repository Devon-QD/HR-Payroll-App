import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  emptySmtpConfigurationFormValues,
  resolveSmtpConfiguration,
  toSmtpConfigurationFormValues,
  type SmtpConfigurationFormValues,
} from "@/src/modules/notifications/services/smtp-config";

export async function getSmtpSetupFormValues(): Promise<SmtpConfigurationFormValues> {
  try {
    const organizationId = await requireSessionOrganizationId();
    const configuration = await resolveSmtpConfiguration(organizationId);
    return toSmtpConfigurationFormValues(configuration);
  } catch {
    return emptySmtpConfigurationFormValues();
  }
}
