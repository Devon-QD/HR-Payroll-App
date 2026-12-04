import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  lacksSignIn,
  planEmployeeSignIn,
} from "@/src/modules/hr/lib/employee-sign-in";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/src/modules/notifications/services/email-queue", () => ({
  queueEmail: vi.fn(async () => undefined),
}));
vi.mock("@/src/modules/auth/services/user-sessions", () => ({
  revokeAllUserSessions: vi.fn(async () => undefined),
}));

type EmployeeRow = {
  id: string;
  organizationId: string;
  firstName: string;
  lastName: string;
  personalEmail: string | null;
  workforceCategory: string;
};
type UserRow = {
  id: string;
  email: string;
  employeeId: string | null;
  firstName: string;
  lastName: string;
  status: string;
};

/** In-memory stand-in for the Prisma calls provisioning makes. */
function fakeDb() {
  const employees: EmployeeRow[] = [];
  const users: UserRow[] = [];
  const userRoles: { userId: string; roleId: string; status: string; source: string }[] = [];
  const tokens: { userId: string; purpose: string }[] = [];

  const db = {
    employee: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const row = employees.find((employee) => employee.id === where.id);
        if (!row) return null;
        const user = users.find((candidate) => candidate.employeeId === row.id);
        return { ...row, user: user ? { id: user.id, email: user.email } : null };
      }),
    },
    user: {
      findUnique: vi.fn(async ({ where }: { where: { email?: string; id?: string } }) =>
        users.find((user) => (where.email ? user.email === where.email : user.id === where.id)) ?? null,
      ),
      findFirst: vi.fn(async ({ where }: { where: { email: string; id: { not: string } } }) =>
        users.find((user) => user.email === where.email && user.id !== where.id.not) ?? null,
      ),
      create: vi.fn(async ({ data }: { data: Omit<UserRow, "id"> }) => {
        const user = { ...data, id: `user-${users.length + 1}` };
        users.push(user);
        return { id: user.id, email: user.email };
      }),
      update: vi.fn(),
    },
    userAuthToken: {
      updateMany: vi.fn(async () => ({ count: 0 })),
      create: vi.fn(async ({ data }: { data: { userId: string; purpose: string } }) => {
        tokens.push(data);
        return data;
      }),
    },
    role: {
      findFirst: vi.fn(async () => ({ id: "role-employee" })),
    },
    userRole: {
      findFirst: vi.fn(async ({ where }: { where: { userId: string; roleId: string } }) =>
        userRoles.find((role) => role.userId === where.userId && role.roleId === where.roleId) ?? null,
      ),
      create: vi.fn(async ({ data }: { data: (typeof userRoles)[number] }) => {
        userRoles.push(data);
        return data;
      }),
      update: vi.fn(),
    },
  };

  return { db, employees, users, userRoles, tokens };
}

function person(overrides: Partial<EmployeeRow> = {}): EmployeeRow {
  return {
    id: "emp-1",
    organizationId: "org-1",
    firstName: "Asha",
    lastName: "Ramdeen",
    personalEmail: null,
    workforceCategory: "EMPLOYEE",
    ...overrides,
  };
}

describe("planEmployeeSignIn", () => {
  it("creating a person without an email means no sign-in", () => {
    expect(
      planEmployeeSignIn({ workforceCategory: "EMPLOYEE", personalEmail: null, hasUser: false }),
    ).toBe("no-email");
    expect(
      planEmployeeSignIn({ workforceCategory: "EMPLOYEE", personalEmail: "   ", hasUser: false }),
    ).toBe("no-email");
  });

  it("an email with no account yet means create one", () => {
    expect(
      planEmployeeSignIn({ workforceCategory: "EMPLOYEE", personalEmail: "a@example.com", hasUser: false }),
    ).toBe("create");
  });

  it("an existing account is kept, and Board members never get one", () => {
    expect(
      planEmployeeSignIn({ workforceCategory: "EMPLOYEE", personalEmail: "a@example.com", hasUser: true }),
    ).toBe("has-account");
    expect(
      planEmployeeSignIn({ workforceCategory: "BOARD", personalEmail: "a@example.com", hasUser: false }),
    ).toBe("board");
  });

  it("only staff without an account show the no-sign-in note", () => {
    expect(lacksSignIn({ workforceCategory: "EMPLOYEE", hasUser: false })).toBe(true);
    expect(lacksSignIn({ workforceCategory: "EMPLOYEE", hasUser: true })).toBe(false);
    expect(lacksSignIn({ workforceCategory: "BOARD", hasUser: false })).toBe(false);
  });
});

