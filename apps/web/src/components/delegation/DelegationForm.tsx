import React, { useEffect, useState } from "react";
import { useDelegation } from "../../hooks/useDelegation";
import { useEmployees } from "../../hooks/useEmployees";
import { C } from "../../shared/utils/employee";
import { INPUT, PrimaryButton, GhostButton } from "../../shared/components/overtimeUi";
import { currentAppRole } from "../../shared/utils/onboardingAccess";

/** Authority each role may hand over (same rule as the server). Owner authority is never delegated. */
const DELEGABLE_ROLES: Record<string, string[]> = {
  owner: ["line_manager", "hr_manager", "payroll_officer"],
  admin: ["line_manager", "hr_manager", "payroll_officer"],
  hr: ["hr_manager", "line_manager"],
  line_manager: ["line_manager"],
  manager: ["line_manager"],
  payroll_officer: ["payroll_officer"],
};
const myDelegableRoles = () => DELEGABLE_ROLES[currentAppRole()] || ["line_manager"];
/** Ticked by default: every approval authority you hold (payroll only when chosen). */
const defaultDelegatedRoles = () => myDelegableRoles().filter((r) => r !== "payroll_officer");
const ROLE_LABELS: Record<string, string> = { line_manager: "Team (manager) approvals", hr_manager: "HR approvals", payroll_officer: "Payroll" };
const API_URL = import.meta.env.VITE_API_URL || "https://employee-evaluation-kago-e63baae4d822.herokuapp.com/api/v1";

interface DelegationFormProps {
  onSuccess?: () => void;
  onCancel?: () => void;
}

const labelStyle: React.CSSProperties = { display: "block", fontSize: 13, fontWeight: 600, color: C.muted, marginBottom: 6 };

