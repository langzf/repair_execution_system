export function validateRepairEvent(payload) {
  if (!payload || typeof payload !== "object") {
    throw new Error("payload must be an object");
  }

  if (!payload.eventId || typeof payload.eventId !== "string") {
    throw new Error("eventId is required");
  }

  if (!payload.bug || typeof payload.bug !== "object") {
    throw new Error("bug is required");
  }

  if (!payload.bug.bugId || !payload.bug.title) {
    throw new Error("bug.bugId and bug.title are required");
  }

  return true;
}
