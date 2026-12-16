import { NextResponse } from "next/server";

import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { searchEmployeeDirectoryLive } from "@/src/modules/hr/data/get-employees";
import { canViewProfilePhoto, getProfilePhotoSrcMap } from "@/src/modules/hr/data/profile-photo";

export const dynamic = "force-dynamic";

/**
 * Live People directory search. Returns JSON matches as the user types —
 * avoids depending on App Router soft-navigation for partial search.
 */
export async function GET(request: Request) {
  const capabilities = await getUserCapabilities();

  if (
    !capabilities?.canAny(
      "people.directory.view",
      "people.manage",
      "payroll.view",
      "payroll.manage",
    )
  ) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const query = searchParams.get("query")?.trim() ?? "";

  if (!query) {
    return NextResponse.json({ employees: [] });
  }

  try {
    const found = await searchEmployeeDirectoryLive(query);
    // Photos only for those who may see them (People records, or themselves).
    const photos = await getProfilePhotoSrcMap(
      found.filter((employee) => canViewProfilePhoto(capabilities, employee.id)).map((employee) => employee.id),
    );
    const employees = found.map((employee) => ({ ...employee, photoSrc: photos.get(employee.id) ?? null }));
    return NextResponse.json({ employees });
  } catch (error) {
    console.error("GET /api/people/search failed:", error);
    return NextResponse.json(
      { error: "search_failed", employees: [] },
      { status: 500 },
    );
  }
}
