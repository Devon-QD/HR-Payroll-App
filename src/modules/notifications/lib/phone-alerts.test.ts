import { createPublicKey, verify } from "node:crypto";
import { describe, expect, it } from "vitest";

import { mayAlert, parsePhoneAlertsSetting, phoneAlertEndpoint } from "@/src/modules/notifications/lib/phone-alerts";
import { makeAlertKey, signAlert } from "@/src/modules/notifications/lib/phone-alert-key";

describe("phone alerts", () => {
  it("are off until the organisation turns them on", () => {
    expect(parsePhoneAlertsSetting(null)).toBe(false);
    expect(parsePhoneAlertsSetting({ enabled: "yes" })).toBe(false);
    expect(parsePhoneAlertsSetting({ enabled: true })).toBe(true);
  });

  it("only ever call the phone makers' own services", () => {
    expect(phoneAlertEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe("https://fcm.googleapis.com/fcm/send/abc");
    expect(phoneAlertEndpoint("https://web.push.apple.com/abc")).not.toBeNull();
    for (const bad of ["http://fcm.googleapis.com/x", "https://10.1.1.5/x", "https://fcm.googleapis.com.evil.test/x", "https://fcm.googleapis.com:8443/x", "https://a:b@fcm.googleapis.com/x", "nonsense", null]) {
      expect(phoneAlertEndpoint(bad)).toBeNull();
    }
  });

  it("wait ten minutes before another", () => {
    const now = new Date("2026-12-27T12:00:00Z");
    expect(mayAlert(null, now)).toBe(true);
    expect(mayAlert(new Date("2026-12-27T11:55:00Z"), now)).toBe(false);
    expect(mayAlert(new Date("2026-12-27T11:50:00Z"), now)).toBe(true);
  });

  it("are signed so the service knows this server sent them", () => {
    const key = makeAlertKey();
    const raw = Buffer.from(key.publicKey, "base64url");
    expect(raw).toHaveLength(65);
    const token = signAlert(key, "https://fcm.googleapis.com/fcm/send/abc", new Date("2026-12-27T12:00:00Z"));
    const [head, body, signature] = token.split(".") as [string, string, string];
    expect(JSON.parse(Buffer.from(body, "base64url").toString())).toMatchObject({ aud: "https://fcm.googleapis.com", exp: 1798416000 });
    const publicKey = createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: raw.subarray(1, 33).toString("base64url"), y: raw.subarray(33).toString("base64url") } });
    expect(verify("sha256", Buffer.from(`${head}.${body}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"))).toBe(true);
  });
});
