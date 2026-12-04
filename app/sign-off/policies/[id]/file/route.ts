/** Old address (before policies moved into Announcements). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const url = new URL(request.url);
  return Response.redirect(new URL(`/announcements/policies/${encodeURIComponent(id)}/file${url.search}`, url), 307);
}
