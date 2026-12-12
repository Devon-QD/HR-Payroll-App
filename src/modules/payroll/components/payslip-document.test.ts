import { readFileSync } from "node:fs";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { formatMoneyParts } from "@/src/lib/format";
import type { PayslipDocumentMeta } from "@/src/modules/payroll/data/get-employee-payslip-preview";
import { TT_HEALTH_SURCHARGE_2026 } from "@/src/modules/payroll/lib/health-surcharge";
import { TT_NIS_2026_CLASSES } from "@/src/modules/payroll/lib/nis-seed-data";
import {
  assemblePayslipPreview,
  payslipDisplayedDeductionTotal,
  payslipDisplayedNetPay,
  payslipEarningLabelForDisplay,
  type PayslipPreview,
} from "@/src/modules/payroll/lib/payslip-preview";
import { TT_PAYE_2026_CONFIG } from "@/src/modules/payroll/lib/statutory-test-values.fixture";
import type { PayslipYtdTotals } from "@/src/modules/payroll/lib/payslip-ytd";

import {
  DEFAULT_PAYSLIP_LINE_DETAILS,
  PAYSLIP_LINE_DETAIL_KEYS,
} from "@/src/modules/payroll/lib/payslip-appearance";

import { PayslipDocument } from "./payslip-document";

function render(node: ReactElement): string {
  return renderToStaticMarkup(node);
}

function attr(html: string, name: string): string | null {
  const match = new RegExp(`data-${name}="([^"]*)"`).exec(html);
  return match?.[1] ?? null;
}

function official(html: string): string {
  const start = html.indexOf("<article");
  const end = html.indexOf("</article>");
  if (start < 0 || end < 0) {
    return html;
  }
  return html.slice(start, end + "</article>".length);
}

const meta: PayslipDocumentMeta = {
  organizationName:
    "Northwind Housing and Community Development Corporation Limited",
  jobTitle: "Senior Community Housing Officer, Northern District",
  departmentName: "Housing",
  watermarkSrc: null,
  payPeriodStart: "2026-07-01",
  payPeriodEnd: "2026-07-31",
  paymentDate: "2026-07-31",
  payslipReference: "PS-1044",
};

function slip(node: ReactElement): string {
  return render(node);
}

function assertDisplayedTotals(preview: PayslipPreview, html: string) {
  const paye = preview.deductions.find((line) =>
    line.label.toLowerCase().startsWith("paye"),
  );
  const nis = preview.deductions.find((line) =>
    line.label.toLowerCase().startsWith("nis"),
  );
  expect(attr(html, "payslip-gross")).toBe(String(preview.grossPay));
  expect(attr(html, "payslip-paye")).toBe(paye ? String(paye.amount) : "");
  expect(attr(html, "payslip-nis")).toBe(nis ? String(nis.amount) : "");
  expect(attr(html, "payslip-deductions")).toBe(
    String(payslipDisplayedDeductionTotal(preview.deductions)),
  );
  expect(attr(html, "payslip-net")).toBe(
    String(
      payslipDisplayedNetPay({
        grossPay: preview.grossPay,
        deductions: preview.deductions,
      }),
    ),
  );
  expect(attr(html, "payslip-net")).toBe(String(preview.netPay));
}

function assembled(earnings: PayslipPreview["earnings"] extends never ? never : Parameters<typeof assemblePayslipPreview>[0]["earnings"]): PayslipPreview {
  return assemblePayslipPreview({
    employee: {
      id: "emp-layout",
      employeeNumber: "E-1044",
      displayName: "Jordan Blake-Alexander of the Northern District",
      dateOfBirth: "1990-01-15",
      nisNumber: "NI-1044551",
      birNumber: "0001044551",
    },
    currency: "TTD",
    payFrequency: "MONTHLY",
    paymentMethod: "BANK_TRANSFER",
    asOf: new Date("2026-07-16T12:00:00.000Z"),
    periodStart: new Date("2026-07-01T00:00:00.000Z"),
    periodEnd: new Date("2026-07-31T00:00:00.000Z"),
    earnings,
    bankAccounts: [
      {
        bankName: "Coastal Bank Limited",
        accountNumber: "1000000331",
        amount: null,
        isPrimary: true,
      },
    ],
    readiness: { isReady: true, blockingIssues: [] },
    nisClasses: TT_NIS_2026_CLASSES,
    payeConfig: TT_PAYE_2026_CONFIG,
    healthConfig: TT_HEALTH_SURCHARGE_2026,
  });
}

