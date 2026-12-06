"use client";

import { UserButton, useUser } from "@clerk/nextjs";
import { useMutation, useQuery } from "convex/react";
import {
  AlertTriangle,
  Award,
  Bell,
  Check,
  Clock,
  Pencil,
  Plus,
  RotateCcw,
  Shield,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { TOOL_CATEGORIES, TOOL_CONDITIONS } from "@convex/schema";
import { formatRelativeActivity } from "@convex/lib/dates";
import { isAuthAndBackendConfigured } from "@/components/Providers";
import {
  convexApi,
  type LoanItem,
  type MemberTool,
  type MyListing,
} from "@/lib/convexApi";

type TabId = "browse" | "my-listings" | "my-requests" | "incoming" | "admin";

function StatusBadge({ status, isOverdue }: { status: string; isOverdue?: boolean }) {
  if (isOverdue && status === "approved") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-medium text-rose-700 ring-1 ring-rose-200">
        <AlertTriangle className="h-3 w-3" />
        Overdue
      </span>
    );
  }
  const styles: Record<string, string> = {
    available: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    on_loan: "bg-amber-50 text-amber-800 ring-amber-200",
    pending: "bg-sky-50 text-sky-700 ring-sky-200",
    approved: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    declined: "bg-slate-100 text-slate-600 ring-slate-200",
    returned: "bg-teal-50 text-teal-800 ring-teal-200",
  };
  const labels: Record<string, string> = {
    available: "Available",
    on_loan: "On Loan",
    pending: "Pending",
    approved: "Approved",
    declined: "Declined",
    returned: "Returned",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${
        styles[status] ?? "bg-slate-100 text-slate-700 ring-slate-200"
      }`}
    >
      {labels[status] ?? status}
    </span>
  );
}

function AutomationActivityPill({ loan }: { loan: LoanItem }) {
  if (!loan.lastAutomationEvent) return null;
  const label = formatRelativeActivity(
    loan.lastAutomationEvent.summary,
    loan.lastAutomationEvent.sentAt
  );
  return (
    <div className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-slate-100 px-2.5 py-1 text-xs text-slate-600">
      <Bell className="h-3.5 w-3.5 text-teal-700" />
      <span>{label}</span>
    </div>
  );
}

function ConnectedDashboard() {
  const { isLoaded, isSignedIn } = useUser();
  const syncCurrentUser = useMutation(convexApi.users.syncCurrentUser);
  const currentUser = useQuery(convexApi.users.getCurrentUser, {});

  const [synced, setSynced] = useState(false);
  const [activeTab, setActiveTab] = useState<TabId>("browse");
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  // Borrow modal state
  const [borrowTarget, setBorrowTarget] = useState<MemberTool | null>(null);
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(() => {
    const d = new Date(Date.now() + 3 * 86_400_000);
    return d.toISOString().slice(0, 10);
  });

  // Create / edit listing form state
  const [editingListing, setEditingListing] = useState<MyListing | null>(null);
  const [toolName, setToolName] = useState("");
  const [toolCategory, setToolCategory] = useState<string>(TOOL_CATEGORIES[0]);
  const [toolCondition, setToolCondition] = useState<string>(TOOL_CONDITIONS[1]);
  const [toolDescription, setToolDescription] = useState("");

  useEffect(() => {
    if (isLoaded && isSignedIn && !synced) {
      syncCurrentUser({})
        .then(() => setSynced(true))
        .catch((err) => setBannerError(err instanceof Error ? err.message : "Sync failed"));
    }
  }, [isLoaded, isSignedIn, synced, syncCurrentUser]);

  const isReady = Boolean(currentUser);
  const isAdmin = currentUser?.role === "admin";

  const allTools = useQuery(
    convexApi.tools.listAllForMembers,
    isReady ? { category: selectedCategory === "All" ? undefined : selectedCategory } : "skip"
  );
  const myListings = useQuery(convexApi.tools.listMyListings, isReady ? {} : "skip");
  const myRequests = useQuery(convexApi.loans.listMyRequests, isReady ? {} : "skip");
  const incomingRequests = useQuery(
    convexApi.loans.listIncomingRequests,
    isReady ? {} : "skip"
  );
  const adminLoans = useQuery(
    convexApi.loans.listAllLoansForAdmin,
    isReady && isAdmin ? {} : "skip"
  );
  const adminUsers = useQuery(
    convexApi.users.listUsersForAdmin,
    isReady && isAdmin ? {} : "skip"
  );

  const createTool = useMutation(convexApi.tools.createTool);
  const updateTool = useMutation(convexApi.tools.updateTool);
  const deleteTool = useMutation(convexApi.tools.deleteTool);
  const requestBorrow = useMutation(convexApi.loans.requestBorrow);
  const approveRequest = useMutation(convexApi.loans.approveRequest);
  const declineRequest = useMutation(convexApi.loans.declineRequest);
  const markReturned = useMutation(convexApi.loans.markReturned);
  const setTrustedLender = useMutation(convexApi.users.setTrustedLender);

  const pendingIncomingCount = useMemo(
    () => (incomingRequests ?? []).filter((r) => r.status === "pending").length,
    [incomingRequests]
  );

  function notifySuccess(msg: string) {
    setBannerError(null);
    setBannerSuccess(msg);
  }

  function notifyError(err: unknown) {
    setBannerSuccess(null);
    setBannerError(err instanceof Error ? err.message : "Something went wrong.");
  }

  function resetListingForm() {
    setEditingListing(null);
    setToolName("");
    setToolCategory(TOOL_CATEGORIES[0]);
    setToolCondition(TOOL_CONDITIONS[1]);
    setToolDescription("");
  }

  function startEditing(item: MyListing) {
    setEditingListing(item);
    setToolName(item.name);
    setToolCategory(item.category);
    setToolCondition(item.condition);
    setToolDescription(item.description);
  }

  async function handleSaveListing(e: FormEvent) {
    e.preventDefault();
    try {
      if (editingListing) {
        await updateTool({
          toolId: editingListing.id,
          name: toolName,
          category: toolCategory,
          condition: toolCondition,
          description: toolDescription,
        });
        notifySuccess(`Updated "${toolName}".`);
      } else {
        await createTool({
          name: toolName,
          category: toolCategory,
          condition: toolCondition,
          description: toolDescription,
        });
        notifySuccess(`Listed "${toolName}" on LendLoop.`);
      }
      resetListingForm();
    } catch (err) {
      notifyError(err);
    }
  }

  async function handleDeleteTool(toolId: string, name: string) {
    try {
      await deleteTool({ toolId });
      notifySuccess(`Removed "${name}".`);
    } catch (err) {
      notifyError(err);
    }
  }

  async function handleSubmitBorrow(e: FormEvent) {
    e.preventDefault();
    if (!borrowTarget) return;
    try {
      await requestBorrow({
        toolId: borrowTarget.id,
        startDate,
        endDate,
      });
      notifySuccess(`Requested "${borrowTarget.name}" (${startDate} to ${endDate}).`);
      setBorrowTarget(null);
      setActiveTab("my-requests");
    } catch (err) {
      notifyError(err);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <Link href="/" className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-white">
                <Wrench className="h-4 w-4" />
              </span>
              <span className="text-lg font-bold tracking-tight text-slate-900">
                LendLoop
              </span>
            </Link>
            {currentUser?.role === "admin" && (
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-900 px-2.5 py-0.5 text-xs font-medium text-white">
                <Shield className="h-3 w-3" />
                Admin
              </span>
            )}
            {currentUser?.isTrustedLender && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200">
                <Award className="h-3 w-3" />
                Trusted Lender
              </span>
            )}
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden text-sm text-slate-600 sm:inline">
              {currentUser?.displayName ?? "Syncing profile..."}
            </span>
            <UserButton />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">
        <nav className="flex flex-wrap gap-2 border-b border-slate-200 pb-4">
          {(
            [
              { id: "browse", label: "All Tools" },
              { id: "my-listings", label: `My Listings (${myListings?.length ?? 0})` },
              { id: "my-requests", label: `My Requests (${myRequests?.length ?? 0})` },
              {
                id: "incoming",
                label: `Incoming Requests${pendingIncomingCount > 0 ? ` (${pendingIncomingCount})` : ""}`,
              },
              ...(isAdmin ? [{ id: "admin" as const, label: "Admin" }] : []),
            ] as Array<{ id: TabId; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`cursor-pointer rounded-lg px-3.5 py-2 text-sm font-medium transition ${
                activeTab === tab.id
                  ? "bg-teal-700 text-white"
                  : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        {bannerError && (
          <div className="mt-4 flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <span>{bannerError}</span>
            <button
              type="button"
              onClick={() => setBannerError(null)}
              className="cursor-pointer text-rose-600 hover:text-rose-800"
              aria-label="Dismiss error"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {bannerSuccess && (
          <div className="mt-4 flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            <span>{bannerSuccess}</span>
            <button
              type="button"
              onClick={() => setBannerSuccess(null)}
              className="cursor-pointer text-emerald-700 hover:text-emerald-900"
              aria-label="Dismiss message"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* TAB 1: ALL TOOLS */}
        {activeTab === "browse" && (
          <section className="mt-6">
            <div className="mb-5 flex flex-wrap items-center gap-2">
              {["All", ...TOOL_CATEGORIES].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition ${
                    selectedCategory === cat
                      ? "bg-slate-900 text-white"
                      : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {allTools === undefined ? (
              <p className="text-sm text-slate-500">Loading neighborhood tools...</p>
            ) : allTools.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-600">
                No tools found in this category yet.
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {allTools.map((tool) => (
                  <article
                    key={tool.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-2xs"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-medium text-teal-800">
                          {tool.category}
                        </span>
                        <StatusBadge status={tool.status} />
                      </div>
                      <h3 className="mt-3 text-base font-semibold text-slate-900">
                        {tool.name}
                      </h3>
                      <p className="mt-1 text-xs font-medium text-slate-500">
                        Condition: {tool.condition}
                      </p>
                      <p className="mt-2 text-sm text-slate-600">{tool.description}</p>
                    </div>

                    <div className="mt-4 border-t border-slate-100 pt-3">
                      <div className="flex items-center justify-between text-xs text-slate-500">
                        <span className="flex items-center gap-1.5">
                          Lender: <strong className="text-slate-700">{tool.ownerDisplayName}</strong>
                          {tool.ownerIsTrustedLender && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-amber-50 px-1.5 py-0.5 font-medium text-amber-800">
                              <Award className="h-3 w-3" />
                              Trusted
                            </span>
                          )}
                        </span>
                      </div>

                      <div className="mt-3 flex items-center gap-2">
                        {!tool.isMine && (
                          <button
                            type="button"
                            onClick={() => setBorrowTarget(tool)}
                            className="flex-1 cursor-pointer rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white transition hover:bg-teal-800"
                          >
                            Request to Borrow
                          </button>
                        )}
                        {tool.isMine && (
                          <span className="text-xs font-medium text-slate-400">
                            Your listing
                          </span>
                        )}
                        {isAdmin && !tool.isMine && (
                          <button
                            type="button"
                            onClick={() => handleDeleteTool(tool.id, tool.name)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-2 text-xs font-medium text-rose-700 hover:bg-rose-100"
                            title="Admin remove listing"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Remove
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 2: MY LISTINGS */}
        {activeTab === "my-listings" && (
          <section className="mt-6 grid gap-6 lg:grid-cols-5">
            <form
              onSubmit={handleSaveListing}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs lg:col-span-2"
            >
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <Plus className="h-4 w-4 text-teal-700" />
                {editingListing ? "Edit Listing" : "List a Tool"}
              </h2>

              <div className="mt-4 space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Tool Name
                  </label>
                  <input
                    required
                    minLength={2}
                    maxLength={80}
                    value={toolName}
                    onChange={(e) => setToolName(e.target.value)}
                    placeholder="e.g., Cordless 18V Impact Drill"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Category
                    </label>
                    <select
                      value={toolCategory}
                      onChange={(e) => setToolCategory(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    >
                      {TOOL_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Condition
                    </label>
                    <select
                      value={toolCondition}
                      onChange={(e) => setToolCondition(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    >
                      {TOOL_CONDITIONS.map((cond) => (
                        <option key={cond} value={cond}>
                          {cond}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Short Description
                  </label>
                  <textarea
                    required
                    minLength={4}
                    maxLength={400}
                    rows={3}
                    value={toolDescription}
                    onChange={(e) => setToolDescription(e.target.value)}
                    placeholder="Includes 2 batteries, charger, and masonry bit set."
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>

                <div className="flex gap-2 pt-1">
                  <button
                    type="submit"
                    className="flex-1 cursor-pointer rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
                  >
                    {editingListing ? "Save Changes" : "Publish Tool"}
                  </button>
                  {editingListing && (
                    <button
                      type="button"
                      onClick={resetListingForm}
                      className="cursor-pointer rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-100"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            </form>

            <div className="space-y-3 lg:col-span-3">
              {(myListings ?? []).length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
                  You haven&apos;t listed any tools yet.
                </div>
              ) : (
                (myListings ?? []).map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs"
                  >
                    <div className="max-w-md">
                      <div className="flex items-center gap-2">
                        <span className="rounded-full bg-teal-50 px-2 py-0.5 text-xs font-medium text-teal-800">
                          {item.category}
                        </span>
                        <StatusBadge status={item.status} />
                        <span className="text-xs text-slate-500">{item.condition}</span>
                      </div>
                      <h3 className="mt-2 font-semibold text-slate-900">{item.name}</h3>
                      <p className="mt-1 text-sm text-slate-600">{item.description}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => startEditing(item)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteTool(item.id, item.name)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        )}

        {/* TAB 3: MY REQUESTS */}
        {activeTab === "my-requests" && (
          <section className="mt-6 space-y-3">
            {(myRequests ?? []).length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
                No borrow requests yet. Browse available tools to request one.
              </div>
            ) : (
              (myRequests ?? []).map((loan) => (
                <div
                  key={loan.id}
                  className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-slate-900">{loan.toolName}</h3>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Lender: {loan.ownerDisplayName} · {loan.startDate} to {loan.endDate}
                      </p>
                    </div>
                    <StatusBadge status={loan.status} isOverdue={loan.isOverdue} />
                  </div>
                  <AutomationActivityPill loan={loan} />
                </div>
              ))
            )}
          </section>
        )}

        {/* TAB 4: INCOMING REQUESTS */}
        {activeTab === "incoming" && (
          <section className="mt-6 space-y-3">
            {(incomingRequests ?? []).length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
                No incoming requests on your listings yet.
              </div>
            ) : (
              (incomingRequests ?? []).map((loan) => (
                <div
                  key={loan.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-semibold text-slate-900">{loan.toolName}</h3>
                      <StatusBadge status={loan.status} isOverdue={loan.isOverdue} />
                    </div>
                    <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-600">
                      <Clock className="h-3.5 w-3.5 text-slate-400" />
                      Requested by <strong>{loan.borrowerDisplayName}</strong> for{" "}
                      {loan.startDate} to {loan.endDate}
                    </p>
                    <AutomationActivityPill loan={loan} />
                  </div>

                  <div className="flex items-center gap-2">
                    {loan.status === "pending" && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            approveRequest({ loanId: loan.id })
                              .then(() => notifySuccess(`Approved request for "${loan.toolName}".`))
                              .catch(notifyError)
                          }
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            declineRequest({ loanId: loan.id })
                              .then(() => notifySuccess(`Declined request for "${loan.toolName}".`))
                              .catch(notifyError)
                          }
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <X className="h-3.5 w-3.5" />
                          Decline
                        </button>
                      </>
                    )}
                    {loan.status === "approved" && (
                      <button
                        type="button"
                        onClick={() =>
                          markReturned({ loanId: loan.id })
                            .then(() => notifySuccess(`Marked "${loan.toolName}" returned.`))
                            .catch(notifyError)
                        }
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Mark Returned
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </section>
        )}

        {/* TAB 5: ADMIN PANEL */}
        {activeTab === "admin" && isAdmin && (
          <section className="mt-6 grid gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
              <h2 className="text-base font-semibold text-slate-900">
                Neighbors &amp; Trusted Lenders
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Server-enforced admin control (verified inside Convex mutations).
              </p>
              <div className="mt-4 divide-y divide-slate-100">
                {(adminUsers ?? []).map((u) => (
                  <div
                    key={u.id}
                    className="flex items-center justify-between py-3 text-sm"
                  >
                    <div>
                      <span className="font-medium text-slate-900">{u.displayName}</span>
                      <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">
                        {u.role}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setTrustedLender({
                          targetUserId: u.id,
                          isTrustedLender: !u.isTrustedLender,
                        })
                          .then(() =>
                            notifySuccess(
                              `${u.displayName} ${
                                !u.isTrustedLender ? "marked" : "unmarked"
                              } as Trusted Lender.`
                            )
                          )
                          .catch(notifyError)
                      }
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium ${
                        u.isTrustedLender
                          ? "bg-amber-100 text-amber-900 hover:bg-amber-200"
                          : "border border-slate-300 text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      <Award className="h-3.5 w-3.5" />
                      {u.isTrustedLender ? "Trusted Lender" : "Mark Trusted"}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
              <h2 className="text-base font-semibold text-slate-900">
                All Loans ({adminLoans?.length ?? 0})
              </h2>
              <div className="mt-4 space-y-3">
                {(adminLoans ?? []).length === 0 ? (
                  <p className="text-sm text-slate-500">No loans recorded yet.</p>
                ) : (
                  (adminLoans ?? []).map((loan) => (
                    <div
                      key={loan.id}
                      className="rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <strong className="text-slate-900">{loan.toolName}</strong>
                        <StatusBadge status={loan.status} isOverdue={loan.isOverdue} />
                      </div>
                      <p className="mt-1 text-slate-600">
                        {loan.borrowerDisplayName} ← {loan.ownerDisplayName} ({loan.startDate}{" "}
                        to {loan.endDate})
                      </p>
                      <AutomationActivityPill loan={loan} />
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>
        )}
      </main>

      {/* BORROW REQUEST MODAL */}
      {borrowTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={handleSubmitBorrow}
            className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                Request to Borrow
              </h3>
              <button
                type="button"
                onClick={() => setBorrowTarget(null)}
                className="cursor-pointer text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-sm text-slate-600">
              {borrowTarget.name} ({borrowTarget.condition})
            </p>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Start Date
                </label>
                <input
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Return Date
                </label>
                <input
                  type="date"
                  required
                  min={startDate}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBorrowTarget(null)}
                className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="cursor-pointer rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
              >
                Send Request
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export function LendLoopDashboard() {
  if (!isAuthAndBackendConfigured) {
    return (
      <main className="mx-auto max-w-2xl px-6 py-16">
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
          <h1 className="text-base font-semibold">Environment Setup Required</h1>
          <p className="mt-2">
            Add <code>NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY</code>,{" "}
            <code>CLERK_SECRET_KEY</code>, and <code>NEXT_PUBLIC_CONVEX_URL</code> in{" "}
            <code>.env.local</code>, then run <code>npx convex dev</code>.
          </p>
          <Link
            href="/"
            className="mt-4 inline-block font-medium text-teal-800 underline"
          >
            Back to public board
          </Link>
        </div>
      </main>
    );
  }
  return <ConnectedDashboard />;
}
