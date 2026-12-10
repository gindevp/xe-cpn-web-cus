import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { ProtectedPage } from "@/components/AppShell";
import { M3Page } from "@/components/M3Page";
import { Section } from "@/components/PageBits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ExportFormatButton } from "@/components/ExportFormatButton";
import { OrderCodeLink } from "@/components/OrderHistoryDialog";
import { downloadExcelRows, type ExportFormat } from "@/lib/csv";
import { formatVND } from "@/lib/mock-data";
import {
  fetchVolumeReport,
  fetchVolumeReportDetails,
  type VolumeDetailPage,
  type VolumeDetailType,
  type VolumeReport,
} from "@/lib/api/finance-config-api";
import { PhoneCall, ArrowLeftRight, MessageSquare, Bike, RefreshCw, ChevronLeft, ChevronRight } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/bao-cao-san-luong")({
  head: () => ({
    meta: [
      { title: "Báo cáo sản lượng — X.E" },
      {
        name: "description",
        content: "Báo cáo sản lượng Auto Call, Thu hộ (OnePay/BIDV), Zalo ZNS và đơn Ahamove theo khoảng ngày.",
      },
    ],
  }),
  component: () => (
    <ProtectedPage title="Báo cáo sản lượng" screen="bao-cao-san-luong" hidePageTitle>
      <M3Page>
        <Page />
      </M3Page>
    </ProtectedPage>
  ),
});

const VN = "Asia/Ho_Chi_Minh";
const PAGE_SIZE = 50;

type ActiveTab = "SUMMARY" | VolumeDetailType;

const TABS: { key: ActiveTab; label: string }[] = [
  { key: "SUMMARY", label: "Tổng hợp theo ngày" },
  { key: "AUTOCALL", label: "Chi tiết Auto Call" },
  { key: "COLLECTION", label: "Chi tiết Thu hộ" },
  { key: "ZNS", label: "Chi tiết Zalo ZNS" },
  { key: "AHAMOVE", label: "Chi tiết Ahamove" },
];

function isoDay(d: Date): string {
  return d.toLocaleDateString("en-CA", { timeZone: VN });
}

function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return isoDay(d);
}

function firstDayOfMonth(): string {
  const now = isoDay(new Date());
  return `${now.slice(0, 7)}-01`;
}

function fmtDay(day: string): string {
  if (day.length < 10) return day;
  const [y, m, d] = day.split("-");
  return `${d}/${m}/${y}`;
}

function fmtDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "—";
  return new Date(t).toLocaleString("vi-VN", { hour12: false, timeZone: VN });
}

function fmtNum(n?: number | null): string {
  return (n ?? 0).toLocaleString("vi-VN");
}

