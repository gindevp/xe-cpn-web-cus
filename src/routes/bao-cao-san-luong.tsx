import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { ProtectedPage } from "@/components/AppShell";
import { M3Page } from "@/components/M3Page";
import { Section } from "@/components/PageBits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ExportFormatButton } from "@/components/ExportFormatButton";
import { downloadExcelRows, type ExportFormat } from "@/lib/csv";
import { formatVND } from "@/lib/mock-data";
import { fetchVolumeReport, type VolumeReport } from "@/lib/api/finance-config-api";
import { PhoneCall, ArrowLeftRight, MessageSquare, Bike, RefreshCw } from "lucide-react";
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
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<VolumeReport | null>(null);

  const load = useCallback(async (f: string, t: string) => {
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

  useEffect(() => {
    void load(from, to);
  }, [from, to, load]);

  const applyPreset = (f: string, t: string) => {
    setFrom(f);
    setTo(t);
  };

  const handleExport = (fmt: ExportFormat) => {
    if (!report) return;
    const headers = [
      "Ngày",
      "Auto Call (tổng)",
      "Auto Call (nghe máy)",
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
      report.collection.totalCount,
      report.collection.totalAmount,
      report.zns.total,
      report.zns.ok,
      report.ahamove.total,
      report.ahamove.completed,
      report.ahamove.totalFee,
    ]);
    downloadExcelRows(`bao-cao-san-luong_${from}_${to}`, headers, rows, fmt);
  };

  return (
    <div className="space-y-4">
      <Section
        title="Báo cáo sản lượng"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => void load(from, to)} disabled={loading}>
              <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Làm mới
            </Button>
            <ExportFormatButton onExport={handleExport} disabled={!report || loading} />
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
              onChange={(e) => e.target.value && setFrom(e.target.value)}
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
              onChange={(e) => e.target.value && setTo(e.target.value)}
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

      {/* 4 thẻ KPI tổng quan */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-lg border bg-card p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
            <span>Auto Call</span>
            <PhoneCall className="h-4 w-4 text-blue-600" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums">{fmtNum(report?.autoCall.total)}</div>
          <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
            <div>
              Nghe máy: <span className="font-medium text-foreground">{fmtNum(report?.autoCall.answered)}</span> · Lỗi:{" "}
              <span className="font-medium text-foreground">{fmtNum(report?.autoCall.failed)}</span>
            </div>
            <div>
              HHVN: {fmtNum(report?.autoCall.hhvn)} · Vtech: {fmtNum(report?.autoCall.vtech)} · {fmtDuration(report?.autoCall.durationSec ?? 0)}
            </div>
          </div>
        </div>

        <div className="rounded-lg border bg-card p-4 shadow-xs">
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
        </div>

        <div className="rounded-lg border bg-card p-4 shadow-xs">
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
        </div>

        <div className="rounded-lg border bg-card p-4 shadow-xs">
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
        </div>
      </div>

      {/* Bảng chi tiết theo ngày */}
      <Section title="Chi tiết sản lượng theo ngày">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/40 text-left text-xs font-medium text-muted-foreground">
                <th className="px-3 py-2">Ngày</th>
                <th className="px-3 py-2 text-right">Auto Call</th>
                <th className="px-3 py-2 text-right">Nghe máy</th>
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
                  <td className="px-3 py-2 text-right tabular-nums">{fmtNum(report.collection.totalCount)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatVND(report.collection.totalAmount)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmtNum(report.zns.total)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmtNum(report.zns.ok)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmtNum(report.ahamove.total)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmtNum(report.ahamove.completed)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatVND(report.ahamove.totalFee)}</td>
                </tr>
              )}
              {!report && !loading && (
                <tr>
                  <td colSpan={10} className="px-3 py-6 text-center text-muted-foreground">
                    Chưa có dữ liệu
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}
