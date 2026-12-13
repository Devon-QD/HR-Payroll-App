import { describe, expect, it } from "vitest";

import { taskLink } from "./lifecycle-task-links";

const viewer = (permissions: string[] = [], over = {}) => ({ employeeId: "me", can: (p: string) => permissions.includes(p), assetsView: false, ...over });
const task = (requirementKeys: string[], employeeId = "e1", code: string | null = null) => ({ code, requirementKeys, employeeId });

describe("where a task is done", () => {
  it("sends the employee to their own pages, even when they are in HR", () => {
    expect(taskLink(task(["documents:required"], "me"), viewer(["people.manage"]))?.href).toBe("/me/documents");
    expect(taskLink(task(["payroll:salary"], "me"), viewer(["people.manage"]))).toBeNull();
  });
  it("links only to pages the viewer may already open", () => {
    expect(taskLink(task(["payroll:setup"]), viewer())).toBeNull();
    expect(taskLink(task(["payroll:setup"]), viewer(["payroll.manage"]))?.href).toBe("/payroll/employees/e1");
    expect(taskLink(task(["assets:return"]), viewer())).toBeNull();
    expect(taskLink(task([], "e1", "RETURN_ASSETS"), viewer([], { assetsView: true }))?.href).toBe("/people/employees/e1/assets");
    expect(taskLink(task(["access:closed"]), viewer(["administration.view"]))?.href).toBe("/administration/access");
    expect(taskLink(task(["employment:contract"]), viewer())).toBeNull();
    expect(taskLink(task([]), viewer(["people.manage"]))?.href).toBe("/people/employees/e1/lifecycle");
  });
});
