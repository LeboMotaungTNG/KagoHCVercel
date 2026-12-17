import { API_URL } from "./employee";

export interface EmployeeTerminationRequest {
  terminationDate: string;
  terminationReason: string;
}

export async function terminateEmployeeRecord(
  employeeId: string,
  payload: EmployeeTerminationRequest
): Promise<void> {
  const token = localStorage.getItem("token");

  if (!token) {
    throw new Error("Your session has expired. Please sign in again.");
  }

  if (!employeeId.trim()) {
    throw new Error("Select a valid employee before terminating employment.");
  }

  const date = payload.terminationDate.trim();
  const reason = payload.terminationReason.trim();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error("Enter a valid termination date.");
  }

  const parsedDate = new Date(`${date}T00:00:00`);
  if (
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.getFullYear() !== Number(date.slice(0, 4)) ||
    parsedDate.getMonth() + 1 !== Number(date.slice(5, 7)) ||
    parsedDate.getDate() !== Number(date.slice(8, 10))
  ) {
    throw new Error("Enter a valid calendar date.");
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  if (parsedDate > today) {
    throw new Error("Termination date cannot be in the future.");
  }

  if (reason.length < 3 || reason.length > 1000) {
    throw new Error("Termination reason must contain 3 to 1000 characters.");
  }

  const response = await fetch(
    `${API_URL}/employees/${encodeURIComponent(employeeId)}/terminate`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        terminationDate: date,
        terminationReason: reason,
      }),
    }
  );

  if (!response.ok) {
    const body = await response.json().catch(() => null);

    if (response.status === 401) {
      throw new Error("Your session has expired. Please sign in again.");
    }

    if (response.status === 403) {
      throw new Error("You do not have permission to terminate employees.");
    }

    throw new Error(
      typeof body?.message === "string"
        ? body.message
        : `Termination failed (HTTP ${response.status}).`
    );
  }
}
