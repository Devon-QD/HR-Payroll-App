/**
 * Official NIBTT contribution schedules, extracted from the published PDFs
 * (text layer, not retyped). Used only by tests to check the seeded rates.
 *
 * Retrieved 2026-12-01 from https://www.nibtt.net/Contribution_Rates/rates.html
 * - 2027: https://www.nibtt.net/Contribution_Rates/NISContributions20270104.pdf
 *   sha256 c488ec3a7efce25f9c22e54a439e22a5bdd59ca21d143e0d4c42f3b8eb91cb18
 * - 2026: https://www.nibtt.net/Contribution_Rates/NISContributions_20260105.pdf
 *   sha256 2b43266101e2e15ed0b97f505149e54594128676fcdaaf0f3d9580b5ff050e60
 *
 * Page 2 of each PDF is the VOLUNTARY schedule. It is reference only and must
 * never be used for employee payroll deductions.
 */

export type OfficialEmployedRow = {
  classCode: string;
  weeklyMin: number;
  weeklyMax: number | null;
  monthlyMin: number;
  monthlyMax: number | null;
  assumedWeekly: number;
  employeeWeekly: number;
  employerWeekly: number;
  totalWeekly: number;
  classZWeekly: number;
};

export type OfficialVoluntaryRow = {
  classCode: string;
  weekly: number;
  monthly: number;
  quarterly: number;
};