function fmtDuration(sec: number): string {
  if (!sec) return "0 phút";
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m.toLocaleString("vi-VN")}p ${s}s` : `${s}s`;
}

function Page() {
  const [from, setFrom] = useState(() => daysAgo(6));
  const [to, setTo] = useState(() => isoDay(new Date()));
  const [activeTab, setActiveTab] = useState<ActiveTab>("SUMMARY");
  const [page, setPage] = useState(0);

  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<VolumeReport | null>(null);

  const [detailLoading, setDetailLoading] = useState(false);
  const [detail, setDetail] = useState<VolumeDetailPage | null>(null);

  const loadSummary = useCallback(async (f: string, t: string) => {
    setLoading(true);
    try {
      const data = await fetchVolumeReport(f, t);
      setReport(data);
    } catch (e: any) {
      toast.error(e?.message || "Không tải được báo cáo sản lượng");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDetail = useCallback(async (type: VolumeDetailType, f: string, t: string, p: number) => {
    setDetailLoading(true);
    try {
      const data = await fetchVolumeReportDetails(type, f, t, p, PAGE_SIZE);
      setDetail(data);
    } catch (e: any) {
      toast.error(e?.message || "Không tải được chi tiết sản lượng");
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary(from, to);
  }, [from, to, loadSummary]);

  useEffect(() => {
    if (activeTab === "SUMMARY") return;
    void loadDetail(activeTab, from, to, page);
  }, [activeTab, from, to, page, loadDetail]);

  const selectTab = (tab: ActiveTab) => {
    setActiveTab(tab);
    setPage(0);
  };

  const applyPreset = (f: string, t: string) => {
    setFrom(f);
    setTo(t);
    setPage(0);
  };

  const refresh = () => {
    void loadSummary(from, to);
    if (activeTab !== "SUMMARY") void loadDetail(activeTab, from, to, page);
  };

  const handleExport = (fmt: ExportFormat) => {
    if (activeTab === "SUMMARY") {
      if (!report) return;
      const headers = [
        "Ngày",
        "Auto Call (tổng)",
        "Auto Call (nghe máy)",
        "Tiền nhà mạng",
        "Tiền trả Vtech",
        "Thu hộ (số GD)",
        "Thu hộ (số tiền)",
        "Zalo ZNS (tổng)",
        "Zalo ZNS (thành công)",
        "Ahamove (tổng đơn)",
        "Ahamove (hoàn thành)",
        "Ahamove (tổng phí)",
      ];
      const rows: (string | number)[][] = report.daily.map((d) => [
        fmtDay(d.date),
        d.autoCallTotal,
        d.autoCallAnswered,
        d.autoCallCost,
        d.autoCallVtechCost,
        d.collectionCount,
        d.collectionAmount,
        d.znsTotal,
        d.znsOk,
        d.ahamoveTotal,
        d.ahamoveCompleted,
        d.ahamoveFee,
      ]);
      rows.push([
        "Tổng cộng",
        report.autoCall.total,
        report.autoCall.answered,
        report.autoCall.totalCost,
        report.autoCall.vtechTotalCost,
        report.collection.totalCount,
        report.collection.totalAmount,
        report.zns.total,
        report.zns.ok,
        report.ahamove.total,
        report.ahamove.completed,
        report.ahamove.totalFee,
      ]);
      downloadExcelRows(`bao-cao-san-luong_${from}_${to}`, headers, rows, fmt);
      return;
    }

    if (!detail) return;
    if (activeTab === "AUTOCALL") {
      downloadExcelRows(
        `chi-tiet-autocall_${from}_${to}_p${page + 1}`,
        ["Thời gian", "Mã đơn", "SĐT", "Nhà mạng", "Nhà cung cấp", "Loại", "Trạng thái", "Kết quả", "Thời lượng (s)", "Tiền nhà mạng (đ)", "Tiền trả Vtech (đ)", "Lỗi"],
        detail.items.map((r) => [
          fmtDateTime(r.createdAt),
          r.orderCode ?? "",
          r.phone ?? "",
          r.carrier ?? "",
          r.provider ?? "",
          r.callType ?? "",
          r.status ?? "",
          r.result ?? "",
          r.durationSec ?? 0,
          r.costVnd ?? 0,
          r.vtechCostVnd ?? 0,
          r.errorMessage ?? "",
        ]),
        fmt,
      );
    } else if (activeTab === "COLLECTION") {
      downloadExcelRows(
        `chi-tiet-thu-ho_${from}_${to}_p${page + 1}`,
        ["Thời gian", "Đối tác", "Mã giao dịch", "Mã hoá đơn", "Loại", "Số tiền"],
        detail.items.map((r) => [
          fmtDateTime(r.createdAt),
          r.provider ?? "",
          r.transId ?? "",
          r.billId ?? "",
          r.targetType ?? "",
          r.amount ?? 0,
        ]),
        fmt,
      );
    } else if (activeTab === "ZNS") {
      downloadExcelRows(
        `chi-tiet-zns_${from}_${to}_p${page + 1}`,
        ["Thời gian", "Mã đơn", "SĐT", "Nguồn", "Template", "Kết quả", "Ghi chú / Lỗi"],
        detail.items.map((r) => [
          fmtDateTime(r.createdAt),
          r.orderCode ?? "",
          r.phone ?? "",
          r.source ?? "",
          r.templateId ?? "",
          r.result ?? "",
          r.errorMessage || r.deliveryDescription || "",
        ]),
        fmt,
      );
    } else if (activeTab === "AHAMOVE") {
      downloadExcelRows(
        `chi-tiet-ahamove_${from}_${to}_p${page + 1}`,
        ["Thời gian", "Mã đơn", "Mã Ahamove", "TT Ahamove", "TT đơn", "Phí Ahamove", "Tài xế", "SĐT tài xế"],
        detail.items.map((r) => [
          fmtDateTime(r.createdAt),
          r.orderCode ?? "",
          r.partnerOrderId ?? "",
          r.partnerStatus ?? "",
          r.status ?? "",
          r.partnerFeeAmount ?? 0,
          r.partnerDriverName ?? "",
          r.partnerDriverPhone ?? "",
        ]),
        fmt,
      );
    }
  };

  const totalPages = detail ? Math.max(1, Math.ceil(detail.total / detail.size)) : 1;

  return (
    <div className="space-y-4">
      <Section
        title="Báo cáo sản lượng"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={refresh} disabled={loading || detailLoading}>
              <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading || detailLoading ? "animate-spin" : ""}`} />
              Làm mới
            </Button>
            <ExportFormatButton
              onExport={handleExport}
              disabled={(activeTab === "SUMMARY" ? !report : !detail) || loading || detailLoading}
            />
          </div>
        }
      >
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="vol-from" className="text-xs text-muted-foreground">
              Từ ngày
            </Label>
            <Input
              id="vol-from"
              type="date"
              value={from}
              max={to}
              onChange={(e) => {
                if (e.target.value) {
                  setFrom(e.target.value);
                  setPage(0);
                }
              }}
              className="h-9 w-[155px]"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="vol-to" className="text-xs text-muted-foreground">
              Đến ngày
            </Label>
            <Input
              id="vol-to"
              type="date"
              value={to}
              min={from}
              onChange={(e) => {
                if (e.target.value) {
                  setTo(e.target.value);
                  setPage(0);
                }
              }}
              className="h-9 w-[155px]"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button variant="outline" size="sm" onClick={() => applyPreset(isoDay(new Date()), isoDay(new Date()))}>
              Hôm nay
            </Button>
            <Button variant="outline" size="sm" onClick={() => applyPreset(daysAgo(6), isoDay(new Date()))}>
              7 ngày
            </Button>
            <Button variant="outline" size="sm" onClick={() => applyPreset(daysAgo(29), isoDay(new Date()))}>
              30 ngày
            </Button>
            <Button variant="outline" size="sm" onClick={() => applyPreset(firstDayOfMonth(), isoDay(new Date()))}>
              Tháng này
            </Button>
          </div>
        </div>
      </Section>

      {/* 4 thẻ KPI tổng quan — bấm để xem chi tiết từng bên */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => selectTab("AUTOCALL")}
          className={`rounded-lg border bg-card p-4 text-left shadow-xs transition hover:border-blue-500/60 ${
            activeTab === "AUTOCALL" ? "ring-2 ring-blue-500/40 border-blue-500" : ""
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
            <span>Auto Call</span>
            <PhoneCall className="h-4 w-4 text-blue-600" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums">{fmtNum(report?.autoCall.total)}</div>
          <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
            <div>
              Nhà mạng: <span className="font-medium text-foreground">{formatVND(report?.autoCall.totalCost ?? 0)}</span> · Trả Vtech:{" "}
              <span className="font-medium text-foreground">{formatVND(report?.autoCall.vtechTotalCost ?? 0)}</span>
            </div>
            <div>
              Nghe máy: <span className="font-medium text-foreground">{fmtNum(report?.autoCall.answered)}</span> · Lỗi:{" "}
              <span className="font-medium text-foreground">{fmtNum(report?.autoCall.failed)}</span> · {fmtDuration(report?.autoCall.durationSec ?? 0)}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => selectTab("COLLECTION")}
          className={`rounded-lg border bg-card p-4 text-left shadow-xs transition hover:border-emerald-500/60 ${
            activeTab === "COLLECTION" ? "ring-2 ring-emerald-500/40 border-emerald-500" : ""
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
            <span>Thu hộ (OnePay / BIDV)</span>
            <ArrowLeftRight className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums">{fmtNum(report?.collection.totalCount)} GD</div>
          <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
            <div>
              Tổng tiền: <span className="font-medium text-foreground">{formatVND(report?.collection.totalAmount ?? 0)}</span>
            </div>
            <div>
              OnePay: {fmtNum(report?.collection.onepayCount)} ({formatVND(report?.collection.onepayAmount ?? 0)}) · BIDV:{" "}
              {fmtNum(report?.collection.bidvCount)}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => selectTab("ZNS")}
          className={`rounded-lg border bg-card p-4 text-left shadow-xs transition hover:border-sky-500/60 ${
            activeTab === "ZNS" ? "ring-2 ring-sky-500/40 border-sky-500" : ""
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
            <span>Zalo ZNS</span>
            <MessageSquare className="h-4 w-4 text-sky-600" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums">{fmtNum(report?.zns.total)}</div>
          <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
            <div>
              Thành công: <span className="font-medium text-foreground">{fmtNum(report?.zns.ok)}</span> · Lỗi:{" "}
              <span className="font-medium text-foreground">{fmtNum(report?.zns.error)}</span>
            </div>
            <div>Chờ xử lý: {fmtNum(report?.zns.pending)}</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => selectTab("AHAMOVE")}
          className={`rounded-lg border bg-card p-4 text-left shadow-xs transition hover:border-orange-500/60 ${
            activeTab === "AHAMOVE" ? "ring-2 ring-orange-500/40 border-orange-500" : ""
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
            <span>Đơn Ahamove</span>
            <Bike className="h-4 w-4 text-orange-600" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums">{fmtNum(report?.ahamove.total)}</div>
          <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
            <div>
              Hoàn thành: <span className="font-medium text-foreground">{fmtNum(report?.ahamove.completed)}</span> · Huỷ:{" "}
              <span className="font-medium text-foreground">{fmtNum(report?.ahamove.cancelled)}</span>
            </div>
            <div>
              Tổng phí: <span className="font-medium text-foreground">{formatVND(report?.ahamove.totalFee ?? 0)}</span>
            </div>
          </div>
        </button>
      </div>

      {/* Thanh chuyển tab Tổng hợp / Chi tiết từng bên */}
      <div className="flex flex-wrap gap-1.5 border-b pb-2">
        {TABS.map((t) => (
          <Button
            key={t.key}
            size="sm"
            variant={activeTab === t.key ? "default" : "outline"}
            onClick={() => selectTab(t.key)}
          >
            {t.label}
          </Button>
        ))}
      </div>

      {activeTab === "SUMMARY" ? (
        <Section title="Chi tiết sản lượng theo ngày">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/40 text-left text-xs font-medium text-muted-foreground">
                  <th className="px-3 py-2">Ngày</th>
                  <th className="px-3 py-2 text-right">Auto Call</th>
                  <th className="px-3 py-2 text-right">Nghe máy</th>
                  <th className="px-3 py-2 text-right">Tiền nhà mạng</th>
                  <th className="px-3 py-2 text-right">Tiền trả Vtech</th>
                  <th className="px-3 py-2 text-right">GD Thu hộ</th>
                  <th className="px-3 py-2 text-right">Tiền thu hộ</th>
                  <th className="px-3 py-2 text-right">Zalo ZNS</th>
                  <th className="px-3 py-2 text-right">ZNS OK</th>
                  <th className="px-3 py-2 text-right">Đơn Aha</th>
                  <th className="px-3 py-2 text-right">Aha xong</th>
                  <th className="px-3 py-2 text-right">Phí Ahamove</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {(report?.daily ?? []).map((row) => (
                  <tr key={row.date} className="hover:bg-muted/30">
                    <td className="px-3 py-2 font-medium tabular-nums">{fmtDay(row.date)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmtNum(row.autoCallTotal)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{fmtNum(row.autoCallAnswered)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatVND(row.autoCallCost)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatVND(row.autoCallVtechCost)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmtNum(row.collectionCount)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatVND(row.collectionAmount)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmtNum(row.znsTotal)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{fmtNum(row.znsOk)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmtNum(row.ahamoveTotal)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{fmtNum(row.ahamoveCompleted)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatVND(row.ahamoveFee)}</td>
                  </tr>
                ))}
                {report && (
                  <tr className="border-t-2 bg-muted/40 font-semibold">
                    <td className="px-3 py-2">Tổng cộng</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmtNum(report.autoCall.total)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmtNum(report.autoCall.answered)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatVND(report.autoCall.totalCost)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatVND(report.autoCall.vtechTotalCost)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmtNum(report.collection.totalCount)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatVND(report.collection.totalAmount)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmtNum(report.zns.total)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmtNum(report.zns.ok)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmtNum(report.ahamove.total)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmtNum(report.ahamove.completed)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatVND(report.ahamove.totalFee)}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Section>
      ) : (
        <Section
          title={`${TABS.find((t) => t.key === activeTab)?.label ?? ""} (${fmtNum(detail?.total ?? 0)} dòng)`}
          actions={
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>
                Trang {page + 1} / {totalPages}
              </span>
              <Button variant="outline" size="sm" disabled={page <= 0 || detailLoading} onClick={() => setPage((p) => p - 1)}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page + 1 >= totalPages || detailLoading}
                onClick={() => setPage((p) => p + 1)}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          }
        >
          <div className="overflow-x-auto">
            {activeTab === "AUTOCALL" && (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/40 text-left text-xs font-medium text-muted-foreground">
                    <th className="px-3 py-2">Thời gian</th>
                    <th className="px-3 py-2">Mã đơn</th>
                    <th className="px-3 py-2">SĐT</th>
                    <th className="px-3 py-2">Nhà mạng</th>
                    <th className="px-3 py-2">NCC</th>
                    <th className="px-3 py-2">Loại</th>
                    <th className="px-3 py-2">Trạng thái</th>
                    <th className="px-3 py-2">Kết quả</th>
                    <th className="px-3 py-2 text-right">Thời lượng</th>
                    <th className="px-3 py-2 text-right">Tiền nhà mạng</th>
                    <th className="px-3 py-2 text-right">Tiền trả Vtech</th>
                    <th className="px-3 py-2">Ghi chú / Lỗi</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {(detail?.items ?? []).map((r) => (
                    <tr key={r.id} className="hover:bg-muted/30">
                      <td className="px-3 py-2 whitespace-nowrap tabular-nums">{fmtDateTime(r.createdAt)}</td>
                      <td className="px-3 py-2">{r.orderCode ? <OrderCodeLink code={r.orderCode} /> : "—"}</td>
                      <td className="px-3 py-2 tabular-nums">{r.phone ?? "—"}</td>
                      <td className="px-3 py-2">{r.carrier ?? "—"}</td>
                      <td className="px-3 py-2">{r.provider ?? "—"}</td>
                      <td className="px-3 py-2">{r.callType ?? "—"}</td>
                      <td className="px-3 py-2">{r.status ?? "—"}</td>
                      <td className="px-3 py-2">{r.result ?? "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.durationSec ? `${r.durationSec}s` : "—"}</td>
                      <td className="px-3 py-2 text-right font-medium tabular-nums">{formatVND(r.costVnd ?? 0)}</td>
                      <td className="px-3 py-2 text-right font-medium tabular-nums">{formatVND(r.vtechCostVnd ?? 0)}</td>
                      <td className="px-3 py-2 text-xs text-muted-foreground">{r.errorMessage ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeTab === "COLLECTION" && (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/40 text-left text-xs font-medium text-muted-foreground">
                    <th className="px-3 py-2">Thời gian</th>
                    <th className="px-3 py-2">Đối tác</th>
                    <th className="px-3 py-2">Mã giao dịch</th>
                    <th className="px-3 py-2">Mã hoá đơn</th>
                    <th className="px-3 py-2">Loại</th>
                    <th className="px-3 py-2 text-right">Số tiền</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {(detail?.items ?? []).map((r) => (
                    <tr key={r.id} className="hover:bg-muted/30">
                      <td className="px-3 py-2 whitespace-nowrap tabular-nums">{fmtDateTime(r.createdAt)}</td>
                      <td className="px-3 py-2 font-medium">{r.provider ?? "—"}</td>
                      <td className="px-3 py-2 tabular-nums">{r.transId ?? "—"}</td>
                      <td className="px-3 py-2 tabular-nums">{r.billId ?? "—"}</td>
                      <td className="px-3 py-2">{r.targetType ?? "—"}</td>
                      <td className="px-3 py-2 text-right font-medium tabular-nums">{formatVND(r.amount ?? 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeTab === "ZNS" && (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/40 text-left text-xs font-medium text-muted-foreground">
                    <th className="px-3 py-2">Thời gian</th>
                    <th className="px-3 py-2">Mã đơn</th>
                    <th className="px-3 py-2">SĐT</th>
                    <th className="px-3 py-2">Nguồn</th>
                    <th className="px-3 py-2">Template</th>
                    <th className="px-3 py-2">Kết quả</th>
                    <th className="px-3 py-2">Mô tả / Lỗi</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {(detail?.items ?? []).map((r) => (
                    <tr key={r.id} className="hover:bg-muted/30">
                      <td className="px-3 py-2 whitespace-nowrap tabular-nums">{fmtDateTime(r.createdAt)}</td>
                      <td className="px-3 py-2">{r.orderCode ? <OrderCodeLink code={r.orderCode} /> : "—"}</td>
                      <td className="px-3 py-2 tabular-nums">{r.phone ?? "—"}</td>
                      <td className="px-3 py-2">{r.source ?? "—"}</td>
                      <td className="px-3 py-2 tabular-nums">{r.templateId ?? "—"}</td>
                      <td className="px-3 py-2 font-medium">{r.result ?? "—"}</td>
                      <td className="px-3 py-2 text-xs text-muted-foreground">{r.errorMessage || r.deliveryDescription || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeTab === "AHAMOVE" && (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/40 text-left text-xs font-medium text-muted-foreground">
                    <th className="px-3 py-2">Thời gian</th>
                    <th className="px-3 py-2">Mã đơn</th>
                    <th className="px-3 py-2">Mã Ahamove</th>
                    <th className="px-3 py-2">TT Ahamove</th>
                    <th className="px-3 py-2">TT đơn</th>
                    <th className="px-3 py-2 text-right">Phí Ahamove</th>
                    <th className="px-3 py-2">Tài xế</th>
                    <th className="px-3 py-2">SĐT tài xế</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {(detail?.items ?? []).map((r) => (
                    <tr key={r.id} className="hover:bg-muted/30">
                      <td className="px-3 py-2 whitespace-nowrap tabular-nums">{fmtDateTime(r.createdAt)}</td>
                      <td className="px-3 py-2">{r.orderCode ? <OrderCodeLink code={r.orderCode} /> : "—"}</td>
                      <td className="px-3 py-2 tabular-nums">{r.partnerOrderId ?? "—"}</td>
                      <td className="px-3 py-2">{r.partnerStatus ?? "—"}</td>
                      <td className="px-3 py-2">{r.status ?? "—"}</td>
                      <td className="px-3 py-2 text-right font-medium tabular-nums">{formatVND(r.partnerFeeAmount ?? 0)}</td>
                      <td className="px-3 py-2">{r.partnerDriverName ?? "—"}</td>
                      <td className="px-3 py-2 tabular-nums">{r.partnerDriverPhone ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {!detailLoading && (detail?.items?.length ?? 0) === 0 && (
              <div className="py-8 text-center text-sm text-muted-foreground">Không có dữ liệu trong khoảng ngày này</div>
            )}
          </div>
        </Section>
      )}
    </div>
  );
}
