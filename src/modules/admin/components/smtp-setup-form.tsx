"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  PlugZap,
  Save,
  Server,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormPageActions } from "@/src/components/layout/page-actions";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  saveSmtpConfiguration,
  verifySmtpConfigurationAction,
  type SmtpConfigurationFormState,
} from "@/src/modules/admin/actions/save-smtp-configuration";
import { AdministrationNav } from "@/src/modules/admin/components/administration-nav";
import {
  getSmtpProviderPreset,
  SMTP_PROVIDER_PRESETS,
  type SmtpProviderId,
} from "@/src/modules/notifications/lib/smtp-provider-presets";
import type { SmtpConfigurationFormValues } from "@/src/modules/notifications/services/smtp-config";

type SmtpSetupFormProps = {
  initialValues: SmtpConfigurationFormValues;
};

const initialState: SmtpConfigurationFormState = {
  status: "idle",
  message: "",
};

export function SmtpSetupForm({ initialValues }: SmtpSetupFormProps) {
  const router = useRouter();
  const [saveState, saveAction, savePending] = useActionState(
    saveSmtpConfiguration,
    initialState,
  );
  const [verifyState, verifyAction, verifyPending] = useActionState(
    verifySmtpConfigurationAction,
    initialState,
  );

  const [provider, setProvider] = useState<SmtpProviderId>(
    initialValues.provider,
  );
  const [host, setHost] = useState(initialValues.host);
  const [port, setPort] = useState(String(initialValues.port));
  const [secure, setSecure] = useState(initialValues.secure);
  const [username, setUsername] = useState(initialValues.username);
  const [fromName, setFromName] = useState(initialValues.fromName);
  const [fromEmail, setFromEmail] = useState(initialValues.fromEmail);
  const [replyTo, setReplyTo] = useState(initialValues.replyTo);
  const [enabled, setEnabled] = useState(initialValues.enabled);
  const [connectionTimeoutMs, setConnectionTimeoutMs] = useState(
    String(initialValues.connectionTimeoutMs),
  );
  const [maxConnections, setMaxConnections] = useState(
    String(initialValues.maxConnections),
  );

  const preset = getSmtpProviderPreset(provider);
  const pending = savePending || verifyPending;

  useEffect(() => {
    if (saveState.status === "success") {
      toast.success(saveState.message);
      router.refresh();
    }
    if (saveState.status === "error") {
      toast.error(saveState.message);
    }
  }, [saveState, router]);

  useEffect(() => {
    if (verifyState.status === "success") {
      toast.success(verifyState.message);
    }
    if (verifyState.status === "error") {
      toast.error(verifyState.message);
    }
  }, [verifyState]);

  function applyProvider(nextProvider: SmtpProviderId) {
    const next = getSmtpProviderPreset(nextProvider);
    setProvider(nextProvider);
    if (next.id !== "custom") {
      setHost(next.host);
      setPort(String(next.port));
      setSecure(next.secure);
    }
  }

  return (
    <PageShell size="lg">
      <AdministrationNav />

      <PageHeader
        title="Configure SMTP"
        description="Choose your email provider, enter credentials, and enable outbound system email."
        backHref="/administration/notifications/email"
        backLabel="System Email"
        actions={
          <FormPageActions cancelHref="/administration/notifications/email">
            <Button
              type="submit"
              form="smtp-setup-form"
              formAction={verifyAction}
              variant="outline"
              disabled={pending}
            >
              <PlugZap />
              {verifyPending ? "Verifying…" : "Verify connection"}
            </Button>
            <Button
              type="submit"
              form="smtp-setup-form"
              formAction={saveAction}
              disabled={pending}
            >
              <Save />
              {savePending ? "Saving…" : "Save configuration"}
            </Button>
          </FormPageActions>
        }
      />

      {initialValues.source === "env" ? (
        <p className="rounded-lg border border-border/70 bg-muted/20 px-4 py-3 text-sm text-muted-foreground">
          Values below were loaded from environment variables. Saving creates an
          organization SMTP setting that the app will prefer going forward.
        </p>
      ) : null}

      <form id="smtp-setup-form" action={saveAction} className="space-y-8">
        <input type="hidden" name="verifyAfterSave" value="on" />

        <section aria-labelledby="provider-heading">
          <div className="mb-4 flex items-center gap-2">
            <Server className="size-4 text-muted-foreground" />
            <h2
              id="provider-heading"
              className="text-sm font-semibold tracking-wide uppercase"
            >
              Provider
            </h2>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            <div className="md:col-span-2">
              <label htmlFor="provider" className="text-sm font-medium">
                Email provider
              </label>
              <select
                id="provider"
                name="provider"
                className="mt-2 flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50"
                value={provider}
                onChange={(event) =>
                  applyProvider(event.target.value as SmtpProviderId)
                }
              >
                {SMTP_PROVIDER_PRESETS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
              <p className="mt-2 text-xs text-muted-foreground">{preset.help}</p>
            </div>

            <label className="flex items-start gap-3 md:col-span-2">
              <input
                type="checkbox"
                name="enabled"
                checked={enabled}
                onChange={(event) => setEnabled(event.target.checked)}
                className="mt-0.5 size-4"
              />
              <span>
                <span className="block text-sm font-medium">
                  Enable SMTP delivery
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  When enabled, queued system emails and payslip mail can be
                  sent.
                </span>
              </span>
            </label>
          </div>
        </section>

        <section aria-labelledby="connection-heading">
          <div className="mb-4 flex items-center gap-2">
            <PlugZap className="size-4 text-muted-foreground" />
            <h2
              id="connection-heading"
              className="text-sm font-semibold tracking-wide uppercase"
            >
              Connection
            </h2>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            <div className="md:col-span-2">
              <label htmlFor="host" className="text-sm font-medium">
                SMTP host
              </label>
              <Input
                id="host"
                name="host"
                className="mt-2"
                value={host}
                onChange={(event) => setHost(event.target.value)}
                placeholder={preset.host || "smtp.example.com"}
                autoComplete="off"
              />
            </div>

            <div>
              <label htmlFor="port" className="text-sm font-medium">
                Port
              </label>
              <Input
                id="port"
                name="port"
                className="mt-2"
                inputMode="numeric"
                value={port}
                onChange={(event) => setPort(event.target.value)}
                autoComplete="off"
              />
            </div>

            <label className="flex items-start gap-3 pt-8">
              <input
                type="checkbox"
                name="secure"
                checked={secure}
                onChange={(event) => setSecure(event.target.checked)}
                className="mt-0.5 size-4"
              />
              <span>
                <span className="block text-sm font-medium">
                  Use implicit TLS (port 465)
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  Leave off for STARTTLS on port 587 (most providers).
                </span>
              </span>
            </label>

            <div>
              <label htmlFor="username" className="text-sm font-medium">
                Username
              </label>
              <Input
                id="username"
                name="username"
                className="mt-2"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder={preset.usernameHint}
                autoComplete="off"
              />
              <p className="mt-1 text-xs text-muted-foreground">
                {preset.usernameHint}
              </p>
            </div>

            <div>
              <label htmlFor="password" className="text-sm font-medium">
                Password / API token
              </label>
              <Input
                id="password"
                name="password"
                type="password"
                className="mt-2"
                placeholder={
                  initialValues.passwordConfigured
                    ? "Leave blank to keep current password"
                    : preset.passwordHint
                }
                autoComplete="new-password"
              />
              <p className="mt-1 text-xs text-muted-foreground">
                {initialValues.passwordConfigured
                  ? "A password is already stored. Leave blank to keep it."
                  : preset.passwordHint}
              </p>
            </div>
          </div>
        </section>

        <section aria-labelledby="sender-heading">
          <div className="mb-4 flex items-center gap-2">
            <CheckCircle2 className="size-4 text-muted-foreground" />
            <h2
              id="sender-heading"
              className="text-sm font-semibold tracking-wide uppercase"
            >
              Sender
            </h2>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <label htmlFor="fromName" className="text-sm font-medium">
                From name
              </label>
              <Input
                id="fromName"
                name="fromName"
                className="mt-2"
                value={fromName}
                onChange={(event) => setFromName(event.target.value)}
                autoComplete="off"
              />
            </div>

            <div>
              <label htmlFor="fromEmail" className="text-sm font-medium">
                From email
              </label>
              <Input
                id="fromEmail"
                name="fromEmail"
                type="email"
                className="mt-2"
                value={fromEmail}
                onChange={(event) => setFromEmail(event.target.value)}
                autoComplete="off"
                required={enabled}
              />
            </div>

            <div className="md:col-span-2">
              <label htmlFor="replyTo" className="text-sm font-medium">
                Reply-to{" "}
                <span className="font-normal text-muted-foreground">
                  (optional)
                </span>
              </label>
              <Input
                id="replyTo"
                name="replyTo"
                type="email"
                className="mt-2"
                value={replyTo}
                onChange={(event) => setReplyTo(event.target.value)}
                autoComplete="off"
              />
            </div>
          </div>
        </section>

        <details className="rounded-lg border border-border/70 px-4 py-3">
          <summary className="cursor-pointer text-sm font-medium">
            Advanced
          </summary>
          <div className="mt-4 grid gap-5 md:grid-cols-2">
            <div>
              <label
                htmlFor="connectionTimeoutMs"
                className="text-sm font-medium"
              >
                Connection timeout (ms)
              </label>
              <Input
                id="connectionTimeoutMs"
                name="connectionTimeoutMs"
                className="mt-2"
                inputMode="numeric"
                value={connectionTimeoutMs}
                onChange={(event) =>
                  setConnectionTimeoutMs(event.target.value)
                }
                autoComplete="off"
              />
            </div>
            <div>
              <label htmlFor="maxConnections" className="text-sm font-medium">
                Max connections
              </label>
              <Input
                id="maxConnections"
                name="maxConnections"
                className="mt-2"
                inputMode="numeric"
                value={maxConnections}
                onChange={(event) => setMaxConnections(event.target.value)}
                autoComplete="off"
              />
            </div>
          </div>
        </details>
      </form>
    </PageShell>
  );
}
