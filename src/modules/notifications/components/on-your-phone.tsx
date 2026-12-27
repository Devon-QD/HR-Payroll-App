"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BellOff, BellRing, Download, Send } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { type PhoneAlertState, testPhoneAlert, turnOffPhoneAlerts, turnOnPhoneAlerts } from "@/src/modules/notifications/actions/phone-alerts";

type InstallEvent = Event & { prompt: () => Promise<void> };

const CARD = "space-y-3 rounded-xl border border-border bg-card p-5 shadow-card text-sm";

/** How to put the app on a phone's home screen, with a button where the phone offers one. */
export function InstallOnPhone() {
  const [offer, setOffer] = useState<InstallEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    const keep = (event: Event) => {
      event.preventDefault();
      setOffer(event as InstallEvent);
    };
    const done = () => {
      setOffer(null);
      setInstalled(true);
    };
    const check = window.setTimeout(() => setInstalled(window.matchMedia("(display-mode: standalone)").matches), 0);
    window.addEventListener("beforeinstallprompt", keep);
    window.addEventListener("appinstalled", done);
    return () => {
      window.clearTimeout(check);
      window.removeEventListener("beforeinstallprompt", keep);
      window.removeEventListener("appinstalled", done);
    };
  }, []);
  return (
    <section aria-labelledby="install-heading" className={CARD} data-testid="install-on-phone">
      <h2 id="install-heading" className="text-base font-semibold text-heading">Put EdgeConnect on your home screen</h2>
      {installed ? (
        <p>You are using it from the home screen now.</p>
      ) : (
        <>
          <p className="text-muted-foreground">It then opens like any other app, without the browser&apos;s bars. Nothing is kept on the phone, so it still needs the same network as the website.</p>
          {offer ? (
            <Button type="button" onClick={() => void offer.prompt().then(() => setOffer(null), () => setOffer(null))}>
              <Download />
              Add to this device
            </Button>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <h3 className="font-medium text-heading">iPhone or iPad</h3>
              <ol className="mt-1 list-decimal space-y-1 pl-5">
                <li>Open this page in Safari.</li>
                <li>Tap the Share button.</li>
                <li>Choose Add to Home Screen, then Add.</li>
              </ol>
            </div>
            <div>
              <h3 className="font-medium text-heading">Android</h3>
              <ol className="mt-1 list-decimal space-y-1 pl-5">
                <li>Open this page in Chrome.</li>
                <li>Tap the three dots at the top.</li>
                <li>Choose Add to Home screen, or Install app.</li>
              </ol>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

const keyBytes = (key: string) => {
  const text = atob(key.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(key.length / 4) * 4, "="));
  return Uint8Array.from(text, (letter) => letter.charCodeAt(0));
};
const worker = () => navigator.serviceWorker.register("/phone-alerts-sw.js", { scope: "/", updateViaCache: "none" });
const sameKey = (subscription: PushSubscription, key: string) => {
  const used = subscription.options.applicationServerKey;
  return !used || btoa(String.fromCharCode(...new Uint8Array(used))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") === key;
};

type Here = "checking" | "cannot" | "home-screen-first" | "blocked" | "off" | { endpoint: string };

/** Alerts for this one device. The browser asks the person; nothing is on until they agree. */
export function PhoneAlertsHere({ publicKey, endpoints }: { publicKey: string; endpoints: string[] }) {
  const router = useRouter();
  const [here, setHere] = useState<Here>("checking");
  const [pending, start] = useTransition();
  const known = endpoints.join("\n");
  useEffect(() => {
    let on = true;
    const look = async (): Promise<Here> => {
      const apple = /iPad|iPhone|iPod/.test(navigator.userAgent);
      if (!window.isSecureContext || !("serviceWorker" in navigator)) return "cannot";
      if (!("PushManager" in window) || !("Notification" in window)) return apple ? "home-screen-first" : "cannot";
      if (Notification.permission === "denied") return "blocked";
      const registration = await navigator.serviceWorker.getRegistration("/");
      const subscription = await registration?.pushManager.getSubscription();
      // Signed up here before, and still this person's: on.
      return subscription && known.split("\n").includes(subscription.endpoint) && sameKey(subscription, publicKey) ? { endpoint: subscription.endpoint } : "off";
    };
    look().then((found) => { if (on) setHere(found); }, () => { if (on) setHere("cannot"); });
    return () => { on = false; };
  }, [known, publicKey]);

  const tell = (result: PhoneAlertState) => (result.status === "success" ? toast.success(result.message) : toast.error(result.message));
  const turnOn = () => start(async () => {
    try {
      if ((await Notification.requestPermission()) !== "granted") {
        setHere(Notification.permission === "denied" ? "blocked" : "off");
        return;
      }
      await worker();
      const registration = await navigator.serviceWorker.ready;
      const before = await registration.pushManager.getSubscription();
      if (before && !sameKey(before, publicKey)) await before.unsubscribe();
      const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
      const result = await turnOnPhoneAlerts(subscription.endpoint);
      if (result.status === "success") setHere({ endpoint: subscription.endpoint });
      else await subscription.unsubscribe();
      tell(result);
      router.refresh();
    } catch {
      toast.error("This device would not turn alerts on. The phone may not trust the app's address; ask your administrator.");
    }
  });
  const turnOff = (endpoint: string | null) => start(async () => {
    try {
      const result = await turnOffPhoneAlerts(endpoint);
      const subscription = await (await navigator.serviceWorker?.getRegistration("/"))?.pushManager?.getSubscription();
      await subscription?.unsubscribe();
      setHere((was) => (typeof was === "object" ? "off" : was));
      tell(result);
      router.refresh();
    } catch {
      toast.error("That did not go through. Try again.");
    }
  });
  const test = (endpoint: string) => start(async () => {
    try {
      tell(await testPhoneAlert(endpoint));
    } catch {
      toast.error("That did not go through. Try again.");
    }
  });
  const others = endpoints.length - (typeof here === "object" ? 1 : 0);

  return (
    <div className="space-y-3">
      <p role="status" className="font-medium text-heading">
        {here === "checking" ? "Checking this device…"
          : here === "cannot" ? "This browser can't get alerts from the app here."
          : here === "home-screen-first" ? "On an iPhone or iPad, add the app to your home screen first, then open this page from there."
          : here === "blocked" ? "Alerts from this site are blocked on this device. Allow notifications for it in the browser's settings, then come back."
          : here === "off" ? "Alerts are off on this device."
          : "Alerts are on for this device."}
      </p>
      {here === "cannot" ? <p className="text-muted-foreground">It needs a recent browser and an https address the phone trusts. Your administrator can check the address.</p> : null}
      <div className="flex flex-wrap gap-2">
        {here === "off" ? <Button type="button" disabled={pending} onClick={turnOn}><BellRing />Turn on alerts here</Button> : null}
        {typeof here === "object" ? (
          <>
            <Button type="button" variant="outline" disabled={pending} onClick={() => test(here.endpoint)}><Send />Send a test</Button>
            <Button type="button" variant="outline" disabled={pending} onClick={() => turnOff(here.endpoint)}><BellOff />Turn off here</Button>
          </>
        ) : null}
        {others > 0 ? <Button type="button" variant="ghost" disabled={pending} onClick={() => turnOff(null)}>Turn off on all my devices ({endpoints.length})</Button> : null}
      </div>
    </div>
  );
}