const DelegationForm: React.FC<DelegationFormProps> = ({ onSuccess, onCancel }) => {
  const { createDelegation, loading } = useDelegation();
  const { employees, fetchEmployees } = useEmployees();
  const [formData, setFormData] = useState({
    delegateId: "",
    delegateName: "",
    delegateEmail: "",
    startDate: "",
    endDate: "",
    reason: "",
    scope: {
      roles: defaultDelegatedRoles() as string[],
      // Empty = every leave type, including ones the company adds later.
      leaveTypes: [] as string[],
    },
  });

  useEffect(() => { fetchEmployees(); }, [fetchEmployees]);

  const handleDelegateChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const delegateId = event.target.value;
    const delegate = employees.find((emp: any) => emp._id === delegateId || emp.id === delegateId);
    if (!delegate) {
      setFormData((current) => ({ ...current, delegateId: "", delegateName: "", delegateEmail: "" }));
      return;
    }
    setFormData((current) => ({
      ...current,
      delegateId: delegate._id || delegate.id,
      delegateName: `${delegate.firstName || ""} ${delegate.lastName || ""}`.trim(),
      delegateEmail: delegate.email || "",
    }));
  };

  // The company's real leave types (custom ones included), for limiting the delegation.
  const [leaveTypeOptions, setLeaveTypeOptions] = useState<{ type: string; name: string }[]>([
    { type: "annual", name: "Annual" }, { type: "sick", name: "Sick" },
    { type: "compassionate", name: "Compassionate" }, { type: "family_responsibility", name: "Family responsibility" },
  ]);
  useEffect(() => {
    const token = localStorage.getItem("token");
    fetch(`${API_URL}/leave/types`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.data) && d.data.length) {
          setLeaveTypeOptions(d.data.filter((t: any) => t?.type).map((t: any) => ({ type: String(t.type), name: String(t.name || t.type).replace(/_/g, " ") })));
        }
      })
      .catch(() => { /* keep the built-in list */ });
  }, []);
  const allLeaveTypes = formData.scope.leaveTypes.length === 0;

  const toggleScope = (type: "roles" | "leaveTypes", value: string) => {
    setFormData((current) => {
      const list = current.scope[type];
      const next = list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
      return { ...current, scope: { ...current.scope, [type]: next } };
    });
  };

  const [formError, setFormError] = useState<string | null>(null);
  const [formNotice, setFormNotice] = useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormNotice(null);
    // Say what's wrong instead of silently doing nothing.
    if (!formData.delegateId) { setFormError("Choose who will act on your behalf."); return; }
    if (!formData.scope.roles.length) { setFormError("Choose which authority to hand over."); return; }
    if (!formData.startDate || !formData.endDate) { setFormError("Choose a start date and an end date."); return; }
    if (formData.endDate < formData.startDate) { setFormError("The end date can't be before the start date."); return; }
    const today = new Date(); const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    if (formData.startDate < todayKey) { setFormError("The delegation can't start in the past."); return; }
    setFormError(null);
    try {
      await createDelegation({
        delegateId: formData.delegateId,
        delegateName: formData.delegateName,
        delegateEmail: formData.delegateEmail,
        startDate: new Date(formData.startDate).toISOString(),
        endDate: new Date(formData.endDate).toISOString(),
        scope: formData.scope,
        reason: formData.reason || undefined,
      });
      setFormNotice(`Delegated to ${formData.delegateName || "your delegate"} — they've been notified.`);
      onSuccess?.();
    } catch (error) {
      console.error("Failed to create delegation:", error);
      setFormError(error instanceof Error ? error.message : "The delegation could not be created.");
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate>
      {formError && (
        <div role="alert" style={{ marginBottom: 12, padding: "10px 12px", borderRadius: 8, background: "#FEF3F2", color: "#B42318", fontSize: 13, fontWeight: 600 }}>
          {formError}
        </div>
      )}
      {formNotice && (
        <div role="status" style={{ marginBottom: 12, padding: "10px 12px", borderRadius: 8, background: "#ECFDF3", color: "#067647", fontSize: 13, fontWeight: 600 }}>
          {formNotice}
        </div>
      )}
      <h3 style={{ margin: "0 0 16px", fontSize: 17, fontWeight: 600, color: C.ink }}>Create delegation</h3>
      <div style={{ display: "grid", gap: 16 }}>
        <label>
          <span style={labelStyle}>Delegate (acting manager)</span>
          <select value={formData.delegateId} onChange={handleDelegateChange} required style={INPUT}>
            <option value="">Select a delegate...</option>
            {employees.map((emp: any) => (
              <option key={emp._id || emp.id} value={emp._id || emp.id}>
                {emp.firstName} {emp.lastName} ({emp.email})
              </option>
            ))}
          </select>
        </label>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <label>
            <span style={labelStyle}>Start</span>
            <input type="datetime-local" value={formData.startDate} required
              onChange={(e) => setFormData((current) => ({ ...current, startDate: e.target.value }))} style={INPUT} />
          </label>
          <label>
            <span style={labelStyle}>End</span>
            <input type="datetime-local" value={formData.endDate} required
              onChange={(e) => setFormData((current) => ({ ...current, endDate: e.target.value }))} style={INPUT} />
          </label>
        </div>
        <label>
          <span style={labelStyle}>Reason</span>
          <textarea
            rows={3}
            value={formData.reason}
            placeholder="Why are you delegating authority?"
            onChange={(e) => setFormData((current) => ({ ...current, reason: e.target.value }))}
            style={{ ...INPUT, height: "auto", padding: 12, resize: "vertical" }}
          />
        </label>
        <div>
          <span style={labelStyle}>Approvals they can make for you</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            {myDelegableRoles().map((role) => (
              <label key={role} style={{ display: "inline-flex", gap: 6, fontSize: 13, color: C.text, cursor: "pointer" }}>
                <input type="checkbox" checked={formData.scope.roles.includes(role)} onChange={() => toggleScope("roles", role)} />
                {ROLE_LABELS[role] || role.replace(/_/g, " ")}
              </label>
            ))}
          </div>
          {!formData.scope.roles.includes("hr_manager") && myDelegableRoles().includes("hr_manager") && (
            <div style={{ fontSize: 12, color: C.muted, marginTop: 6 }}>Without "HR approvals", they can't approve or reject requests waiting for HR.</div>
          )}
        </div>
        <div>
          <span style={labelStyle}>Leave types</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            <label style={{ display: "inline-flex", gap: 6, fontSize: 13, color: C.text, cursor: "pointer", fontWeight: 600 }}>
              <input
                type="checkbox"
                checked={allLeaveTypes}
                onChange={() => setFormData((current) => ({
                  ...current,
                  // Unticking "All" starts from every type ticked, so nothing is dropped by surprise.
                  scope: { ...current.scope, leaveTypes: allLeaveTypes ? leaveTypeOptions.map((o) => o.type) : [] },
                }))}
              />
              All leave types
            </label>
            {!allLeaveTypes && leaveTypeOptions.map(({ type, name }) => (
              <label key={type} style={{ display: "inline-flex", gap: 6, fontSize: 13, color: C.text, cursor: "pointer" }}>
                <input type="checkbox" checked={formData.scope.leaveTypes.includes(type)} onChange={() => toggleScope("leaveTypes", type)} />
                {name}
              </label>
            ))}
          </div>
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
          <GhostButton type="button" onClick={onCancel} style={{ padding: "8px 16px", fontSize: 14 }}>Cancel</GhostButton>
          <PrimaryButton type="submit" disabled={loading}>{loading ? "Creating..." : "Create delegation"}</PrimaryButton>
        </div>
      </div>
    </form>
  );
};

export default DelegationForm;
