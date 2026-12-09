import type { Metadata } from "next";
import { headers } from "next/headers";

import { Badge } from "@/components/ui/badge";
import { formatDisplayDateTime } from "@/src/lib/format";
import { CalmCard } from "@/src/components/record/detail";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { resolveRequestOrigin } from "@/src/modules/assets/lib/asset-qr";
import { CreateApiKeyForm, RevokeApiKeyForm } from "@/src/modules/registry/components/api-key-forms";
import { requireRegistrySettingsViewer } from "@/src/modules/registry/data/registry-access";
import { API_RATE_LIMIT } from "@/src/modules/registry/lib/integration-http";
import { API_SCOPES, API_SCOPE_LABELS, listApiKeys } from "@/src/modules/registry/services/registry-integration";

export const metadata: Metadata = { title: "Registry integrations" };
export const dynamic = "force-dynamic";

const CODE = "block overflow-x-auto whitespace-pre rounded-lg bg-muted px-3 py-2 font-mono text-xs";

export default async function RegistryIntegrationsPage() {
  const viewer = await requireRegistrySettingsViewer("manage");
  const [keys, origin] = await Promise.all([listApiKeys(viewer.organizationId), resolveRequestOrigin(await headers())]);
  const base = `${origin ?? ""}/api/integrations/v1/registry`;
  const when = (value: Date | null) => (value ? formatDisplayDateTime(value) : "Never");
  return (
    <PageShell size="md">
      <PageHeader
        title="Registry integrations"
        description="Keys that let other systems, such as EdgeProjects or a procurement system, look up and generate references over HTTPS."
      />
      <div className="space-y-6">
        <CalmCard title="Keys">
          {keys.length === 0 ? (
            <p className="text-sm text-muted-foreground">No keys yet.</p>
          ) : (
            <ul className="divide-y rounded-lg border text-sm" data-testid="api-key-list">
              {keys.map((key) => (
                <li key={key.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
                  <span className="font-medium">{key.name}</span>
                  <code className="font-mono text-xs text-muted-foreground">rgk_{key.prefix}_…</code>
                  <span className="text-muted-foreground">{key.scopes.map((scope) => (scope === "GENERATE" ? "Generate" : "Read")).join(" + ")}</span>
                  <span className="text-muted-foreground">
                    By {key.createdByName ?? "a former user"}, {formatDisplayDateTime(key.createdAt)} · last used {when(key.lastUsedAt)}
                  </span>
                  <span className="ml-auto">
                    {key.revokedAt ? <Badge variant="outline">Revoked {formatDisplayDateTime(key.revokedAt)}</Badge> : <RevokeApiKeyForm id={key.id} name={key.name} />}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CalmCard>

        <CalmCard title="Create a key">
          <ul className="mb-4 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            <li>A key acts as you, and never with more than you hold: reading needs the Registry &ldquo;view all&rdquo; permission, generating needs &ldquo;generate&rdquo;. If you lose them or your account is deactivated, the key stops working.</li>
            <li>Confidential references are never returned or generated through the API.</li>
            <li>Every reference generated is audited, with the key&rsquo;s name.</li>
          </ul>
          <CreateApiKeyForm scopes={API_SCOPES.map((scope) => ({ value: scope, label: API_SCOPE_LABELS[scope] }))} />
        </CalmCard>

        <CalmCard title="How to call it">
          <div className="space-y-4 text-sm" data-testid="api-docs">
            <p>
              Send the key in an <code>Authorization: Bearer</code> header. Responses are JSON. Up to {API_RATE_LIMIT} calls a minute per key; beyond that the answer is 429.
            </p>
            <div className="space-y-1.5">
              <p className="font-medium">Reference types</p>
              <code className={CODE}>{`curl -H "Authorization: Bearer rgk_…" ${base}/types`}</code>
            </div>
            <div className="space-y-1.5">
              <p className="font-medium">Find references</p>
              <p className="text-muted-foreground">
                Optional: <code>q</code> (part of a number or subject), <code>type</code> (type code), <code>since</code> (changed since an ISO date), <code>limit</code> (up to 100) and <code>cursor</code> (the <code>nextCursor</code> of the previous page).
              </p>
              <code className={CODE}>{`curl -H "Authorization: Bearer rgk_…" "${base}/references?type=BRD&q=consultancy"`}</code>
            </div>
            <div className="space-y-1.5">
              <p className="font-medium">One reference, by number or id</p>
              <p className="text-muted-foreground">Capitals and extra spaces in the number are ignored. 404 when it does not exist or is confidential.</p>
              <code className={CODE}>{`curl -H "Authorization: Bearer rgk_…" ${base}/references/BRD/2026/014`}</code>
            </div>
            <div className="space-y-1.5">
              <p className="font-medium">Generate a reference (needs the Generate permission on the key)</p>
              <p className="text-muted-foreground">
                <code>type</code> and <code>subject</code> are required; <code>description</code> too when the type asks for one. Optional: <code>department</code> (code or name), <code>recordDate</code> (YYYY-MM-DD), <code>projectCode</code> (for numbers that include the project). Every call needs an <code>idempotencyKey</code> (16 to 64 letters, digits, <code>-</code> or <code>_</code>) unique to the thing being numbered: repeating the call with it returns the same reference (200) instead of a new one (201).
              </p>
              <code className={CODE}>{`curl -X POST -H "Authorization: Bearer rgk_…" -H "Content-Type: application/json" \\
  -d '{"type":"BRD","subject":"Consultancy for the dock survey","description":"Raised from EdgeProjects","idempotencyKey":"edgeprojects-task-4182"}' \\
  ${base}/references`}</code>
            </div>
            <div className="space-y-1.5">
              <p className="font-medium">Errors</p>
              <p className="text-muted-foreground">
                401 <code>invalid_key</code> (missing, wrong or revoked) · 403 <code>scope_not_granted</code>, <code>key_owner_lacks_permission</code>, <code>key_owner_inactive</code>, <code>registry_off</code> · 404 <code>not_found</code> · 422 with a <code>message</code> when a reference cannot be generated · 429 <code>rate_limited</code>.
              </p>
            </div>
          </div>
        </CalmCard>
      </div>
    </PageShell>
  );
}
