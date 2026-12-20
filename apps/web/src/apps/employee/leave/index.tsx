import { uploadLeaveFile } from "../../../shared/components/LeaveAttachments";
import React, { useEffect, useMemo, useState } from "react";
import { Helmet } from "react-helmet-async";
import { Calendar, CheckCircle2, Clock, Hourglass } from "lucide-react";
import SharedLayout from "../SharedLayout";
import { C } from "../../../shared/utils/employee";
import LeaveBalanceGrid from "./LeaveBalanceGrid";
import LeaveRequestForm from "./LeaveRequestForm";
import LeaveRequestHistory from "./LeaveRequestHistory";
import LeaveRequestDetail from "./LeaveRequestDetail";
import { statChip, numStyle, heroStyle } from "./leaveStyles";
import { PageHero } from "../src/components/PerformanceUI";
import { Toast } from "./leaveUiHelpers";
import CoveringLeaveRequests from "./CoveringLeaveRequests";
import type { LeaveBalanceMap, LeaveFormData, LeavePolicy, LeaveRequest } from "./types";
import {
  isInProgressLeave,
  leaveApiMessage,
  mapLeaveRequest,
  unwrapLeaveRows,
} from "../../../shared/utils/LeaveUtils";

const API_URL = import.meta.env.VITE_API_URL || "https://employee-evaluation-kago-e63baae4d822.herokuapp.com/api/v1";

const PageSkeleton: React.FC<{ embedded?: boolean }> = ({ embedded }) => {
  const inner = (
    <div style={{ maxWidth: 1100, margin: "0 auto" }}>
      <div style={{ ...heroStyle, minHeight: 140, opacity: 0.7 }} />
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1.1fr)", gap: 24 }}>
        <div style={{ height: 320, borderRadius: 22, background: C.line }} />
        <div style={{ height: 420, borderRadius: 22, background: C.line }} />
      </div>
    </div>
  );
  return embedded ? inner : <SharedLayout>{inner}</SharedLayout>;
};

