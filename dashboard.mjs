// Keep course drafts, attachments and assessment keys out of the overview.
export async function dashboard(post) {
  const response = await post("/api/requests", {
    page: 0,
    status: "Pending",
    search: "",
  });
  if (!response.ok) return response;
  const lecturers = await response.json();
  let pendingCourses = null;
  try {
    const reviews = await post("/api/review-queue", { page: 0 });
    if (reviews.status === 401 || reviews.status === 403) return reviews;
    if (reviews.ok) {
      const { items } = await reviews.json();
      // The course service returns five submissions per page without a total.
      if (Array.isArray(items)) pendingCourses = items.length;
    } else {
      await reviews.body?.cancel();
    }
  } catch {
    // Keep registration reviews available if the course service is offline.
  }
  return Response.json({ ...lecturers, pendingCourses });
}
