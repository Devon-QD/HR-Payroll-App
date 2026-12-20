import { describe, expect, it } from "vitest";

import { actorDisplayName, withActorNames } from "@/src/lib/actor-name";

describe("who did what shows the person's current name", () => {
  it("prefers the linked person record", () => {
    expect(
      actorDisplayName({ firstName: "Old", lastName: "Name", employee: { firstName: "New", lastName: "Name" } }),
    ).toBe("New Name");
  });

  it("falls back to the account's own name", () => {
    expect(actorDisplayName({ firstName: "Admin", lastName: "User", employee: null })).toBe("Admin User");
    expect(actorDisplayName({ firstName: "Admin", lastName: "User" })).toBe("Admin User");
    expect(actorDisplayName({ firstName: "Admin", lastName: "User", employee: { firstName: " ", lastName: "" } })).toBe(
      "Admin User",
    );
  });

  it("rewrites first and last name on an account row", () => {
    expect(
      withActorNames({ id: "u1", email: "a@b.c", firstName: "Old", lastName: "Name", employee: { firstName: "New", lastName: "Surname" } }),
    ).toEqual({ id: "u1", email: "a@b.c", firstName: "New", lastName: "Surname" });
    expect(withActorNames({ id: "u1", email: "a@b.c", firstName: "Admin", lastName: "User", employee: null })).toEqual({
      id: "u1",
      email: "a@b.c",
      firstName: "Admin",
      lastName: "User",
    });
  });
});
