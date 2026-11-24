import { describe, expect, it } from "vitest";

import {
  getSmtpProviderPreset,
  inferSmtpProviderId,
  SMTP_PROVIDER_PRESETS,
} from "./smtp-provider-presets";

describe("smtp-provider-presets", () => {
  it("includes major providers with host presets", () => {
    const ids = SMTP_PROVIDER_PRESETS.map((preset) => preset.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "microsoft365",
        "google",
        "sendgrid",
        "amazon_ses",
        "mailgun",
        "postmark",
        "brevo",
        "custom",
      ]),
    );

    for (const preset of SMTP_PROVIDER_PRESETS) {
      if (preset.id === "custom") {
        expect(preset.host).toBe("");
      } else {
        expect(preset.host.length).toBeGreaterThan(0);
        expect(preset.port).toBeGreaterThan(0);
      }
    }
  });

  it("infers provider from host", () => {
    expect(inferSmtpProviderId("smtp.office365.com")).toBe("microsoft365");
    expect(inferSmtpProviderId("smtp.gmail.com")).toBe("google");
    expect(inferSmtpProviderId("smtp.sendgrid.net")).toBe("sendgrid");
    expect(inferSmtpProviderId("email-smtp.us-west-2.amazonaws.com")).toBe(
      "amazon_ses",
    );
    expect(inferSmtpProviderId("smtp.example.com")).toBe("custom");
  });

  it("falls back to custom for unknown ids", () => {
    expect(getSmtpProviderPreset("not-real").id).toBe("custom");
  });
});
