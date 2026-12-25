import { describe, expect, it } from "vitest";

import { groupTodo, todoDecisionId, type InboxItem } from "@/src/modules/communication/inbox/lib/inbox-types";
import { nextTodo, todoOrder } from "@/src/modules/communication/inbox/lib/todo-run";

const order = ["a", "b", "c", "d"];

describe("going through To do", () => {
  it("keeps the order it opened in and adds arrivals at the end", () => {
    expect(todoOrder(order, ["x", "b", "d"])).toEqual(["a", "b", "c", "d", "x"]);
  });

  it("opens the next one down", () => {
    expect(nextTodo(order, "a", order, ["a"])).toBe("b");
  });

  it("passes over one that someone else dealt with, or that was left for now", () => {
    expect(nextTodo(order, "a", ["a", "c", "d"], ["a", "c"])).toBe("d");
  });

  it("comes back to the ones above when it started in the middle", () => {
    expect(nextTodo(order, "d", order, ["c", "d"])).toBe("a");
  });

  it("ends when each has been dealt with", () => {
    expect(nextTodo(order, "d", order, order)).toBeNull();
    expect(nextTodo(["a"], "a", ["a"], ["a"])).toBeNull();
  });
});

const item = (over: Partial<InboxItem>): InboxItem => ({
  key: "leave-task:t1", type: "leave", tab: "todo", title: "", subtitle: "", at: "2027-01-01T00:00:00.000Z", href: "/people/leave/r1",
  urgency: "medium", badge: null, unread: true, canMarkDone: false, ref: { leaveRequestId: "r1" }, ...over,
});

describe("todoDecisionId", () => {
  it("names the decisions the shared panel takes", () => {
    expect(todoDecisionId(item({}))).toBe("leave-r1");
    expect(todoDecisionId(item({ type: "change", key: "change:c1", ref: { changeRequestId: "c1" } }))).toBe("change-c1");
    expect(todoDecisionId(item({ type: "stock", key: "stock:s1", ref: { stockRequestId: "s1" } }))).toBe("stockreq-s1");
  });

  it("leaves absences, reviews and anything already done to their own details", () => {
    expect(todoDecisionId(item({ ref: { noticeId: "n1" } }))).toBeNull();
    expect(todoDecisionId(item({ tab: "done" }))).toBeNull();
    expect(todoDecisionId(item({ type: "probation", key: "probation-review:1", href: "/me/probation-reviews/1", ref: { reviewId: "1" } }))).toBeNull();
  });

  it("offers a probation only to someone who may decide it", () => {
    const probation = { type: "probation" as const, key: "probation:k1:2027-01-01", ref: { contractId: "k1", employeeId: "e1" } };
    expect(todoDecisionId(item({ ...probation, href: "/people/employees/e1/contracts/k1/probation" }))).toBe("probation-k1");
    expect(todoDecisionId(item({ ...probation, href: "/people/employees/e1/contracts/k1" }))).toBeNull();
  });
});

describe("groupTodo", () => {
  it("puts what is late first and leaves out an empty group", () => {
    const late = item({ key: "1", urgency: "high" });
    const rest = item({ key: "2" });
    expect(groupTodo([rest, late]).map((group) => group.items.map((i) => i.key))).toEqual([["1"], ["2"]]);
    expect(groupTodo([rest])).toHaveLength(1);
  });
});
