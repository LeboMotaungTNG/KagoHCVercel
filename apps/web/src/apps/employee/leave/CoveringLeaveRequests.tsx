import React, { useEffect, useState } from "react";
import { LeaveManagement } from "../../../shared/components/LeaveManagement";
import { C } from "../../../shared/utils/employee";

const API_URL = import.meta.env.VITE_API_URL || "https://employee-evaluation-kago-e63baae4d822.herokuapp.com/api/v1";

/**
 * "Requests you're covering": for a staff member someone has delegated their leave
 * approvals to (e.g. HR on holiday). Hidden unless they have an active delegation.
 * Managers and HR already review on the Leave Requests page, so this is staff-only.
 */
const CoveringLeaveRequests: React.FC = () => {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const token = localStorage.getItem("token");
    let role = "";
    try { role = String(JSON.parse(localStorage.getItem("user") || "{}")?.role || "").toLowerCase(); } catch { /* ignore */ }
    if (!token || !["employee", "user"].includes(role)) return;
    fetch(`${API_URL}/leave/review-scope`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => (r.ok ? r.json() : null))
      .then(d => setShow(!!d?.data?.delegations?.length))
      .catch(() => setShow(false));
  }, []);

  if (!show) return null;
  return (
    <div style={{ marginTop: 24 }}>
      <h3 style={{ fontSize: 18, fontWeight: 700, color: "#1d2939", margin: "0 0 12px" }}>Requests you're covering</h3>
      <LeaveManagement accent={C.primary} canReview hideTitle />
    </div>
  );
};

export default CoveringLeaveRequests;
