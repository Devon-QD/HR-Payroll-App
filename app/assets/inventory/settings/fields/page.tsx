import type { Metadata } from "next";

import { CalmCard } from "@/src/components/record/detail";
import { DeleteFieldButton, FieldDefinitionForm } from "@/src/modules/inventory/components/settings-forms";
import { requireSettingsPage, SettingsFrame } from "@/src/modules/inventory/components/settings-frame";
import { listCategories, listFieldDefinitions } from "@/src/modules/inventory/data/get-inventory";

export const metadata: Metadata = { title: "Inventory custom fields" };
export const dynamic = "force-dynamic";

export default async function InventoryFieldsPage() {
  const access = await requireSettingsPage("fields");
  const [fields, categories] = await Promise.all([listFieldDefinitions(access.organizationId), listCategories(access.organizationId)]);
  const options = categories.map((c) => ({ id: c.id, path: c.path, depth: c.depth }));
  return (
    <SettingsFrame access={access} current="fields" description="Extra details to record on items: for every item, or only for one category (page yield for toner, size for gloves).">
      <CalmCard title="Custom fields">
        {fields.length === 0 ? <p className="mb-4 text-sm text-muted-foreground">None yet.</p> : null}
        <div className="space-y-4">
          {fields.map((f) => (
            <div key={f.id} className="flex items-start gap-2 border-b border-border pb-4 last:border-0">
              <div className="min-w-0 flex-1">
                <FieldDefinitionForm field={f} categories={options} />
              </div>
              <DeleteFieldButton id={f.id} label={f.label} />
            </div>
          ))}
          <FieldDefinitionForm categories={options} />
        </div>
      </CalmCard>
    </SettingsFrame>
  );
}
