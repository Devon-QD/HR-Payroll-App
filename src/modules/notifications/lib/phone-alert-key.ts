import { createPrivateKey, generateKeyPairSync, sign } from "node:crypto";

import { productBrand } from "@/src/config/brand";

/** The server's signing key (VAPID, RFC 8292). `publicKey` is what a phone subscribes with. */
export type AlertKey = { publicKey: string; privateKey: string };

export function makeAlertKey(): AlertKey {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = privateKey.export({ format: "jwk" });
  const point = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x!, "base64url"), Buffer.from(jwk.y!, "base64url")]);
  return { publicKey: point.toString("base64url"), privateKey: privateKey.export({ format: "pem", type: "pkcs8" }).toString() };
}

const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** Proves to the phone maker's service that this server sent the alert. The contact is the product's public site. */
export function signAlert(key: AlertKey, endpoint: string, now: Date): string {
  const unsigned = `${part({ typ: "JWT", alg: "ES256" })}.${part({
    aud: new URL(endpoint).origin,
    exp: Math.floor(now.getTime() / 1000) + 12 * 3600,
    sub: productBrand.companyUrl,
  })}`;
  const signature = sign("sha256", Buffer.from(unsigned), { key: createPrivateKey(key.privateKey), dsaEncoding: "ieee-p1363" });
  return `${unsigned}.${signature.toString("base64url")}`;
}
