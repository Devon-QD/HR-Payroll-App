import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { WhoDidWhat } from "@/src/components/app/who-did-what";

const text = (props: Parameters<typeof WhoDidWhat>[0]) =>
  renderToStaticMarkup(createElement(WhoDidWhat, props)).replace(/<\/li>/g, "|").replace(/<[^>]+>/g, "");

describe("WhoDidWhat", () => {
  it("names each person with the time, then what is still to come", () => {
    expect(
      text({
        steps: [
          { action: "Created", name: "Ann Lee", at: "2026-12-01T14:00:00.000Z" },
          { action: "Approved", name: "Bo Khan", at: "2026-12-02T14:30:00.000Z" },
        ],
        waiting: ["Not posted yet"],
      }),
    ).toBe("Created by Ann Lee · 1 Dec 2026, 10:00|Approved by Bo Khan · 2 Dec 2026, 10:30|Not posted yet|");
  });

  it("says so when the person was not recorded", () => {
    expect(text({ steps: [{ action: "Approved", name: null, at: null }] })).toBe("Approved (name not recorded)|");
  });

  it("shows nothing when there is nothing to show", () => {
    expect(text({ steps: [] })).toBe("");
  });
});