const EmployeeLeavePage: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const [employee, setEmployee] = useState<any>(null);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [availableLeaveTypes, setAvailableLeaveTypes] = useState<LeavePolicy[]>([]);
  const [leaveBalance, setLeaveBalance] = useState<LeaveBalanceMap>({});

  const [formData, setFormData] = useState<LeaveFormData>({
    leaveType: "",
    startDate: "",
    endDate: "",
    days: 1,
    reason: "",
    dayPart: "full",
    startDayPart: "full",
    endDayPart: "full",
  });

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  // Documents chosen on the form; uploaded right after the request is created.
  const [files, setFiles] = useState<File[]>([]);
  const [message, setMessage] = useState<{ text: string; type: "success" | "error" } | null>(null);
  const [selectedRequest, setSelectedRequest] = useState<LeaveRequest | null>(null);

  // Working days (Mon–Fri) with half days. The server makes the final count and
  // also skips public holidays, so this is a preview.
  useEffect(() => {
    if (!formData.startDate || !formData.endDate) return;
    const start = new Date(`${formData.startDate}T00:00:00Z`);
    const end = new Date(`${formData.endDate}T00:00:00Z`);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) {
      setFormData(prev => ({ ...prev, days: 0 }));
      return;
    }
    const isWeekday = (d: Date) => d.getUTCDay() !== 0 && d.getUTCDay() !== 6;
    let days = 0;
    for (let t = start.getTime(); t <= end.getTime(); t += 86400000) if (isWeekday(new Date(t))) days++;
    if (start.getTime() === end.getTime()) {
      if (days && formData.dayPart !== "full") days = 0.5;
    } else {
      if (formData.startDayPart === "afternoon" && isWeekday(start)) days -= 0.5;
      if (formData.endDayPart === "morning" && isWeekday(end)) days -= 0.5;
    }
    setFormData(prev => ({ ...prev, days: Math.max(0, days) }));
  }, [formData.startDate, formData.endDate, formData.dayPart, formData.startDayPart, formData.endDayPart]);

  // Switching to a leave type without half days resets the half-day choices.
  useEffect(() => {
    const selected = availableLeaveTypes.find(t => t.type === formData.leaveType);
    if (selected && selected.allowHalfDays === false) {
      setFormData(prev => (prev.dayPart === "full" && prev.startDayPart === "full" && prev.endDayPart === "full")
        ? prev
        : { ...prev, dayPart: "full", startDayPart: "full", endDayPart: "full" });
    }
  }, [formData.leaveType, availableLeaveTypes]);

  const fetchAvailableLeaveTypes = async (token: string) => {
    try {
      const response = await fetch(`${API_URL}/leave/types`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();

      if (data.success && data.data) {
        const policies = data.data;
        const leaveTypes: LeavePolicy[] = policies.map((policy: any) => {
          let label = "";
          let total = 0;
          let color: string = C.primary;

          switch (policy.type) {
            case "annual":
              label = "Annual Leave";
              total = policy.entitlementDays || 15;
              color = C.primary;
              break;
            case "sick":
              label = "Sick Leave";
              total = policy.entitlementDays || 30;
              color = C.green;
              break;
            case "family":
              label = "Family Responsibility Leave";
              total = policy.entitlementDays || 3;
              color = C.blue;
              break;
            case "maternity":
              label = "Maternity Leave";
              total = policy.entitlementDays || 88;
              color = C.purple;
              break;
            case "parental":
              label = "Parental Leave";
              total = policy.entitlementDays || 10;
              color = C.ok;
              break;
            default:
              label = policy.name || policy.type;
              total = policy.entitlementDays || 5;
              color = policy.color || C.primary;
          }

          // Half days: as the company's policy says; maternity/parental never allow them.
          const allowHalfDays = typeof policy.allowHalfDays === "boolean"
            ? policy.allowHalfDays
            : !["maternity", "parental", "adoption"].includes(policy.type);
          return {
            type: policy.type, label, total, color, allowHalfDays,
            // When a sick note / supporting document is needed (from Organisation settings ▸ Leave).
            requiresDocument: !!policy.requiresDocument,
            documentAfterDays: Number(policy.documentAfterDays) || 0,
            documentDescription: policy.documentDescription || "",
          };
        });

        setAvailableLeaveTypes(leaveTypes);
        if (leaveTypes[0]?.type) {
          setFormData(prev => prev.leaveType ? prev : { ...prev, leaveType: leaveTypes[0].type });
        }

        const newBalance: LeaveBalanceMap = {};
        leaveTypes.forEach(type => {
          newBalance[type.type] = { used: 0, total: type.total || 0, remaining: type.total || 0 };
        });
        setLeaveBalance(newBalance);
        return leaveTypes;
      }
    } catch (error) {
      console.error("Error fetching leave types:", error);
    }
    return [];
  };

  const fetchLeaveRequestsInternal = async (employeeId: string, token: string): Promise<LeaveRequest[]> => {
    try {
      const response = await fetch(`${API_URL}/leave/requests`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();

      // Managers and owners reuse this page as "My Leave"; the API may return
      // their team's requests too, so keep only rows that belong to this employee.
      const ownerOf = (row: any): string | undefined => {
        const ref = row?.employee_id ?? row?.employeeId ?? row?.employee;
        return ref && typeof ref === "object" ? ref._id ?? ref.id : ref;
      };
      return unwrapLeaveRows(data)
        .filter((row: any) => {
          const owner = ownerOf(row);
          return !owner || !employeeId || String(owner) === String(employeeId);
        })
        .map(mapLeaveRequest);
    } catch (error) {
      console.error("Error fetching leave requests:", error);
      return [];
    }
  };

  const fetchLeaveBalance = async (token: string) => {
    try {
      const response = await fetch(`${API_URL}/leave/balance`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      if (data.success && data.data) {
        setLeaveBalance(data.data);
        return data.data;
      }
    } catch (error) {
      console.error("Error fetching leave balance:", error);
    }
    return null;
  };

  const fetchLeaveRequests = async (employeeId: string, token: string) => {
    const mappedRequests = await fetchLeaveRequestsInternal(employeeId, token);
    setLeaveRequests(mappedRequests);
    await fetchLeaveBalance(token);
  };

  useEffect(() => {
    const fetchData = async () => {
      try {
        const userStr = localStorage.getItem("user");
        const token = localStorage.getItem("token");

        if (!userStr || !token) {
          window.location.href = "/login";
          return;
        }

        const userData = JSON.parse(userStr);

        const leaveTypesData = await fetchAvailableLeaveTypes(token);
        let foundEmployee: any = null;

        if (userData._id) {
          try {
            const empResponse = await fetch(`${API_URL}/employees?userId=${userData._id}`, {
              headers: { Authorization: `Bearer ${token}` },
            });
            const empData = await empResponse.json();
            if (empData.success && empData.data?.length > 0) {
              foundEmployee = empData.data[0];
            }
          } catch (err) {
            console.warn("Failed to fetch employee by userId:", err);
          }
        }

        if (!foundEmployee && userData.email) {
          try {
            const allEmps = await fetch(`${API_URL}/employees`, {
              headers: { Authorization: `Bearer ${token}` },
            });
            const allData = await allEmps.json();
            if (allData.success && allData.data) {
              foundEmployee = allData.data.find((emp: any) => emp.email === userData.email);
            }
          } catch (err) {
            console.warn("Failed to fetch employees for matching:", err);
          }
        }

        if (foundEmployee) {
          setEmployee(foundEmployee);
          const requests = await fetchLeaveRequestsInternal(foundEmployee._id, token);
          setLeaveRequests(requests);

          const serverBalance = await fetchLeaveBalance(token);

          if (!serverBalance && leaveTypesData.length > 0) {
            const updatedBalance: LeaveBalanceMap = {};
            leaveTypesData.forEach((type: LeavePolicy) => {
              updatedBalance[type.type] = { used: 0, total: type.total || 0, remaining: type.total || 0 };
            });
            requests.forEach((request: LeaveRequest) => {
              if (request.status === "approved" || isInProgressLeave(request.status)) {
                const type = request.leave_type;
                if (updatedBalance[type]) {
                  updatedBalance[type].used += request.total_days;
                  updatedBalance[type].remaining -= request.total_days;
                }
              }
            });
            setLeaveBalance(updatedBalance);
          }
        } else {
          setMessage({
            text: "Employee record not found. Please contact administrator.",
            type: "error",
          });
        }
      } catch (error) {
        console.error("Error fetching data:", error);
        setMessage({ text: "Failed to load employee data. Please try again.", type: "error" });
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, []);

  useEffect(() => {
    if (!message) return;
    const t = window.setTimeout(() => setMessage(null), 3500);
    return () => window.clearTimeout(t);
  }, [message]);

  const stats = useMemo(() => {
    const pending = leaveRequests.filter(r => isInProgressLeave(r.status)).length;
    const approved = leaveRequests.filter(r => r.status === "approved").length;
    const daysRemaining = Object.values(leaveBalance).reduce((sum, b) => sum + (b?.remaining ?? 0), 0);
    return { pending, approved, daysRemaining };
  }, [leaveRequests, leaveBalance]);

  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
  ) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const setFormField = (name: keyof LeaveFormData, value: string) => {
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setMessage(null);

    try {
      const token = localStorage.getItem("token");

      if (!token) {
        setMessage({ text: "Session expired. Please log in again.", type: "error" });
        setTimeout(() => { window.location.href = "/login"; }, 2000);
        return;
      }

      if (!employee) {
        setMessage({ text: "Employee record not found. Please contact administrator.", type: "error" });
        return;
      }

      if (!formData.leaveType) {
        setMessage({ text: "Please select a leave type", type: "error" });
        return;
      }

      if (!formData.startDate || !formData.endDate) {
        setMessage({ text: "Please select start and end dates", type: "error" });
        return;
      }

      if (!formData.reason.trim()) {
        setMessage({ text: "Please add a reason for this request", type: "error" });
        return;
      }

      if (formData.endDate < formData.startDate) {
        setMessage({ text: "The end date must be on or after the start date.", type: "error" });
        return;
      }

      if (formData.days <= 0) {
        setMessage({ text: "Those dates fall on a weekend — choose at least one working day.", type: "error" });
        return;
      }

      const singleDay = formData.startDate === formData.endDate;

      const response = await fetch(`${API_URL}/leave`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          leave_type: formData.leaveType,
          start_date: formData.startDate,
          end_date: formData.endDate,
          total_days: formData.days, // the server recounts (working days, public holidays, half days)
          reason: formData.reason,
          ...(singleDay
            ? { day_part: formData.dayPart }
            : { start_day_part: formData.startDayPart, end_day_part: formData.endDayPart }),
        }),
      });

      // Server errors aren't always JSON; don't report them as a network failure.
      const data = await response.json().catch(() => ({
        success: false,
        message: `Request failed (${response.status}). Please try again.`,
      }));

      if (response.ok && data.success !== false) {
        const savedDays = Number(data?.data?.total_days ?? data?.data?.totalDays ?? formData.days);
        const dayText = `${savedDays} day${savedDays === 1 ? "" : "s"}`;
        // Attach the chosen documents to the new request.
        const newId = data?.data?._id || data?.data?.id;
        const failed: string[] = [];
        if (newId) {
          for (const f of files) {
            try { await uploadLeaveFile(String(newId), f); } catch (err: any) { failed.push(err.message); }
          }
        } else if (files.length) {
          failed.push("Your documents couldn't be attached — open the request below and add them.");
        }
        setFiles([]);
        const attached = files.length - failed.length;
        const docText = attached > 0 ? ` ${attached} document${attached === 1 ? "" : "s"} attached.` : "";
        setMessage({
          text: failed.length
            ? `Leave request submitted for ${dayText}, but ${failed.length} document${failed.length === 1 ? "" : "s"} couldn't be attached: ${failed.join(" ")} Open the request below to try again.`
            : data?.warning
              ? `Leave request submitted for ${dayText}.${docText} ${data.warning}`
              : `Leave request submitted for ${dayText}.${docText} Your manager will review it first.`,
          type: failed.length ? "error" : "success",
        });
        setFormData({
          leaveType: availableLeaveTypes[0]?.type || "",
          startDate: "",
          endDate: "",
          days: 1,
          reason: "",
          dayPart: "full",
          startDayPart: "full",
          endDayPart: "full",
        });
        await fetchLeaveRequests(employee._id, token);
      } else {
        setMessage({ text: leaveApiMessage(data, "Failed to submit request"), type: "error" });
      }
    } catch (error) {
      console.error("Error submitting leave request:", error);
      setMessage({ text: "Couldn't connect. Please check your internet and try again.", type: "error" });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <PageSkeleton embedded={embedded} />;

  const content = (
    <>
      <Helmet>
        <title>Leave Management | Kago HC</title>
        <meta name="description" content="Employee leave management" />
      </Helmet>

      {message && <Toast message={message.text} type={message.type} />}
      {selectedRequest && (
        <LeaveRequestDetail
          request={selectedRequest}
          rule={availableLeaveTypes.find(t => t.type === selectedRequest.leave_type)}
          onClose={() => setSelectedRequest(null)}
          onAttachmentsChanged={(attachments) => {
            setLeaveRequests(list => list.map(r => (r._id === selectedRequest._id ? { ...r, attachments } : r)));
          }}
        />
      )}

      <div style={{ maxWidth: 1100, margin: "0 auto" }}>
        <PageHero
          icon={<Calendar size={24} color="#fff" />}
          title="Leave Management"
          subtitle="View your leave balance, submit new requests, and track approval status."
          badge={{ value: stats.daysRemaining, label: "days left" }}
        />
        <div style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
          gap: 12,
          marginBottom: 24,
        }}>
            <div style={statChip}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                <Hourglass size={15} color={C.amber} />
                <span style={{ fontSize: 12, fontWeight: 600, color: C.muted }}>Pending</span>
              </div>
              <div style={numStyle}>{stats.pending}</div>
            </div>
            <div style={statChip}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                <CheckCircle2 size={15} color={C.ok} />
                <span style={{ fontSize: 12, fontWeight: 600, color: C.muted }}>Approved</span>
              </div>
              <div style={numStyle}>{stats.approved}</div>
            </div>
            <div style={statChip}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                <Clock size={15} color={C.primary} />
                <span style={{ fontSize: 12, fontWeight: 600, color: C.muted }}>Days remaining</span>
              </div>
              <div style={numStyle}>{stats.daysRemaining}</div>
            </div>
        </div>

        <div
          className="leave-page-grid"
          style={{
            display: "grid",
            gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1.1fr)",
            gap: 24,
            alignItems: "start",
            marginBottom: 24,
          }}
        >
          <LeaveBalanceGrid
            types={availableLeaveTypes}
            balance={leaveBalance}
          />
          <LeaveRequestForm
            formData={formData}
            availableLeaveTypes={availableLeaveTypes}
            submitting={submitting}
            onChange={handleInputChange}
            onSubmit={handleSubmit}
            onSetField={setFormField}
            files={files}
            onFilesChange={setFiles}
          />
        </div>

        <LeaveRequestHistory
          requests={leaveRequests}
          onSelect={setSelectedRequest}
        />
      </div>

      {/* Only shows while someone has delegated their leave approvals to this person. */}
      <CoveringLeaveRequests />

      <style>{`
        @media (max-width: 900px) {
          .leave-page-grid {
            grid-template-columns: 1fr !important;
          }
        }
      `}</style>
    </>
  );

  return embedded ? content : <SharedLayout>{content}</SharedLayout>;
};

export default EmployeeLeavePage;
