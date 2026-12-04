"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Save } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { LeaveCategoryPipelineEditor } from "@/src/modules/hr/components/leave-category-pipeline-editor";
import {
  createLeaveWorkflowProfile,
  updateLeaveWorkflowProfile,
  type LeaveWorkflowProfileFormState,
} from "@/src/modules/hr/actions/manage-leave-workflow-profile";
import type { LeaveWorkflowProfileFormPageData } from "@/src/modules/hr/data/get-leave-workflow-profiles";
import {
  cloneLeaveCategoryPipelines,
  type LeaveCategoryPipelineKey,
  type LeaveCategoryPipelines,
} from "@/src/modules/hr/lib/leave-category-pipeline-api";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const initialState: LeaveWorkflowProfileFormState = {
  status: "idle",
  message: "",
};

export function LeaveWorkflowProfileForm({
  data,
}: {
  data: LeaveWorkflowProfileFormPageData;
}) {
  const router = useRouter();
  const isEdit = Boolean(data.profile);
  const action = isEdit ? updateLeaveWorkflowProfile : createLeaveWorkflowProfile;
  const [state, formAction, pending] = useKeepValuesFormAction(action, initialState);

  const [activeCategory, setActiveCategory] =
    useState<LeaveCategoryPipelineKey>("SICK");
  const [pipelines, setPipelines] = useState<LeaveCategoryPipelines>(() =>
    cloneLeaveCategoryPipelines(
      data.profile?.categoryPipelines ?? data.orgPipelines,
    ),
  );
  const [isActive, setIsActive] = useState(data.profile?.isActive ?? true);

  useEffect(() => {
    if (data.profile) {
      setPipelines(cloneLeaveCategoryPipelines(data.profile.categoryPipelines));
      setIsActive(data.profile.isActive);
    }
  }, [data.profile]);

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    }
  }, [state, router]);

  return (
    <form onSubmit={formAction}>
      <SettingsSectionChrome
        title={isEdit ? data.profile!.name : "New workflow profile"}
        description={
          isEdit
            ? "Edit who must act for Sick, Vacation, Personal, and Other. Prefer one decision officer then HR unless policy requires an extra step."
            : "Starts from organization category pipelines (supervisor/manager then HR). Adjust only where a group needs a different path."
        }
        actions={
          <Button type="submit" disabled={pending}>
            <Save />
            {pending ? "Saving…" : isEdit ? "Save profile" : "Create profile"}
          </Button>
        }
      >
        {isEdit ? <input type="hidden" name="id" value={data.profile!.id} /> : null}
        {!isEdit ? <input type="hidden" name="cloneFromOrg" value="1" /> : null}

        <input
          type="hidden"
          name="categoryPipelinesJson"
          value={JSON.stringify(pipelines)}
        />
        <input type="hidden" name="isActive" value={isActive ? "1" : "0"} />

        {state.status === "error" ? (
          <p className="text-sm text-destructive">{state.message}</p>
        ) : null}

        <section className="grid gap-5 md:grid-cols-2">
          <div>
            <label htmlFor="name" className="text-sm font-medium">
              Name
            </label>
            <Input
              id="name"
              name="name"
              className="mt-2"
              defaultValue={data.profile?.name ?? ""}
              required
              minLength={2}
            />
            {state.fieldErrors?.name ? (
              <p className="mt-1 text-xs text-destructive">
                {state.fieldErrors.name}
              </p>
            ) : null}
          </div>

          {isEdit ? (
            <div>
              <label htmlFor="isActiveToggle" className="text-sm font-medium">
                Status
              </label>
              <label
                htmlFor="isActiveToggle"
                className="mt-2 flex h-9 items-center gap-2 text-sm"
              >
                <input
                  id="isActiveToggle"
                  type="checkbox"
                  checked={isActive}
                  onChange={(event) => setIsActive(event.target.checked)}
                />
                Active (inactive profiles are ignored at submit)
              </label>
            </div>
          ) : null}

          <div className="md:col-span-2">
            <label htmlFor="description" className="text-sm font-medium">
              Description
            </label>
            <Textarea
              id="description"
              name="description"
              className="mt-2"
              rows={2}
              defaultValue={data.profile?.description ?? ""}
              placeholder="e.g. Executives — skip reporting-line step"
            />
          </div>
        </section>

        <LeaveCategoryPipelineEditor
          pipelines={pipelines}
          onChange={setPipelines}
          activeCategory={activeCategory}
          onActiveCategoryChange={setActiveCategory}
          positions={data.positions}
          capabilities={data.capabilities}
        />
      </SettingsSectionChrome>
    </form>
  );
}