export const NIBTT_SCHEDULES = {
  "2026": {
    effectiveFrom: "2026-01-05",
    ratePercent: 16.2,
    employed: [
    { classCode: "I", weeklyMin: 200, weeklyMax: 339.99, monthlyMin: 867, monthlyMax: 1472.99, assumedWeekly: 270.00, employeeWeekly: 14.60, employerWeekly: 29.20, totalWeekly: 43.80, classZWeekly: 2.20 },
    { classCode: "II", weeklyMin: 340, weeklyMax: 449.99, monthlyMin: 1473, monthlyMax: 1949.99, assumedWeekly: 395.00, employeeWeekly: 21.30, employerWeekly: 42.60, totalWeekly: 63.90, classZWeekly: 3.20 },
    { classCode: "III", weeklyMin: 450, weeklyMax: 609.99, monthlyMin: 1950, monthlyMax: 2642.99, assumedWeekly: 530.00, employeeWeekly: 28.60, employerWeekly: 57.20, totalWeekly: 85.80, classZWeekly: 4.30 },
    { classCode: "IV", weeklyMin: 610, weeklyMax: 759.99, monthlyMin: 2643, monthlyMax: 3292.99, assumedWeekly: 685.00, employeeWeekly: 37.00, employerWeekly: 74.00, totalWeekly: 111.00, classZWeekly: 5.56 },
    { classCode: "V", weeklyMin: 760, weeklyMax: 929.99, monthlyMin: 3293, monthlyMax: 4029.99, assumedWeekly: 845.00, employeeWeekly: 45.60, employerWeekly: 91.20, totalWeekly: 136.80, classZWeekly: 6.84 },
    { classCode: "VI", weeklyMin: 930, weeklyMax: 1119.99, monthlyMin: 4030, monthlyMax: 4852.99, assumedWeekly: 1025.00, employeeWeekly: 55.40, employerWeekly: 110.80, totalWeekly: 166.20, classZWeekly: 8.32 },
    { classCode: "VII", weeklyMin: 1120, weeklyMax: 1299.99, monthlyMin: 4853, monthlyMax: 5632.99, assumedWeekly: 1210.00, employeeWeekly: 65.30, employerWeekly: 130.60, totalWeekly: 195.90, classZWeekly: 9.80 },
    { classCode: "VIII", weeklyMin: 1300, weeklyMax: 1489.99, monthlyMin: 5633, monthlyMax: 6456.99, assumedWeekly: 1395.00, employeeWeekly: 75.30, employerWeekly: 150.60, totalWeekly: 225.90, classZWeekly: 11.30 },
    { classCode: "IX", weeklyMin: 1490, weeklyMax: 1709.99, monthlyMin: 6457, monthlyMax: 7409.99, assumedWeekly: 1600.00, employeeWeekly: 86.40, employerWeekly: 172.80, totalWeekly: 259.20, classZWeekly: 12.96 },
    { classCode: "X", weeklyMin: 1710, weeklyMax: 1909.99, monthlyMin: 7410, monthlyMax: 8276.99, assumedWeekly: 1810.00, employeeWeekly: 97.70, employerWeekly: 195.40, totalWeekly: 293.10, classZWeekly: 14.66 },
    { classCode: "XI", weeklyMin: 1910, weeklyMax: 2139.99, monthlyMin: 8277, monthlyMax: 9272.99, assumedWeekly: 2025.00, employeeWeekly: 109.40, employerWeekly: 218.80, totalWeekly: 328.20, classZWeekly: 16.42 },
    { classCode: "XII", weeklyMin: 2140, weeklyMax: 2379.99, monthlyMin: 9273, monthlyMax: 10312.99, assumedWeekly: 2260.00, employeeWeekly: 122.00, employerWeekly: 244.00, totalWeekly: 366.00, classZWeekly: 18.30 },
    { classCode: "XIII", weeklyMin: 2380, weeklyMax: 2629.99, monthlyMin: 10313, monthlyMax: 11396.99, assumedWeekly: 2505.00, employeeWeekly: 135.30, employerWeekly: 270.60, totalWeekly: 405.90, classZWeekly: 20.30 },
    { classCode: "XIV", weeklyMin: 2630, weeklyMax: 2919.99, monthlyMin: 11397, monthlyMax: 12652.99, assumedWeekly: 2775.00, employeeWeekly: 149.90, employerWeekly: 299.80, totalWeekly: 449.70, classZWeekly: 22.49 },
    { classCode: "XV", weeklyMin: 2920, weeklyMax: 3137.99, monthlyMin: 12653, monthlyMax: 13599.99, assumedWeekly: 3029.00, employeeWeekly: 163.60, employerWeekly: 327.20, totalWeekly: 490.80, classZWeekly: 24.55 },
    { classCode: "XVI", weeklyMin: 3138, weeklyMax: null, monthlyMin: 13600, monthlyMax: null, assumedWeekly: 3138.00, employeeWeekly: 169.50, employerWeekly: 339.00, totalWeekly: 508.50, classZWeekly: 25.43 },
    ] as OfficialEmployedRow[],
    voluntary: [
    { classCode: "I", weekly: 43.80, monthly: 189.80, quarterly: 569.40 },
    { classCode: "II", weekly: 63.90, monthly: 276.90, quarterly: 830.70 },
    { classCode: "III", weekly: 85.80, monthly: 371.80, quarterly: 1115.40 },
    { classCode: "IV", weekly: 111.00, monthly: 481.00, quarterly: 1443.00 },
    { classCode: "V", weekly: 136.80, monthly: 592.80, quarterly: 1778.40 },
    { classCode: "VI", weekly: 166.20, monthly: 720.20, quarterly: 2160.60 },
    { classCode: "VII", weekly: 195.90, monthly: 848.90, quarterly: 2546.70 },
    { classCode: "VIII", weekly: 225.90, monthly: 978.90, quarterly: 2936.70 },
    { classCode: "IX", weekly: 259.20, monthly: 1123.20, quarterly: 3369.60 },
    { classCode: "X", weekly: 293.10, monthly: 1270.10, quarterly: 3810.30 },
    { classCode: "XI", weekly: 328.20, monthly: 1422.20, quarterly: 4266.60 },
    { classCode: "XII", weekly: 366.00, monthly: 1586.00, quarterly: 4758.00 },
    { classCode: "XIII", weekly: 405.90, monthly: 1758.90, quarterly: 5276.70 },
    { classCode: "XIV", weekly: 449.70, monthly: 1948.70, quarterly: 5846.10 },
    { classCode: "XV", weekly: 490.80, monthly: 2126.80, quarterly: 6380.40 },
    { classCode: "XVI", weekly: 508.50, monthly: 2203.50, quarterly: 6610.50 },
    ] as OfficialVoluntaryRow[],
  },
  "2027": {
    effectiveFrom: "2027-01-04",
    ratePercent: 19.2,
    employed: [
    { classCode: "I", weeklyMin: 200, weeklyMax: 339.99, monthlyMin: 867, monthlyMax: 1472.99, assumedWeekly: 270.00, employeeWeekly: 17.30, employerWeekly: 34.60, totalWeekly: 51.90, classZWeekly: 2.60 },
    { classCode: "II", weeklyMin: 340, weeklyMax: 449.99, monthlyMin: 1473, monthlyMax: 1949.99, assumedWeekly: 395.00, employeeWeekly: 25.30, employerWeekly: 50.60, totalWeekly: 75.90, classZWeekly: 3.80 },
    { classCode: "III", weeklyMin: 450, weeklyMax: 609.99, monthlyMin: 1950, monthlyMax: 2642.99, assumedWeekly: 530.00, employeeWeekly: 33.90, employerWeekly: 67.80, totalWeekly: 101.70, classZWeekly: 5.09 },
    { classCode: "IV", weeklyMin: 610, weeklyMax: 759.99, monthlyMin: 2643, monthlyMax: 3292.99, assumedWeekly: 685.00, employeeWeekly: 43.80, employerWeekly: 87.60, totalWeekly: 131.40, classZWeekly: 6.58 },
    { classCode: "V", weeklyMin: 760, weeklyMax: 929.99, monthlyMin: 3293, monthlyMax: 4029.99, assumedWeekly: 845.00, employeeWeekly: 54.10, employerWeekly: 108.20, totalWeekly: 162.30, classZWeekly: 8.12 },
    { classCode: "VI", weeklyMin: 930, weeklyMax: 1119.99, monthlyMin: 4030, monthlyMax: 4852.99, assumedWeekly: 1025.00, employeeWeekly: 65.60, employerWeekly: 131.20, totalWeekly: 196.80, classZWeekly: 9.85 },
    { classCode: "VII", weeklyMin: 1120, weeklyMax: 1299.99, monthlyMin: 4853, monthlyMax: 5632.99, assumedWeekly: 1210.00, employeeWeekly: 77.40, employerWeekly: 154.80, totalWeekly: 232.20, classZWeekly: 11.61 },
    { classCode: "VIII", weeklyMin: 1300, weeklyMax: 1489.99, monthlyMin: 5633, monthlyMax: 6456.99, assumedWeekly: 1395.00, employeeWeekly: 89.30, employerWeekly: 178.60, totalWeekly: 267.90, classZWeekly: 13.40 },
    { classCode: "IX", weeklyMin: 1490, weeklyMax: 1709.99, monthlyMin: 6457, monthlyMax: 7409.99, assumedWeekly: 1600.00, employeeWeekly: 102.40, employerWeekly: 204.80, totalWeekly: 307.20, classZWeekly: 15.36 },
    { classCode: "X", weeklyMin: 1710, weeklyMax: 1909.99, monthlyMin: 7410, monthlyMax: 8276.99, assumedWeekly: 1810.00, employeeWeekly: 115.80, employerWeekly: 231.60, totalWeekly: 347.40, classZWeekly: 17.37 },
    { classCode: "XI", weeklyMin: 1910, weeklyMax: 2139.99, monthlyMin: 8277, monthlyMax: 9272.99, assumedWeekly: 2025.00, employeeWeekly: 129.60, employerWeekly: 259.20, totalWeekly: 388.80, classZWeekly: 19.45 },
    { classCode: "XII", weeklyMin: 2140, weeklyMax: 2379.99, monthlyMin: 9273, monthlyMax: 10312.99, assumedWeekly: 2260.00, employeeWeekly: 144.60, employerWeekly: 289.20, totalWeekly: 433.80, classZWeekly: 21.69 },
    { classCode: "XIII", weeklyMin: 2380, weeklyMax: 2629.99, monthlyMin: 10313, monthlyMax: 11396.99, assumedWeekly: 2505.00, employeeWeekly: 160.30, employerWeekly: 320.60, totalWeekly: 480.90, classZWeekly: 24.05 },
    { classCode: "XIV", weeklyMin: 2630, weeklyMax: 2919.99, monthlyMin: 11397, monthlyMax: 12652.99, assumedWeekly: 2775.00, employeeWeekly: 177.60, employerWeekly: 355.20, totalWeekly: 532.80, classZWeekly: 26.65 },
    { classCode: "XV", weeklyMin: 2920, weeklyMax: 3137.99, monthlyMin: 12653, monthlyMax: 13599.99, assumedWeekly: 3029.00, employeeWeekly: 193.90, employerWeekly: 387.80, totalWeekly: 581.70, classZWeekly: 29.09 },
    { classCode: "XVI", weeklyMin: 3138, weeklyMax: null, monthlyMin: 13600, monthlyMax: null, assumedWeekly: 3138.00, employeeWeekly: 200.80, employerWeekly: 401.60, totalWeekly: 602.40, classZWeekly: 30.13 },
    ] as OfficialEmployedRow[],
    voluntary: [
    { classCode: "I", weekly: 51.90, monthly: 224.90, quarterly: 674.70 },
    { classCode: "II", weekly: 75.90, monthly: 328.90, quarterly: 986.70 },
    { classCode: "III", weekly: 101.70, monthly: 440.70, quarterly: 1322.10 },
    { classCode: "IV", weekly: 131.40, monthly: 569.40, quarterly: 1708.20 },
    { classCode: "V", weekly: 162.30, monthly: 703.30, quarterly: 2109.90 },
    { classCode: "VI", weekly: 196.80, monthly: 852.80, quarterly: 2558.40 },
    { classCode: "VII", weekly: 232.20, monthly: 1006.20, quarterly: 3018.60 },
    { classCode: "VIII", weekly: 267.90, monthly: 1160.90, quarterly: 3482.70 },
    { classCode: "IX", weekly: 307.20, monthly: 1331.20, quarterly: 3993.60 },
    { classCode: "X", weekly: 347.40, monthly: 1505.40, quarterly: 4516.20 },
    { classCode: "XI", weekly: 388.80, monthly: 1684.80, quarterly: 5054.40 },
    { classCode: "XII", weekly: 433.80, monthly: 1879.80, quarterly: 5639.40 },
    { classCode: "XIII", weekly: 480.90, monthly: 2083.90, quarterly: 6251.70 },
    { classCode: "XIV", weekly: 532.80, monthly: 2308.80, quarterly: 6926.40 },
    { classCode: "XV", weekly: 581.70, monthly: 2520.70, quarterly: 7562.10 },
    { classCode: "XVI", weekly: 602.40, monthly: 2610.40, quarterly: 7831.20 },
    ] as OfficialVoluntaryRow[],
  },
} as const;

