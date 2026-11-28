import { brandAccentCssVars } from "@/src/lib/theme/brand-accent";

type Props = { accentHex: string };

function block(vars: Record<string, string>) {
  return Object.entries(vars)
    .map(([k, v]) => `${k}: ${v};`)
    .join("\n  ");
}

/** Injects per-org brand accent CSS variables (light + dark). */
export function OrgBranding({ accentHex }: Props) {
  const brand = brandAccentCssVars(accentHex);
  const css = `
html:not(.dark) {
  ${block(brand.light)}
}
html.dark {
  ${block(brand.dark)}
}`;
  return <style dangerouslySetInnerHTML={{ __html: css }} />;
}