describe("grantEmployeeSignInIfEmailAdded", () => {
  let fake: ReturnType<typeof fakeDb>;

  beforeEach(() => {
    fake = fakeDb();
  });

  async function grant(employeeId = "emp-1") {
    const { grantEmployeeSignInIfEmailAdded } = await import(
      "@/src/modules/hr/services/grant-employee-sign-in"
    );
    // The fake implements only the calls provisioning makes.
    return grantEmployeeSignInIfEmailAdded(employeeId, fake.db as never);
  }

  it("does nothing while the person still has no email", async () => {
    fake.employees.push(person());

    await expect(grant()).resolves.toBeNull();
    expect(fake.users).toHaveLength(0);
  });

  it("adding an email later creates an invited sign-in with self-service role and invite", async () => {
    fake.employees.push(person({ personalEmail: "  Asha.R@Example.com " }));

    const granted = await grant();

    expect(granted).toMatchObject({
      userId: "user-1",
      email: "asha.r@example.com",
      firstName: "Asha",
    });
    expect(granted?.rawToken).toEqual(expect.any(String));
    expect(fake.users).toEqual([
      expect.objectContaining({
        email: "asha.r@example.com",
        employeeId: "emp-1",
        status: "INVITED",
      }),
    ]);
    expect(fake.userRoles).toEqual([
      expect.objectContaining({ userId: "user-1", roleId: "role-employee", source: "SELF_SERVICE" }),
    ]);
    expect(fake.tokens).toEqual([
      expect.objectContaining({ userId: "user-1", purpose: "INVITE" }),
    ]);
  });

  it("refuses an email already used by another account", async () => {
    fake.employees.push(person({ personalEmail: "taken@example.com" }));
    fake.users.push({
      id: "user-other",
      email: "taken@example.com",
      employeeId: "emp-other",
      firstName: "Other",
      lastName: "Person",
      status: "ACTIVE",
    });

    await expect(grant()).rejects.toThrow(/already linked to another employee/);
    expect(fake.users).toHaveLength(1);
  });

  it("refuses an email that belongs to an unlinked account (never adopts it)", async () => {
    fake.employees.push(person({ personalEmail: "admin@example.com" }));
    fake.users.push({
      id: "user-admin",
      email: "admin@example.com",
      employeeId: null,
      firstName: "Admin",
      lastName: "User",
      status: "ACTIVE",
    });

    await expect(grant()).rejects.toThrow(/already belongs to an existing user/);
    expect(fake.users.find((user) => user.id === "user-admin")?.employeeId).toBeNull();
  });

  it("leaves a person who already has an account alone", async () => {
    fake.employees.push(person({ personalEmail: "asha@example.com" }));
    fake.users.push({
      id: "user-asha",
      email: "asha@example.com",
      employeeId: "emp-1",
      firstName: "Asha",
      lastName: "Ramdeen",
      status: "ACTIVE",
    });

    await expect(grant()).resolves.toBeNull();
    expect(fake.users).toHaveLength(1);
    expect(fake.db.user.create).not.toHaveBeenCalled();
  });

  it("never creates a sign-in for a Board member", async () => {
    fake.employees.push(person({ workforceCategory: "BOARD", personalEmail: "board@example.com" }));

    await expect(grant()).resolves.toBeNull();
    expect(fake.users).toHaveLength(0);
  });
});
