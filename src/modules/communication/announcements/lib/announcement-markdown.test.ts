import { describe, expect, it } from "vitest";

import {
  announcementPlainText,
  renderAnnouncementMarkdown,
  safeLinkHref,
} from "./announcement-markdown";

describe("announcement rich text", () => {
  it("renders the supported formatting", () => {
    const html = renderAnnouncementMarkdown(
      "## What’s changing\nFrom **1 February** carry-over is *capped*.\n\n- one\n- two\n\n1. first\n2. second",
    );
    expect(html).toBe(
      "<h2>What’s changing</h2><p>From <strong>1 February</strong> carry-over is <em>capped</em>.</p><ul><li>one</li><li>two</li></ul><ol><li>first</li><li>second</li></ol>",
    );
  });

  it("escapes every HTML the author types (no script, no attributes)", () => {
    const html = renderAnnouncementMarkdown(
      `<script>alert(1)</script> <img src=x onerror=alert(1)> "quoted" & 'single'`,
    );
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("&quot;quoted&quot; &amp; &#39;single&#39;");
  });

  it("keeps only http(s) and mailto links, with safe rel", () => {
    expect(renderAnnouncementMarkdown("[Policy](https://example.org/p.pdf)")).toBe(
      '<p><a href="https://example.org/p.pdf" target="_blank" rel="noopener noreferrer nofollow">Policy</a></p>',
    );
    expect(renderAnnouncementMarkdown("[x](javascript:alert(1))")).not.toContain("<a");
    expect(renderAnnouncementMarkdown("[x](data:text/html,hi)")).not.toContain("<a");
    expect(safeLinkHref('https://a.b/"onmouseover=1')).toBeNull();
    expect(safeLinkHref("mailto:hr@example.org")).toBe("mailto:hr@example.org");
  });

  it("escapes link labels and breaks lines inside a paragraph", () => {
    expect(renderAnnouncementMarkdown("[<b>x</b>](https://a.test)\nnext")).toBe(
      '<p><a href="https://a.test/" target="_blank" rel="noopener noreferrer nofollow">&lt;b&gt;x&lt;/b&gt;</a><br>next</p>',
    );
  });

  it("makes a plain-text excerpt", () => {
    expect(announcementPlainText("## Title\n**Bold** and [link](https://a.test)", 100)).toBe(
      "Title Bold and link",
    );
    expect(announcementPlainText("a".repeat(50), 10)).toBe(`${"a".repeat(9)}…`);
  });
});