describe("payslip document layout", () => {
  it("shows the same money the payroll preview already calculated", () => {
    const salary = assembled([
      {
        label: "Salary",
        amount: 30_000,
        frequency: "Monthly",
        isTaxable: true,
        source: "CONTRACT_SALARY",
      },
    ]);
    const withAllowances = assembled([
      {
        label: "Salary",
        amount: 22_000,
        frequency: "Monthly",
        isTaxable: true,
        source: "CONTRACT_SALARY",
      },
      {
        label: "Travelling",
        amount: 2_500,
        frequency: "Monthly",
        isTaxable: true,
        source: "CONTRACT_ALLOWANCE",
      },
      {
        label: "Telephone",
        amount: 400,
        frequency: "Monthly",
        isTaxable: true,
        source: "CONTRACT_ALLOWANCE",
      },
      {
        label: "Housing",
        amount: 800,
        frequency: "Monthly",
        isTaxable: true,
        source: "CONTRACT_ALLOWANCE",
      },
    ]);
    const nonTaxable = assembled([
      {
        label: "Salary",
        amount: 20_000,
        frequency: "Monthly",
        isTaxable: true,
        source: "CONTRACT_SALARY",
      },
      {
        label: "Non-taxable allowance",
        amount: 750,
        frequency: "Monthly",
        isTaxable: false,
        source: "CONTRACT_ALLOWANCE",
      },
    ]);
    const noAllowances = salary;

    for (const preview of [salary, withAllowances, nonTaxable, noAllowances]) {
      const html = slip(
        createElement(PayslipDocument, { payslip: preview, meta, isOfficial: true }),
      );
      assertDisplayedTotals(preview, html);
      if (preview.monthlyTaxableEarnings === preview.grossPay) {
        expect(attr(html, "payslip-taxable")).toBeNull();
      } else {
        expect(attr(html, "payslip-taxable")).toBe(
          String(preview.monthlyTaxableEarnings),
        );
      }
    }

    expect(nonTaxable.grossPay).toBeGreaterThan(nonTaxable.monthlyTaxableEarnings);
  });

  it("keeps a non-primary bank in deductions and the stored net on the right", () => {
    const deductions = [
      { label: "NIS (employee)", amount: 400, detail: "Class XVI" },
      { label: "PAYE (income tax)", amount: 900 },
      { label: "Health Surcharge", amount: 64.71, detail: "8.25 × 4 weeks" },
      {
        label: "Manual payment — Harbour Credit Union",
        amount: 200,
        detail: "Paid outside ACH",
      },
      {
        label: "Bank transfer — Harbour Bank Limited",
        amount: 3200,
        detail: "••••8552",
      },
    ];
    const grossPay = 14000;
    const preview = assembled([
      {
        label: "Salary",
        amount: 30_000,
        frequency: "Monthly",
        isTaxable: true,
        source: "CONTRACT_SALARY",
      },
    ]);
    preview.earnings = [{ label: "Salary", amount: grossPay }];
    preview.grossPay = grossPay;
    preview.monthlyTaxableEarnings = 13200;
    preview.deductions = deductions;
    preview.totalDeductions = payslipDisplayedDeductionTotal(deductions);
    preview.netPay = payslipDisplayedNetPay({ grossPay, deductions });
    preview.bankDistribution = [
      {
        bankName: "Harbour Bank Limited",
        accountNumberMasked: "••••8552",
        amount: 3200,
        kind: "FIXED",
      },
      {
        bankName: "Coastal Bank Limited",
        accountNumberMasked: "••••0331",
        amount: preview.netPay,
        kind: "REMAINDER",
      },
    ];

    const html = slip(
      createElement(PayslipDocument, {
        payslip: preview,
        meta,
        isOfficial: true,
      }),
    );
    const deductionsHtml = html.slice(
      html.indexOf('data-payslip-deductions="'),
      html.indexOf("payslip-net-block"),
    );
    expect(deductionsHtml).toContain("Harbour Bank Limited");
    expect(deductionsHtml).toContain("Harbour Credit Union");
    expect(deductionsHtml).not.toContain("Bank transfer —");
    expect(deductionsHtml).not.toContain("Manual payment —");
    const netBlock = html.slice(
      html.indexOf("payslip-net-block"),
      html.indexOf("Reference"),
    );
    expect(netBlock).toContain("Coastal Bank Limited");
    expect(netBlock).toContain("....0331");
    expect(netBlock).not.toContain("Account ending");
    expect(netBlock).not.toContain("Harbour Bank");
    expect(netBlock).not.toContain("8552");
    expect(netBlock).not.toContain("••••");
    expect(Number(attr(html, "payslip-net"))).toBeCloseTo(9235.29, 2);
    expect(attr(html, "payslip-deductions")).toBe(
      String(payslipDisplayedDeductionTotal(deductions)),
    );
    expect(attr(html, "payslip-taxable")).toBe("13200");
    expect(html).toContain("Taxable earnings:");
  });

  it("prints a TD1 line only from stored disclosure, and hiding it leaves PAYE", () => {
    const base = assembled([
      {
        label: "Salary",
        amount: 30_000,
        frequency: "Monthly",
        isTaxable: true,
        source: "CONTRACT_SALARY",
      },
    ]);
    const without = slip(
      createElement(PayslipDocument, { payslip: base, meta, isOfficial: true }),
    );
    expect(official(without)).not.toContain("Annual TD1");
    expect(official(without)).not.toContain("TD1 not submitted");
    expect(official(without)).not.toContain("Tax exempt");

    const withTd1: PayslipPreview = {
      ...base,
      deductions: base.deductions.map((line) =>
        line.label.toLowerCase().startsWith("paye")
          ? { ...line, disclosure: "Annual TD1 deductions: TTD 90,000.00" }
          : line,
      ),
    };
    const shown = slip(
      createElement(PayslipDocument, { payslip: withTd1, meta, isOfficial: true }),
    );
    expect(shown).toContain("Annual TD1 deductions: TTD 90,000.00");
    expect(attr(shown, "payslip-paye")).toBe(attr(without, "payslip-paye"));
    expect(attr(shown, "payslip-net")).toBe(attr(without, "payslip-net"));

    const custom = slip(
      createElement(PayslipDocument, {
        payslip: {
          ...withTd1,
          deductions: withTd1.deductions.map((line) =>
            line.disclosure
              ? { ...line, disclosure: "Tax exempt — approved pension income" }
              : line,
          ),
        },
        meta,
        isOfficial: true,
      }),
    );
    expect(custom).toContain("Tax exempt — approved pension income");
    expect(custom).not.toContain("Annual TD1 deductions: TTD 90,000.00");

    const statutoryWithholding = slip(
      createElement(PayslipDocument, {
        payslip: {
          ...withTd1,
          deductions: withTd1.deductions.map((line) =>
            line.disclosure
              ? {
                  ...line,
                  disclosure: "TD1 not submitted · Statutory withholding",
                }
              : line,
          ),
        },
        meta,
        isOfficial: true,
      }),
    );
    expect(statutoryWithholding).toContain(
      "TD1 not submitted · Statutory withholding",
    );
    expect(attr(statutoryWithholding, "payslip-paye")).toBe(
      attr(shown, "payslip-paye"),
    );

    const hidden = slip(
      createElement(PayslipDocument, {
        payslip: withTd1,
        meta: { ...meta, showAnnualTd1Deductions: false },
        isOfficial: true,
      }),
    );
    expect(official(hidden)).not.toContain("Annual TD1");
    expect(attr(hidden, "payslip-paye")).toBe(attr(shown, "payslip-paye"));
    expect(attr(hidden, "payslip-deductions")).toBe(attr(shown, "payslip-deductions"));
    expect(attr(hidden, "payslip-net")).toBe(attr(shown, "payslip-net"));
  });

  it("hides only the small print each line switch covers", () => {
    const base = assembled([
      {
        label: "Salary",
        amount: 30_000,
        frequency: "Monthly",
        isTaxable: true,
        source: "CONTRACT_SALARY",
      },
    ]);
    const preview: PayslipPreview = {
      ...base,
      deductions: [
        ...base.deductions,
        { label: "Bank transfer — Harbour Bank", amount: 50, detail: "••••9431" },
        {
          label: "Manual payment — Hillside Credit Union",
          amount: 20,
          detail: "Paid outside ACH",
        },
        { label: "Staff loan", amount: 10, detail: "balance 400.00" },
      ],
    };
    const text = {
      nis: "Class ",
      healthSurcharge: "Standard ",
      bankTransferAccount: "••••9431",
      outsideAch: "Paid outside ACH",
      otherDeductions: "balance 400.00",
      netPayAccount: "....0331",
    };
    const draw = (lineDetails?: typeof DEFAULT_PAYSLIP_LINE_DETAILS) =>
      official(
        slip(
          createElement(PayslipDocument, {
            payslip: preview,
            meta: { ...meta, lineDetails },
            isOfficial: true,
          }),
        ),
      );
    const all = draw();
    expect(draw(DEFAULT_PAYSLIP_LINE_DETAILS)).toBe(all);
    for (const off of PAYSLIP_LINE_DETAIL_KEYS) {
      const html = draw({ ...DEFAULT_PAYSLIP_LINE_DETAILS, [off]: false });
      for (const key of PAYSLIP_LINE_DETAIL_KEYS) {
        expect(all).toContain(text[key]);
        expect(html.includes(text[key])).toBe(key !== off);
      }
      for (const name of ["payslip-nis", "payslip-deductions", "payslip-net"]) {
        expect(attr(html, name)).toBe(attr(all, name));
      }
      expect(html).toContain("Hillside Credit Union");
      expect(html).toContain("Harbour Bank");
    }
  });

  it("wraps long names, and shows logo and watermark only when configured", () => {
    const preview = assembled([
      {
        label: "Salary",
        amount: 30_000,
        frequency: "Monthly",
        isTaxable: true,
        source: "CONTRACT_SALARY",
      },
    ]);
    const longName =
      "Jordan Blake-Alexander of the Northern District and Outer Islands";
    preview.employee = { ...preview.employee, displayName: longName };
    const longOrg =
      "Northwind Housing and Community Development Corporation Limited";
    const withMarks = slip(
      createElement(PayslipDocument, {
        payslip: preview,
        meta: {
          ...meta,
          organizationName: longOrg,
          logoSrc: "/brand-logo?v=4",
          watermarkSrc: "/branding/payslip-watermark.png",
        },
        isOfficial: true,
      }),
    );
    expect(withMarks).toContain(longName);
    expect(withMarks).toContain(longOrg);
    expect(withMarks).toContain('data-payslip-logo=""');
    expect(withMarks).toContain('src="/brand-logo?v=4"');
    const headerAt = withMarks.indexOf(longOrg);
    const watermarkAt = withMarks.indexOf('data-payslip-watermark=""');
    const documentAt = withMarks.indexOf('data-payslip-document=""');
    expect(watermarkAt).toBeGreaterThan(headerAt);
    expect(withMarks.slice(documentAt, watermarkAt)).toContain(longOrg);
    expect(withMarks).toContain("opacity-[0.08]");
    expect(withMarks).toContain("print:opacity-[0.08]");
    expect(withMarks).toContain("inset-x-[8%]");
    expect(official(withMarks)).toContain('data-payslip-watermark=""');
    expect(withMarks.slice(withMarks.indexOf("</article>"))).not.toContain(
      "data-payslip-watermark",
    );

    const plain = slip(
      createElement(PayslipDocument, {
        payslip: preview,
        meta: { ...meta, organizationName: longOrg, logoSrc: null, watermarkSrc: null },
        isOfficial: true,
      }),
    );
    expect(plain).not.toContain("data-payslip-logo");
    expect(plain).not.toContain("data-payslip-watermark");
  });

  it("keeps software attribution outside the payslip and omits a payment date unless asked", () => {
    const preview = assembled([
      {
        label: "Salary",
        amount: 30_000,
        frequency: "Monthly",
        isTaxable: true,
        source: "CONTRACT_SALARY",
      },
    ]);
    const html = slip(
      createElement(PayslipDocument, { payslip: preview, meta, isOfficial: true }),
    );
    expect(official(html)).not.toContain("EdgeConnect");
    expect(official(html)).not.toContain("Inverted Edge");
    expect(html).toContain('data-payslip-attribution=""');
    expect(html).toContain("Generated with EdgeConnect v");
    expect(html).toContain("A product of Inverted Edge Solutions Limited");
    expect(html.indexOf('data-payslip-attribution=""')).toBeGreaterThan(
      html.indexOf('data-payslip-document=""'),
    );
    expect(html).not.toContain("Payment date");
    expect(html).toContain("NIS NI-1044551 · BIR 0001044551");
    expect(html).not.toMatch(/prepared for the named employee/i);
    expect(html).not.toMatch(/Confidential\s*[—–-]/);
    expect(html).toContain("Reference PS-1044");

    const hidden = slip(
      createElement(PayslipDocument, {
        payslip: preview,
        meta: { ...meta, showSoftwareAttribution: false },
        isOfficial: true,
      }),
    );
    expect(hidden).not.toContain("data-payslip-attribution");
    expect(hidden).not.toContain("EdgeConnect");
    expect(official(html).replace(/\s+/g, " ")).toBe(
      official(hidden).replace(/\s+/g, " "),
    );

    const dated = slip(
      createElement(PayslipDocument, {
        payslip: preview,
        meta: { ...meta, showPaymentDate: true },
        isOfficial: true,
      }),
    );
    expect(dated).toContain("Payment date 31 Jul 2026");
  });

  it("says when year-to-date history is incomplete and switches many earnings to a list", () => {
    const preview = assembled([
      {
        label: "Salary",
        amount: 18_000,
        frequency: "Monthly",
        isTaxable: true,
        source: "CONTRACT_SALARY",
      },
      {
        label: "Travelling",
        amount: 500,
        frequency: "Monthly",
        isTaxable: true,
        source: "CONTRACT_ALLOWANCE",
      },
      {
        label: "Telephone",
        amount: 200,
        frequency: "Monthly",
        isTaxable: true,
        source: "CONTRACT_ALLOWANCE",
      },
      {
        label: "Housing",
        amount: 300,
        frequency: "Monthly",
        isTaxable: true,
        source: "CONTRACT_ALLOWANCE",
      },
      {
        label: "Overtime",
        amount: 450,
        frequency: "Monthly",
        isTaxable: true,
        source: "VARIABLE_EARNING",
      },
      {
        label: "Back pay",
        amount: 125,
        frequency: "Monthly",
        isTaxable: true,
        source: "VARIABLE_EARNING",
      },
    ]);
    const ytd: PayslipYtdTotals = {
      year: 2026,
      periodCount: 2,
      grossPay: preview.grossPay * 2,
      totalDeductions: preview.totalDeductions * 2,
      netPay: preview.netPay * 2,
      paye: 0,
      nisEmployee: 0,
      healthSurcharge: 0,
      taxableEarnings: preview.monthlyTaxableEarnings * 2,
      historyComplete: false,
    };
    const html = slip(
      createElement(PayslipDocument, {
        payslip: preview,
        meta,
        ytd,
        isOfficial: true,
      }),
    );
    const officialHtml = official(html);
    const ytdSection = officialHtml.slice(officialHtml.indexOf('data-payslip-ytd=""'));
    const ytdRow = ytdSection.slice(
      ytdSection.indexOf('data-payslip-ytd-row=""'),
      ytdSection.indexOf("</div>"),
    );
    expect(ytdRow).toContain(
      "Partial year · 2 periods on record · not a full calendar-year total",
    );
    expect(ytdSection.match(/<div/g)).toHaveLength(1);
    expect(officialHtml.lastIndexOf('data-payslip-ytd=""')).toBeGreaterThan(
      officialHtml.lastIndexOf("payslip-net-block"),
    );
    expect(officialHtml).not.toMatch(/prepared for the named employee/i);
    expect(html).toContain("Overtime");
    expect(html).toContain("Back pay");
    expect(html).toContain("Earnings summary · TTD");
    assertDisplayedTotals(preview, html);
  });

  it("keeps year-to-date and total deductions on one row and drops the confidentiality line", () => {
    const preview = assembled([
      {
        label: "Salary",
        amount: 26_612.9,
        frequency: "Monthly",
        isTaxable: true,
        source: "CONTRACT_SALARY",
      },
    ]);
    const ytd: PayslipYtdTotals = {
      year: 2026,
      periodCount: 12,
      grossPay: preview.grossPay,
      totalDeductions: preview.totalDeductions,
      netPay: preview.netPay,
      paye: 4_200,
      nisEmployee: 1_104.6,
      healthSurcharge: 258.84,
      taxableEarnings: preview.monthlyTaxableEarnings,
    };
    const html = slip(
      createElement(PayslipDocument, {
        payslip: preview,
        meta,
        ytd,
        isOfficial: true,
      }),
    );
    const officialHtml = official(html);

    expect(officialHtml).not.toMatch(/prepared for the named employee/i);
    expect(officialHtml).not.toMatch(/Confidential\s*[—–-]\s*prepared/i);
    expect(html).toContain("Reference PS-1044");

    const totalAt = officialHtml.indexOf('data-payslip-total=""');
    const total = officialHtml.slice(
      officialHtml.lastIndexOf("<div", totalAt),
      officialHtml.indexOf("</div>", totalAt),
    );
    const totalAmount = formatMoneyParts(payslipDisplayedDeductionTotal(preview.deductions))?.amount;
    expect(total).toContain("payslip-total-row");
    expect(total).toContain("Total deductions");
    expect(total).toContain(totalAmount);
    expect(total.indexOf("Total deductions")).toBeLessThan(total.indexOf(totalAmount ?? "missing"));
    expect(total.slice(total.indexOf(">") + 1)).not.toContain("<div");

    const ytdSection = officialHtml.slice(officialHtml.indexOf('data-payslip-ytd=""'));
    const ytdRow = ytdSection.slice(
      ytdSection.indexOf('data-payslip-ytd-row=""'),
      ytdSection.indexOf("</div>"),
    );
    expect(ytdSection.match(/<div/g)).toHaveLength(1);
    expect(ytdRow).toContain("payslip-ytd-row");
    for (const label of ["Gross", "Employee NIS", "Health surcharge", "PAYE", "12 periods"]) {
      expect(ytdRow).toContain(label);
    }
    expect(ytdRow).toContain(formatMoneyParts(ytd.grossPay)?.amount);
    expect(ytdRow).toContain(formatMoneyParts(ytd.nisEmployee)?.amount);
    expect(ytdRow).toContain(formatMoneyParts(ytd.healthSurcharge)?.amount);
    expect(ytdRow).toContain(formatMoneyParts(ytd.paye)?.amount);
    expect(ytdSection.slice(ytdSection.indexOf("</div>"))).not.toMatch(/<p|<div/);
    expect(officialHtml.lastIndexOf('data-payslip-ytd=""')).toBeGreaterThan(
      officialHtml.lastIndexOf("payslip-net-block"),
    );

    const css = readFileSync("app/globals.css", "utf8");
    expect(css).toMatch(/\.payslip-ytd-row\s*\{[^}]*flex-flow:\s*row nowrap/);
    expect(css).toMatch(/\.payslip-ytd-row\s*\{[^}]*justify-content:\s*space-between/);
    expect(css).toMatch(/\.payslip-ytd-row\s*\{[^}]*tabular-nums/);
    expect(css).toMatch(/\.payslip-ytd-amount\s*\{[^}]*font-size:\s*9pt/);
    expect(css).toMatch(/\.payslip-total-row\s*\{[^}]*flex-flow:\s*row nowrap/);
    expect(css).toMatch(/\.payslip-total-label[\s\S]*font-weight:\s*600/);
    expect(css).toMatch(/\.payslip-total-amount\s*\{[^}]*font-weight:\s*600/);
  });

  it("shows Base salary without a trailing dash, and position with unit under the name", () => {
    expect(payslipEarningLabelForDisplay("Base salary")).toBe("Base salary");
    expect(payslipEarningLabelForDisplay("Base salary —")).toBe("Base salary");
    expect(payslipEarningLabelForDisplay("Base salary –")).toBe("Base salary");
    expect(payslipEarningLabelForDisplay("Base salary -")).toBe("Base salary");
    expect(payslipEarningLabelForDisplay("Salary —")).toBe("Base salary");
    expect(payslipEarningLabelForDisplay("Basic pay —")).toBe("Base salary");
    expect(payslipEarningLabelForDisplay("Base salary — Manager")).toBe("Base salary");
    expect(payslipEarningLabelForDisplay("Travelling")).toBe("Travelling");
    expect(payslipEarningLabelForDisplay("Telephone")).toBe("Telephone");
    expect(payslipEarningLabelForDisplay("Travelling —")).toBe("Travelling");
    expect(payslipEarningLabelForDisplay("Acting — North")).toBe("Acting — North");

    const preview = assembled([
      {
        label: "Base salary —",
        amount: 20_000,
        frequency: "Monthly",
        isTaxable: true,
        source: "CONTRACT_SALARY",
      },
      {
        label: "Travelling",
        amount: 1_500,
        frequency: "Monthly",
        isTaxable: true,
        source: "CONTRACT_ALLOWANCE",
      },
      {
        label: "Telephone —",
        amount: 300,
        frequency: "Monthly",
        isTaxable: false,
        source: "CONTRACT_ALLOWANCE",
      },
    ]);
    const html = slip(
      createElement(PayslipDocument, { payslip: preview, meta, isOfficial: true }),
    );
    const earnings = html.slice(
      html.indexOf('data-payslip-earnings=""'),
      html.indexOf('data-payslip-deductions="'),
    );
    expect(earnings).toContain("Base salary");
    expect(earnings).toContain("Travelling");
    expect(earnings).toContain("Telephone");
    expect(earnings).not.toMatch(/Base salary\s*[—–-]/);
    expect(earnings).not.toMatch(/Travelling\s*[—–-]/);
    expect(earnings).not.toMatch(/Telephone\s*[—–-]/);
    expect(earnings).not.toContain("Manager");
    expect(earnings).toContain("payslip-earnings-row");
    expect(earnings).toContain("tabular-nums");
    expect(earnings).toContain("Gross earnings");
    expect(html).toContain(preview.employee.displayName);
    expect(html).toContain(
      "Senior Community Housing Officer, Northern District · Housing",
    );
    const role = html.slice(
      html.indexOf('data-payslip-role=""'),
      html.indexOf("</p>", html.indexOf('data-payslip-role=""')),
    );
    expect(role).toContain("break-words");
    expect(role).not.toMatch(/truncate|line-clamp|whitespace-nowrap/);

    const positionOnly = slip(
      createElement(PayslipDocument, {
        payslip: preview,
        meta: { ...meta, departmentName: "  " },
        isOfficial: true,
      }),
    );
    const positionRole = positionOnly.slice(
      positionOnly.indexOf('data-payslip-role=""'),
      positionOnly.indexOf("</p>", positionOnly.indexOf('data-payslip-role=""')),
    );
    expect(positionRole).toContain("Senior Community Housing Officer, Northern District");
    expect(positionRole).not.toContain("·");

    const unitOnly = slip(
      createElement(PayslipDocument, {
        payslip: preview,
        meta: { ...meta, jobTitle: null },
        isOfficial: true,
      }),
    );
    const unitRole = unitOnly.slice(
      unitOnly.indexOf('data-payslip-role=""'),
      unitOnly.indexOf("</p>", unitOnly.indexOf('data-payslip-role=""')),
    );
    expect(unitRole).toMatch(/>Housing\s*$/);
    expect(unitRole).not.toContain("·");

    const neither = slip(
      createElement(PayslipDocument, {
        payslip: preview,
        meta: { ...meta, jobTitle: null, departmentName: null },
        isOfficial: true,
      }),
    );
    expect(neither).not.toContain("data-payslip-role");
    expect(neither).toContain(preview.employee.displayName);

    const css = readFileSync("app/globals.css", "utf8");
    expect(css).toMatch(/\.payslip-earnings\s*\{[^}]*padding:\s*3\.2mm 4mm/);
    expect(css).toMatch(/\.payslip-earnings-row\s*\{[^}]*column-gap:\s*5mm/);
    expect(css).toMatch(/\.payslip-earnings-row\s*\{[^}]*display:\s*grid/);
    expect(css).toMatch(/\[data-payslip-attribution\]\s*\{[^}]*margin-top:\s*5mm/);
    expect(css).toMatch(/\[data-payslip-document\]\s*\{[^}]*border:\s*0\.5pt solid #e5e5e5/);
    expect(official(html)).not.toContain("data-payslip-attribution");
    expect(html.indexOf('data-payslip-attribution=""')).toBeGreaterThan(
      html.indexOf("</article>"),
    );
  });

  it("uses one slip for standard and compact, and only the density changes", () => {
    const preview = assembled([
      {
        label: "Salary",
        amount: 18_000,
        frequency: "Monthly",
        isTaxable: true,
        source: "CONTRACT_SALARY",
      },
      {
        label: "Housing allowance",
        amount: 1_200,
        frequency: "Monthly",
        isTaxable: true,
        source: "CONTRACT_ALLOWANCE",
      },
    ]);
    const ytd: PayslipYtdTotals = {
      year: 2026,
      periodCount: 7,
      grossPay: preview.grossPay * 7,
      totalDeductions: preview.totalDeductions * 7,
      netPay: preview.netPay * 7,
      paye: 0,
      nisEmployee: 0,
      healthSurcharge: 0,
      taxableEarnings: preview.monthlyTaxableEarnings * 7,
    };
    const marked = {
      ...meta,
      watermarkSrc: "/branding/payslip-watermark.png",
    };
    const standard = slip(
      createElement(PayslipDocument, {
        payslip: preview,
        meta: marked,
        ytd,
        isOfficial: true,
      }),
    );
    const compact = slip(
      createElement(PayslipDocument, {
        payslip: preview,
        meta: { ...marked, printFormat: "compact" },
        ytd,
        isOfficial: true,
      }),
    );

    expect(standard).toContain('data-payslip-density="standard"');
    expect(compact).toContain('data-payslip-density="compact"');
    expect(official(standard)).toBe(official(compact));
    assertDisplayedTotals(preview, standard);
    assertDisplayedTotals(preview, compact);

    const markers = [
      "data-payslip-earnings",
      "data-payslip-deductions",
      "data-payslip-total",
      "data-payslip-net",
      "data-payslip-ytd",
    ];
    const positions = markers.map((marker) => official(standard).indexOf(marker));
    expect(positions.every((index) => index >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);

    const labels = (html: string) =>
      [...html.matchAll(/data-payslip-line="([^"]*)"/g)].map((match) => match[1]);
    expect(labels(compact)).toEqual(labels(standard));
    expect(compact).toContain("opacity-[0.08]");
    expect(compact).toContain("print:opacity-[0.08]");
    expect(compact).toContain("Base salary");
    expect(official(compact)).not.toContain("data-payslip-attribution");
    expect(compact.indexOf('data-payslip-attribution=""')).toBeGreaterThan(
      compact.indexOf("</article>"),
    );

    const source = readFileSync(
      "src/modules/payroll/components/payslip-document.tsx",
      "utf8",
    );
    expect(source.match(/function LineRows/g)).toHaveLength(1);
    expect(source.match(/data-payslip-deductions=/g)).toHaveLength(1);
    expect(source.match(/data-payslip-net=/g)).toHaveLength(1);
    expect(source.match(/data-payslip-ytd=/g)).toHaveLength(1);
    expect(source).not.toMatch(/printFormat === "compact" \? \([\s\S]*data-payslip-line/);

    const css = readFileSync("app/globals.css", "utf8");
    expect(css).toMatch(/\.payslip-earnings\s*\{[^}]*padding:\s*3\.2mm 4mm/);
    expect(css).toMatch(
      /\[data-payslip-density="compact"\] \.payslip-earnings\s*\{[^}]*padding:\s*1\.5mm 4mm/,
    );
    expect(css).toMatch(
      /\[data-payslip-density="compact"\] \[data-payslip-attribution\]\s*\{[^}]*margin-top:\s*3\.5mm/,
    );
    const netRule = css.slice(css.indexOf(".text-\\[16pt\\]"));
    expect(netRule.startsWith(".text-\\[16pt\\]")).toBe(true);
    expect(netRule.slice(0, 80)).toContain("font-size: 14pt");
    expect(css).not.toMatch(
      /\[data-payslip-density="compact"\][^{]*watermark[^{]*\{[^}]*opacity/,
    );
  });
});