/**
 * The schedule before 2026, in force 5 September 2016 to 4 January 2026 (13.2%).
 * Retrieved 2026-12-12 from https://nibtt.net/Contribution_Rates/cont_Sept05_2016.htm
 * sha256 a48fe7dd5fa0737998786c0fc615d3e27a443ca26daf1f271c370fc546656d5d
 * Columns: class, monthly from, monthly to, employee, employer, total, Class Z (weekly).
 */
export const NIBTT_2016_EMPLOYED: ReadonlyArray<
  readonly [string, number, number | null, number, number, number, number]
> = [
  ["I", 867, 1472.99, 11.90, 23.80, 35.70, 1.79],
  ["II", 1473, 1949.99, 17.40, 34.80, 52.20, 2.61],
  ["III", 1950, 2642.99, 23.30, 46.60, 69.90, 3.50],
  ["IV", 2643, 3292.99, 30.10, 60.20, 90.30, 4.52],
  ["V", 3293, 4029.99, 37.20, 74.40, 111.60, 5.58],
  ["VI", 4030, 4852.99, 45.10, 90.20, 135.30, 6.77],
  ["VII", 4853, 5632.99, 53.20, 106.40, 159.60, 7.98],
  ["VIII", 5633, 6456.99, 61.40, 122.80, 184.20, 9.21],
  ["IX", 6457, 7409.99, 70.40, 140.80, 211.20, 10.56],
  ["X", 7410, 8276.99, 79.60, 159.20, 238.80, 11.94],
  ["XI", 8277, 9272.99, 89.10, 178.20, 267.30, 13.37],
  ["XII", 9273, 10312.99, 99.40, 198.80, 298.20, 14.91],
  ["XIII", 10313, 11396.99, 110.20, 220.40, 330.60, 16.53],
  ["XIV", 11397, 12652.99, 122.10, 244.20, 366.30, 18.32],
  ["XV", 12653, 13599.99, 133.30, 266.60, 399.90, 20.00],
  ["XVI", 13600, null, 138.10, 276.20, 414.30, 20.72],
];
