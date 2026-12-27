import { useEffect, useState, type ReactNode } from "react";
import type { GlinkRequestStatusFilter } from "../core/types.js";
import {
  useGlink,
  useGlinkAccount,
  useGlinkRequests,
  useGlinkStatus,
} from "./context.js";
import { GlinkDesktopAuthPanel } from "./GlinkDesktopAuthPanel.js";
import {
  GlinkReportDialog,
  type GlinkReportDialogProps,
} from "./GlinkReportDialog.js";
import { GlinkThreadView } from "./GlinkThreadView.js";
import { RotateCcwIcon } from "./icons.js";
import { RequestList } from "./RequestList.js";
import { cn } from "./utils.js";

export interface GlinkMyReportsProps extends Omit<
  GlinkReportDialogProps,
  "open" | "onOpenChange" | "onSubmitted"
> {
  showHeader?: boolean;
  showReportButton?: boolean;
  requestsHelpText?: ReactNode;
  onOpenReport?: (category?: string) => void;
  extraContent?: ReactNode;
  footer?: ReactNode;
}

export function GlinkMyReports({
  className,
  theme,
  showHeader = true,
  showReportButton = true,
  requestsHelpText,
  onOpenReport,
  extraContent,
  footer,
  ...dialog
}: GlinkMyReportsProps) {
  const { store, theme: providerTheme, autoFetch, desktopMode } = useGlink();
  const {
    status,
    refresh: refreshStatus,
    loading: checking,
    error: statusError,
  } = useGlinkStatus();
  const { needsDesktopAuth, glinkAccount, reportingEmail } = useGlinkAccount();
  const { requests, loaded, loading, error, nextCursor, refresh } =
    useGlinkRequests();
  const [filter, setFilter] = useState<GlinkRequestStatusFilter>("all");
  const [selected, setSelected] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const auth =
    desktopMode &&
    (needsDesktopAuth ||
      (status && !status.emailVerified && !glinkAccount) ||
      error?.code === "EMAIL_NOT_VERIFIED" ||
      error?.code === "EMAIL_PROOF_EXPIRED");

  useEffect(() => {
    if (!status && !autoFetch && !checking && !statusError && !auth)
      void refreshStatus().catch(() => {});
  }, [autoFetch, checking, status, statusError, auth, refreshStatus]);

  useEffect(() => {
    if (status?.enabled && !auth && !loaded && !loading && !error)
      void refresh().catch(() => {});
  }, [status, auth, loaded, loading, error, refresh]);

  // Filters belong to this view. The Bell always sees the full shared list.
  const visible = requests.filter(
    (item) => filter === "all" || item.closed === (filter === "closed"),
  );
  const failure = error ?? (!status && statusError);
  const empty =
    loaded && !loading && !failure && !visible.length && !nextCursor;
  const reportButton = showReportButton && (
    <button
      type="button"
      className="glink-btn glink-btn-primary glink-btn-xs"
      onClick={() =>
        onOpenReport ? onOpenReport(dialog.defaultCategory) : setOpen(true)
      }
    >
      + Report
    </button>
  );

  return (
    <section
      className={cn("glink-my-reports", className)}
      data-glink-theme={theme ?? providerTheme}
      aria-label="My reports"
    >
      {showHeader && <h2 className="glink-dialog-title">My reports</h2>}
      {auth ? (
        <GlinkDesktopAuthPanel initialEmail={reportingEmail ?? ""} />
      ) : selected ? (
        <GlinkThreadView
          requestId={selected}
          onBack={() => setSelected(null)}
          prepareFile={dialog.prepareFile}
          maxRawFileBytes={dialog.maxRawFileBytes}
        />
      ) : status && !status.enabled ? (
        <div className="glink-empty">Reporting unavailable.</div>
      ) : (
        <>
          {requestsHelpText && (
            <div className="glink-reports-help">{requestsHelpText}</div>
          )}
          <div className="glink-reports-actions">
            <div className="glink-segmented" role="group" aria-label="Status">
              {(["all", "open", "closed"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={filter === value}
                  className={cn(
                    "glink-segmented-btn",
                    filter === value && "glink-segmented-btn-active",
                  )}
                  onClick={() => setFilter(value)}
                >
                  {value === "all"
                    ? "All"
                    : value === "open"
                      ? "Open"
                      : "Closed"}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="glink-icon-btn"
              aria-label="Refresh"
              title="Refresh"
              disabled={loading || checking}
              onClick={() =>
                void (status ? refresh() : refreshStatus()).catch(() => {})
              }
            >
              <RotateCcwIcon size={15} />
            </button>
            {!empty && reportButton}
          </div>
          {failure && (
            <div className="glink-alert glink-alert-error" role="alert">
              {failure.message}
            </div>
          )}
          {!loaded && !failure && (
            <div className="glink-empty" role="status">
              Loading reports…
            </div>
          )}
          {empty && (
            <div className="glink-empty">
              {filter === "all" ? "No reports yet." : `No ${filter} reports.`}
              {reportButton}
            </div>
          )}
          {visible.length > 0 && (
            <RequestList
              requests={visible}
              onSelect={setSelected}
              showZeroComments
            />
          )}
          {nextCursor && (
            <button
              type="button"
              className="glink-btn glink-btn-secondary glink-btn-xs"
              disabled={loading}
              onClick={() =>
                void store.fetchRequests({ cursor: nextCursor }).catch(() => {})
              }
            >
              {loading ? "Loading…" : "Load more"}
            </button>
          )}
          {extraContent}
          {footer}
        </>
      )}
      {!onOpenReport && (
        <GlinkReportDialog
          {...dialog}
          theme={theme}
          open={open}
          onOpenChange={setOpen}
        />
      )}
    </section>
  );
}
