const TERMINATION_ROLES = new Set(["owner", "admin", "hr_manager"]);

export function canTerminateEmployees(): boolean {
  try {
    const user = JSON.parse(localStorage.getItem("user") || "null");

    const role = String(user?.role || "")
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, "_");

    return TERMINATION_ROLES.has(role);
  } catch {
    return false;
  }
}
