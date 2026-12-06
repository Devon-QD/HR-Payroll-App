import { prisma } from "@/lib/prisma";
import {
  LOCKED_TD4_ITEMS,
  TD4_MAPPING_SETTING_CODE,
  parseTd4Mapping,
  td4FieldResolver,
  td4ItemName,
  type Td4EarningField,
} from "@/src/modules/payroll/lib/td4-mapping";

export type Td4PayItem = { name: string; field: Td4EarningField; confirmed: boolean; locked: boolean };

/**
 * Every pay item that can appear on a payslip (earning lines on posted
 * payslips, contract allowance categories, earning components) with its TD4
 * field and whether someone has confirmed it.
 */
export async function getTd4PayItems(organizationId: string): Promise<Td4PayItem[]> {
  const [row, categories, components, lines] = await Promise.all([
    prisma.domainSetting.findUnique({
      where: { organizationId_settingCode: { organizationId, settingCode: TD4_MAPPING_SETTING_CODE } },
      select: { value: true, status: true },
    }),
    prisma.allowanceCategory.findMany({ where: { organizationId }, select: { name: true } }),
    prisma.payrollComponentDefinition.findMany({ where: { organizationId, kind: "EARNING" }, select: { name: true } }),
    prisma.$queryRaw<Array<{ label: string }>>`
      SELECT DISTINCT line->>'label' AS label
      FROM "payroll"."payslips" p, jsonb_array_elements(p.snapshot->'payslip'->'earnings') line
      WHERE p."organizationId" = ${organizationId} AND p.status = 'POSTED' AND jsonb_typeof(p.snapshot->'payslip'->'earnings') = 'array'`,
  ]);
  const mapping = parseTd4Mapping(row && row.status === "ACTIVE" ? row.value : null);
  const fieldFor = td4FieldResolver(mapping, categories.map((category) => category.name));
  const names = new Set<string>(["Base salary"]);
  for (const name of [...lines.map((line) => line.label), ...categories.map((c) => c.name), ...components.map((c) => c.name)]) {
    if (name) names.add(td4ItemName(name));
  }
  for (const name of Object.keys(mapping.items)) names.add(name);
  return [...names]
    .map((name) => ({ name, field: fieldFor(name), confirmed: Boolean(LOCKED_TD4_ITEMS[name] || mapping.items[name]), locked: Boolean(LOCKED_TD4_ITEMS[name]) }))
    .sort((a, b) => Number(b.locked) - Number(a.locked) || a.name.localeCompare(b.name));
}
