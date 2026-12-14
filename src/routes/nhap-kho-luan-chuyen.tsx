import { Fragment, useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { askConfirm } from "@/components/m3/askConfirm";
import { usePagedRows } from "@/lib/use-paged-rows";
import { resolveTripRouteCode } from "@/lib/api/trip-route";
import { TablePagination } from "@/components/TablePagination";
import { ProtectedPage } from "@/components/AppShell";
import { M3PageHeader } from "@/components/M3Page";
import { M3Sheet, M3SheetClose, M3SheetTitle } from "@/components/m3/M3Sheet";
import { Section, EmptyState } from "@/components/PageBits";
import { FilterLoadingChip } from "@/components/DataLoadingMask";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { officeName, canonicalOfficeCode, type Order } from "@/lib/mock-data";
import { useStore, type OrderX, type TripX } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { useRefreshOrdersOnMount, refreshOrdersNow } from "@/lib/use-orders-poll";
import { useOrdersLoadState } from "@/lib/orders-load-state";
import { toast } from "sonner";
import { PrintLabelDialog } from "@/components/PrintLabelDialog";
import { EditOrderBriefDialog, EditPackageDialog } from "@/components/EditPackageDialog";
import { OrderCodeLink } from "@/components/OrderHistoryDialog";
import { LinehaulPartnerTag } from "@/components/LinehaulPartnerTag";
import { CountButton, OrderListDialog, type OrderListRow } from "@/components/OrderListDialog";
import { OrderPackageListRow } from "@/components/OrderPackageListRow";
import {
  FEE_COL_COUNT,
  OrderFeeCell,
  OrderCargoCell,
  OrderCargoHeader,
  OrderFeeHeader,
} from "@/components/OrderFeeCells";
import { PodConfirmDialog } from "@/components/PodConfirmDialog";
import { ReturnStartDialog } from "@/components/ReturnStartDialog";
import { CancelOrderDialog, CANCEL_REASON_MIN_TRANSFER } from "@/components/CancelOrderDialog";
import { TransferPaidBadge } from "@/components/TransferPaidBadge";
import { canStaffSenderTransferQr } from "@/components/StaffSenderTransferQrAction";
import { OrderTransferQrDialog } from "@/components/OrderTransferQrDialog";
import { isApiEnabled } from "@/lib/api/client";
import { StageTabButton, StageTabRow, useJumpToMatchingTab } from "@/components/StageTabs";
import { useActivityFilters } from "@/lib/activity-filters";
import { isoInVnDayRange } from "@/lib/vn-day-range";
import { useRegisterPageFilters } from "@/lib/page-filter-slot";
import { cn } from "@/lib/utils";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { RowActionsMenu } from "@/components/RowActionsMenu";
import { OfficeRouteCell } from "@/components/OfficeRouteCell";
import { useAdminIssueMenu } from "@/components/AdminIssueMenuItems";
import { canAdminMarkIssue, orderEditableFields } from "@/lib/order-edit-policy";
import {
  XCircle,
  Undo2,
  Ban,
  Unlink,
  ChevronDown,
  Printer,
  Pencil,
  MoreHorizontal,
  QrCode,
  Truck,
} from "lucide-react";
import { canWrite } from "@/lib/rbac";
import { ahamovePodBlocked } from "@/lib/ahamove";
import {
  ahamoveCancel,
  grabCancel,
  assignShipper,
  autoCallCatchUp,
  type AutoCallCatchUpResult,
  type OrderSummary,
} from "@/lib/api/domain-api";
import {
  AssignShipperDialog,
  type ExternalAssign,
  type InternalAssign,
} from "@/components/AssignShipperDialog";
import { AhamoveInfo, InternalShipperInfo } from "@/components/AhamoveInfo";
import { createFileRoute } from "@tanstack/react-router";
import {
  AssignVehiclePicker,
  findOpenTripByPlate,
  pickDepartMatch,
  realDriverName,
  realVehiclePlate,
  tripAuditFields,
  tripItineraryLabel,
  type AssignVehiclePick,
} from "@/components/AssignVehiclePicker";
import {
  displayOrderNote,
  handbackAtOrigin,
  packageCount,
  warehouseInSeqs,
} from "@/lib/package-label";
import { customerNotWarehouseReceived } from "@/lib/pending-handover";
import { loadOriginOffice, unloadTargetOffice } from "@/lib/order-leg";
import { usePackageActions } from "@/components/PackageActions";
import {
  assignedOfficeCode,
  hasAllOfficeScope,
  isAdminRole,
  isViewAllOffices,
  resolveViewOffice,
  selectedViewOfficeCodes,
  VIEW_ALL_OFFICES,
} from "@/lib/office-scope";

export const Route = createFileRoute("/nhap-kho-luan-chuyen")({
  head: () => ({
    meta: [
      { title: "Nhập kho - Luân chuyển - Đang giao — X.E" },
      {
        name: "description",
        content:
          "Theo dõi đơn hàng từ lúc lấy hàng thành công, nhập kho gửi, luân chuyển, nhập kho giao đến khi giao hàng cho khách.",
      },
      { property: "og:title", content: "Nhập kho - Luân chuyển - Đang giao — X.E" },
      {
        property: "og:description",
        content:
          "7 trạng thái vận hành: lấy hàng, nhập kho gửi, luân chuyển, nhập kho giao, đang giao và giao không thành công.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => (
    <ProtectedPage title="Nhập kho - Luân chuyển" screen="nhap-kho-luan-chuyen" hidePageTitle>
      <Page />
    </ProtectedPage>
  ),
});

type Stage =
  | "PICKED"
  | "WH_IN"
  | "TRANSFER_PENDING"
  | "TRANSFERRING"
  | "DEST_WH_IN"
  | "DELIVERING"
  | "FAILED"
  | "REDELIVER_WAIT";

const TH_MUTED = "px-2 py-2 text-[14px] font-bold text-muted-foreground";

/** Chuyến xuất phát gần nhất lên trước; xe chưa có giờ xuất phát xếp cuối, cùng giờ thì theo BKS. */
function byDepartThenPlate(
  a: { plate: string; departAt?: string },
  b: { plate: string; departAt?: string },
) {
  const ta = a.departAt ? Date.parse(a.departAt) : NaN;
  const tb = b.departAt ? Date.parse(b.departAt) : NaN;
  const va = Number.isFinite(ta) ? ta : Number.NEGATIVE_INFINITY;
  const vb = Number.isFinite(tb) ? tb : Number.NEGATIVE_INFINITY;
  if (va !== vb) return va > vb ? -1 : 1;
  return a.plate.localeCompare(b.plate, "vi");
}

type StageTimeField =
  "warehouseInAt" | "tripAssignedAt" | "driverSignedAt" | "destWarehouseInAt" | "shipperAssignedAt";

/** Mốc hiện dưới mã đơn theo tab; {@code actions} = sự kiện cục bộ (vừa thao tác, chưa đồng bộ lại). */
const STAGE_TIME: Partial<
  Record<Stage, { label: string; field: StageTimeField; actions: string[] }>
> = {
  WH_IN: {
    label: "Nhập kho",
    field: "warehouseInAt",
    actions: [
      "WAREHOUSE_RECEIVE",
      "WH_IN",
      "PICKUP_RECEIVED",
      "CONFIRM",
      "CREATE",
      "TRANSIT_HUB_IN",
    ],
  },
  TRANSFER_PENDING: {
    label: "Quét",
    field: "tripAssignedAt",
    actions: ["ASSIGN_TRIP", "TRANSFER_PENDING"],
  },
  TRANSFERRING: {
    label: "Ký nhận",
    field: "driverSignedAt",
    actions: ["KY_BAN_GIAO_TAI_XE", "SCAN_OUT", "HANDOVER"],
  },
  DEST_WH_IN: {
    label: "Nhập kho",
    field: "destWarehouseInAt",
    actions: ["SCAN_IN", "HUB_IN", "DEST_WH_IN"],
  },
  DELIVERING: { label: "Gán ship", field: "shipperAssignedAt", actions: ["DELIVERING"] },
};

const stageTimeFmt = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function stageTimeOf(o: OrderX, tab: Stage): { label: string; at: string } | null {
  const cfg = STAGE_TIME[tab];
  if (!cfg) return null;
  if (tab === "WH_IN" && customerNotWarehouseReceived(o)) return null;
  let at = o[cfg.field] ?? "";
  for (const e of o.events ?? []) {
    if (e.at && cfg.actions.includes(String(e.action ?? "").toUpperCase()) && e.at > at) at = e.at;
  }
  return at ? { label: cfg.label, at } : null;
}

function StageTime({ order, tab }: { order: OrderX; tab: Stage }) {
  const t = stageTimeOf(order, tab);
  if (!t) return null;
  const d = new Date(t.at);
  if (Number.isNaN(d.getTime())) return null;
  return (
    <span className="sub">
      {t.label}: {stageTimeFmt.format(d)}
    </span>
  );
}

const TABS: { key: Stage; label: string; hint: string; action?: string; next?: Stage }[] = [
  {
    key: "PICKED",
    label: "Lấy hàng thành công",
    hint: "Shipper đã lấy hàng thành công từ người gửi nhưng chưa mang về nhập kho",
    action: "Nhập kho gửi",
    next: "WH_IN",
  },
  {
    key: "WH_IN",
    label: "Nhập kho gửi",
    hint: "Điều phối xác nhận nhập kho khi nhận hàng từ khách/shipper",
    action: "Gán lên xe",
    next: "TRANSFER_PENDING",
  },
  {
    key: "TRANSFER_PENDING",
    label: "Đợi trung chuyển giao",
    hint: "Đơn đã gán lên xe, chờ bốc xếp lên hàng. Click biển số để xem các đơn trong xe.",
  },
  {
    key: "TRANSFERRING",
    label: "Hàng trên xe",
    hint: "Đơn tài xế đã bốc lên xe. VP gửi xem hàng đi; VP nhận xem hàng đang tới (nút Xe đang tới).",
  },
  {
    key: "DEST_WH_IN",
    label: "Nhập kho giao",
    hint: "Đơn thường: chờ bàn giao shipper đi giao. Đơn HOÀN: đã về kho gửi — trả người gửi tại quầy hoặc giao tận nơi rồi bấm Hoàn thành công (POD).",
    action: "Bàn giao shipper",
    next: "DELIVERING",
  },
  {
    key: "DELIVERING",
    label: "Đang giao hàng",
    hint: "Đơn hàng đã bàn giao cho shipper đi giao tận nhà cho khách",
    action: "Giao thành công",
  },
  {
    key: "FAILED",
    label: "Giao hàng không thành công",
    hint: "Shipper giao không thành công trả về bưu cục, hoặc khách không đến bưu cục nhận. Nhập kho giao lại để bàn giao giao lại; Giao thành công cần nhập lý do.",
    action: "Nhập kho giao lại",
    next: "DEST_WH_IN",
  },
];

/** Bàn giao shipper từng đơn qua popup Gán Shipper — không thao tác hàng loạt. */
const HANDOVER_TABS = new Set<Stage>(["DEST_WH_IN"]);

/** Chỉ đơn LTN/GTN mới cần gán/bàn giao shipper tận nơi. */
function orderNeedsShipperAssign(o: { homeDelivery?: boolean; homePickup?: boolean }) {
  return Boolean(o.homeDelivery || o.homePickup);
}

/** Tab phía VP nhận (kho giao / đang giao / fail). Còn lại = phía VP gửi. */
const DEST_PIPELINE_TABS = new Set<Stage>(["DEST_WH_IN", "DELIVERING", "FAILED", "REDELIVER_WAIT"]);

function isDestPipelineTab(tab: Stage) {
  return DEST_PIPELINE_TABS.has(tab);
}

/** VP nhận thật: finalToOffice khi có (đơn qua hub), ngược lại toOffice. */
function orderReceiverOffice(o: Order): string {
  return (o.finalToOffice || o.toOffice || "").trim();
}

function officeCodeEq(a?: string | null, b?: string | null): boolean {
  const x = canonicalOfficeCode(a) || (a ?? "").trim();
  const y = canonicalOfficeCode(b) || (b ?? "").trim();
  if (!x || !y) return false;
  return x === y || x.toUpperCase() === y.toUpperCase();
}

/** Lọc đúng vai trò VP theo tab: nguồn → VP gửi; đích → VP nhận.
 *  Hàng trên xe chỉ là hàng VP mình gửi đi — hàng đang tới xem ở nút "Xe đang tới".
 *  Đơn RETURNING: chiều ngược — kho nguồn = VP nhận gốc; kho đích hoàn = VP gửi gốc. */
function orderMatchesTabOffice(o: Order, tab: Stage, scoped: string): boolean {
  if (!scoped || scoped === VIEW_ALL_OFFICES) return true;
  const codes = selectedViewOfficeCodes(scoped);
  if (codes.length > 1) {
    return codes.some((c) => orderMatchesTabOffice(o, tab, c));
  }
  const one = codes[0] ?? scoped;
  const returning = o.status === "RETURNING";
  if (isDestPipelineTab(tab)) {
    return officeCodeEq(returning ? o.fromOffice : orderReceiverOffice(o), one);
  }
  return officeCodeEq(loadOriginOffice(o), one);
}

/** Tab có thêm bộ lọc VP phía đối diện: Nhập kho gửi → lọc VP nhận; Nhập kho giao → lọc VP gửi. */
const COUNTER_OFFICE_TABS = new Set<Stage>(["WH_IN", "DEST_WH_IN"]);

function orderMatchesCounterOffice(o: Order, tab: Stage, office: string): boolean {
  if (!office || !COUNTER_OFFICE_TABS.has(tab)) return true;
  const returning = o.status === "RETURNING";
  if (isDestPipelineTab(tab)) {
    return officeCodeEq(returning ? orderReceiverOffice(o) : o.fromOffice, office);
  }
  return officeCodeEq(returning ? o.fromOffice : orderReceiverOffice(o), office);
}

const STAGE_STATUS: Record<Stage, Order["status"]> = {
  PICKED: "CONFIRMED",
  WH_IN: "CONFIRMED",
  TRANSFER_PENDING: "WAITING",
  TRANSFERRING: "IN_TRANSIT",
  DEST_WH_IN: "AT_DEST",
  DELIVERING: "OUT_FOR_DELIVERY",
  FAILED: "FAILED_DELIVERY",
  // Chờ giao lại vẫn là đơn giao thất bại — chỉ khác vị trí trong pipeline.
  REDELIVER_WAIT: "FAILED_DELIVERY",
};

function deriveStage(o: Order): Stage | null {
  // RETURNING vẫn chạy pipeline kho qua forwardStage (không derive theo status).
  if (["DELIVERED", "CANCELLED", "RETURNED", "DRAFT"].includes(o.status)) return null;
  if (o.status === "RETURNING") return null;
  switch (o.status) {
    case "FAILED_DELIVERY":
      return "FAILED";
    case "OUT_FOR_DELIVERY":
      return "DELIVERING";
    case "AT_DEST":
      return "DEST_WH_IN";
    case "IN_TRANSIT":
      return "TRANSFERRING";
    case "WAITING":
      return "TRANSFER_PENDING";
    default:
      break;
  }
  // Đơn khách chưa có event nhập kho gửi thật — không tin pickedUpAt giả.
  if (customerNotWarehouseReceived(o)) return null;
  if (o.pickedUpAt) return "WH_IN";
  if (o.homePickup && o.pickingAt) return "PICKED";
  // Đơn còn chờ bàn giao (lấy tận nơi / khách quét QR tại bưu cục) chưa vào kho
  if (o.homePickup || o.qrDropOff) return null;
  // Đơn tạo tại quầy → đã có hàng tại kho gửi
  if (o.status === "CONFIRMED") return "WH_IN";
  return null;
}

function stageOf(o: Order): Stage | null {
  // Terminal xong / draft: rời pipeline. RETURNING vẫn giữ stage (hoàn trên pipeline chung).
  if (["DELIVERED", "CANCELLED", "RETURNED", "DRAFT"].includes(o.status)) return null;
  const s = (o as Order & { stage?: Stage }).stage;
  if (o.status === "RETURNING") {
    // Stage cũ REDELIVER_WAIT → hiện cùng tab Giao thất bại (nhập kho giao lại / POD).
    if (s === "REDELIVER_WAIT") return "FAILED";
    return s ?? null;
  }
  // Stage lệch trạng thái (đơn cũ bị ghi đè) → theo trạng thái, tránh đơn thất bại vẫn nằm ở "Đang giao".
  // Tab "Chờ giao lại" đã bỏ: đơn cũ còn stage REDELIVER_WAIT hiện ở Giao thất bại.
  if (o.status === "FAILED_DELIVERY") return "FAILED";
  if (o.status === "OUT_FOR_DELIVERY" && s !== "DELIVERING") return "DELIVERING";
  return s ?? deriveStage(o);
}

function isReturnFlow(o: Pick<Order, "status">): boolean {
  return o.status === "RETURNING" || o.status === "RETURNED";
}

function matchesPipelineTab(o: Order, tab: Stage, stage: Stage | null): boolean {
  if (tab === "DEST_WH_IN") {
    return stage === "DEST_WH_IN" || (stage === "TRANSFERRING" && warehouseInSeqs(o).length > 0);
  }
  if (tab === "TRANSFERRING") {
    // Chỉ ẩn khỏi xe khi đã nhập kho giao đủ mọi kiện (không ẩn sớm khi nhập 1 phần).
    return stage === "TRANSFERRING" && warehouseInSeqs(o).length < packageCount(o);
  }
  return stage === tab;
}

/** Cột "Kiện": tổng số kiện + tiến độ quét nhập kho giao khi đơn đang dở. */
function InboundCountCell({
  order,
  context,
}: {
  order: Order;
  context: "ON_TRUCK" | "DEST_WH_IN";
}) {
  const total = packageCount(order);
  const inCount = warehouseInSeqs(order).length;
  if (inCount === 0 && context === "ON_TRUCK") return <>{total}</>;
  // AT_DEST chỉ đạt được sau khi quét đủ kiện; note thiếu [WHIN] là do client ghi note lỗi.
  // Hoàn ngay tại kho gửi (chưa lên xe): đã chuyển sang nhập kho giao để trả chính chủ — đủ kiện.
  if (
    inCount >= total ||
    (context === "DEST_WH_IN" && (order.status === "AT_DEST" || handbackAtOrigin(order)))
  ) {
    return (
      <div className="leading-tight">
        <div>{total}</div>
        <div className="text-[11px] text-emerald-700">đủ kiện</div>
      </div>
    );
  }
  return (
    <div className="leading-tight" title={`Đã quét nhập kho giao ${inCount}/${total} kiện`}>
      <div>{total}</div>
      <div
        className={cn(
          "whitespace-nowrap text-[11px]",
          context === "ON_TRUCK" ? "text-sky-700" : "text-amber-700",
        )}
      >
        {context === "ON_TRUCK" ? `đã xuống ${inCount}/${total}` : `thiếu kiện ${inCount}/${total}`}
      </div>
    </div>
  );
}

const UNASSIGNED_PLATE = "Chưa gán biển";
const GROUP_ORDER_STEP = 50;

/** Tài xế: ưu tiên tên trên đơn (API luôn trả) vì store.trips lọc theo VP nên VP nhận hay thiếu chuyến. */
function driverOf(order: Order, trip?: TripX): string {
  return realDriverName(order.driverName) || realDriverName(trip?.driver);
}

function plateOf(order: Order, tripByCode: Map<string, TripX>): { key: string; plate: string } {
  const trip = order.tripCode ? tripByCode.get(order.tripCode) : undefined;
  // Ưu tiên biển trên đơn (API luôn trả) — store.trips của VP bị lọc theo VP nên hay thiếu chuyến → trước đây fallback ra mã chuyến.
  const plate = realVehiclePlate(order.vehiclePlate) || realVehiclePlate(trip?.bks);
  if (plate) return { key: plate.toUpperCase(), plate };
  if (order.tripCode) return { key: `trip:${order.tripCode}`, plate: order.tripCode };
  return { key: UNASSIGNED_PLATE, plate: UNASSIGNED_PLATE };
}

type VehicleGroup = {
  key: string;
  plate: string;
  tripCodes: string[];
  driver?: string;
  route?: string;
  /** Giờ xuất phát chuyến (trip.departAt) — gần nhất nếu cùng biển có nhiều chuyến. */
  departAt?: string;
  orders: Order[];
  qty: number;
  weight: number;
  froms: string[];
  tos: string[];
  /** Mốc ký nhận / quét lên xe sớm nhất trong các đơn của xe. */
  oldestAt?: string;
  /** Xe gán đơn giao qua đối tác linehaul. */
  partner?: boolean;
};

/** Tag thẻ xe — khớp design Nhập kho (handshake + Xe đối tác). */
function PartnerVehicleTag({ className }: { className?: string }) {
  return (
    <span className={cn("tag partner sm", className)} title="Xe đối tác">
      <span className="ms" aria-hidden="true">
        handshake
      </span>
      Xe đối tác
    </span>
  );
}

function isPartnerVehicleGroup(orders: Order[]): boolean {
  return orders.some((o) => !!o.linehaulPartnerCode?.trim());
}

/** VP_ND_77 → ND, VP_BC → BC. */
function officeShort(code: string): string {
  return (
    code
      .replace(/^VP[_\s.-]*/i, "")
      .split(/[_\s.-]/)[0]
      .toUpperCase() || code
  );
}

/** Chặng xe đang chạy của đơn: leg gắn chuyến hiện tại, không có thì VP gửi → VP nhận. */
function segmentOf(o: Order): { from: string; to: string } {
  if (o.hubOffice) return { from: loadOriginOffice(o), to: unloadTargetOffice(o) };
  const legs = o.legs ?? [];
  const leg =
    legs.find((l) => o.tripCode && l.tripCode === o.tripCode) ?? legs[o.currentLegIndex ?? -1];
  return {
    from: leg?.fromOffice || o.fromOffice || "",
    to: leg?.toOffice || orderReceiverOffice(o) || "",
  };
}

type VehicleHealth = "ok" | "watch" | "late";
const HEALTH_WATCH_H = 12;
const HEALTH_LATE_H = 24;
const HEALTH_BAR: Record<VehicleHealth, string> = {
  ok: "bg-blue-600",
  watch: "bg-amber-500",
  late: "bg-red-600",
};

function vehicleHealth(oldestAt?: string): VehicleHealth {
  const t = oldestAt ? Date.parse(oldestAt) : NaN;
  if (!Number.isFinite(t)) return "ok";
  const h = (Date.now() - t) / 3_600_000;
  return h >= HEALTH_LATE_H ? "late" : h >= HEALTH_WATCH_H ? "watch" : "ok";
}

/** Gom xe: nhóm đối tác riêng (design), còn lại theo khung giờ xuất phát. */
function departSlots(
  groups: VehicleGroup[],
): { key: string; label: string; groups: VehicleGroup[] }[] {
  const out: { key: string; label: string; groups: VehicleGroup[] }[] = [];
  const partners = groups.filter((g) => g.partner || isPartnerVehicleGroup(g.orders));
  const regular = groups.filter((g) => !(g.partner || isPartnerVehicleGroup(g.orders)));
  if (partners.length) {
    out.push({
      key: "partner",
      label: "Xe đối tác · tự gán theo tỉnh nhận",
      groups: partners,
    });
  }
  for (const g of regular) {
    const clock = formatDepartFull(g.departAt);
    const key = clock || "none";
    let slot = out.find((s) => s.key === key);
    if (!slot) {
      slot = { key, label: clock ? `Xuất phát ${clock}` : "Chưa có giờ xuất phát", groups: [] };
      out.push(slot);
    }
    slot.groups.push(g);
  }
  return out;
}

function OfficeChip({ code }: { code: string }) {
  return (
    <span
      title={officeName(code) || code}
      className="inline-flex h-7 min-w-9 items-center justify-center rounded-md bg-indigo-50 px-2 text-xs font-semibold text-indigo-700"
    >
      {officeShort(code)}
    </span>
  );
}

function ChipList({ codes }: { codes: string[] }) {
  if (!codes.length) return <span className="text-muted-foreground">—</span>;
  const shown = codes.slice(0, 3);
  return (
    <span className="inline-flex items-center gap-1">
      {shown.map((c) => (
        <OfficeChip key={c} code={c} />
      ))}
      {codes.length > shown.length ? (
        <span
          className="text-xs text-muted-foreground"
          title={codes
            .slice(3)
            .map((c) => officeName(c) || c)
            .join(", ")}
        >
          +{codes.length - shown.length}
        </span>
      ) : null}
    </span>
  );
}

/** Giờ xuất phát ngắn HH:mm (vi-VN, 24h). */
function formatDepartClock(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false });
}

/** "HH:mm dd/MM" — xe đang tới có thể xuất phát từ hôm trước. */
function formatDepartFull(iso?: string | null): string {
  const clock = formatDepartClock(iso);
  if (!clock) return "";
  const d = new Date(iso!);
  return `${clock} ${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function Page() {
  const { session } = useAuth();
  const orders = useStore((s) => s.orders);
  const trips = useStore((s) => s.trips);
  const offices = useStore((s) => s.offices);
  const viewOfficeRaw = useStore((s) => s.viewOffice);
  const canAssignOnWeb = isAdminRole(session?.role) || session?.role === "DH";
  const viewOffice = resolveViewOffice(session, viewOfficeRaw);

  const [tab, setTab] = useState<Stage>("WH_IN");
  const { from, to, q } = useActivityFilters();
  const [counterOffice, setCounterOffice] = useState<Partial<Record<Stage, string>>>({});
  const counterOfficeOf = (t: Stage) => counterOffice[t] ?? "";
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [homeOnly, setHomeOnly] = useState(false);
  const [printTarget, setPrintTarget] = useState<{
    code: string;
    packageSeq?: number;
    batchPackages?: boolean;
  } | null>(null);
  const [editOrderCode, setEditOrderCode] = useState<string | null>(null);
  const [editPkg, setEditPkg] = useState<{ code: string; seq: number } | null>(null);
  /** M3: mở sheet chi tiết xe (design `.veh` → `.sheet`). */
  const [vehicleSheetKey, setVehicleSheetKey] = useState<string | null>(null);
  const [expandedOrders, setExpandedOrders] = useState<Set<string>>(new Set());
  const [inboundPlatesOpen, setInboundPlatesOpen] = useState(false);
  const [shipperCode, setShipperCode] = useState<string | null>(null);
  const [ahamoveCancelling, setAhamoveCancelling] = useState(false);
  const [inboundOrderList, setInboundOrderList] = useState<{
    title: string;
    rows: OrderListRow[];
  } | null>(null);
  const openInboundOrders = (title: string, list: OrderX[]) =>
    setInboundOrderList({
      title,
      rows: list.map((order) => ({ order, at: stageTimeOf(order, "TRANSFERRING")?.at })),
    });

  const updateOrder = useStore((s) => s.updateOrder);
  const transitionOrder = useStore((s) => s.transitionOrder);

  // VP nhận quét / nhập kho giao → tab Hàng trên xe của VP gửi tự cập nhật.
  useRefreshOrdersOnMount();
  const ordersLoad = useOrdersLoadState();
  const ordersRefreshing = !ordersLoad.fullyLoaded;
  const loadingMore = ordersLoad.firstPageReady && ordersRefreshing ? " · đang tải thêm…" : "";

  const toggleOrderPkgs = (code: string) => {
    setExpandedOrders((prev) => {
      const n = new Set(prev);
      if (n.has(code)) n.delete(code);
      else n.add(code);
      return n;
    });
  };

  const tripByCode = useMemo(() => {
    const m = new Map<string, TripX>();
    for (const t of trips) m.set(t.code, t);
    return m;
  }, [trips]);

  const base = useMemo(() => {
    const kw = q.trim().toLowerCase();
    return orders.filter((o) => {
      if ((o as OrderX).issue && !(o as OrderX).issue?.resolvedAt) return false;
      const stage = stageOf(o);
      if (!stage) return false;
      // Lọc ngày theo mốc tab hiện tại (Nhập kho giao → destWarehouseInAt), không phải ngày tạo.
      if (from || to) {
        const at =
          stageTimeOf(o as OrderX, stage)?.at ||
          (o as OrderX).updatedAt ||
          o.createdAt ||
          "";
        if (!isoInVnDayRange(at, from, to)) return false;
      }
      if (kw) {
        const trip = o.tripCode ? tripByCode.get(o.tripCode) : undefined;
        const hay =
          `${o.code} ${o.senderPhone} ${o.senderName ?? ""} ${o.receiverPhone} ${o.receiverName ?? ""} ${o.tripCode ?? ""} ${o.vehiclePlate ?? ""} ${trip?.bks ?? ""}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [orders, q, from, to, tripByCode]);

  /** Phạm vi xem (ALL / 1 VP / nhiều VP). Lọc danh sách dùng chuỗi đầy đủ. */
  const viewScope = viewOffice;
  /** 1 VP khi chỉ chọn một — dùng nút «Xe đang tới» / API cần đúng 1 mã. */
  const scopedOffice = assignedOfficeCode(viewScope);
  const scopedCodes = selectedViewOfficeCodes(viewScope);

  const counts = useMemo(
    () =>
      TABS.reduce(
        (acc, t) => ({
          ...acc,
          [t.key]: base.filter(
            (o) =>
              matchesPipelineTab(o, t.key, stageOf(o)) &&
              orderMatchesTabOffice(o, t.key, viewScope) &&
              orderMatchesCounterOffice(o, t.key, counterOffice[t.key] ?? ""),
          ).length,
        }),
        {} as Record<Stage, number>,
      ),
    [base, viewScope, counterOffice],
  );
  useJumpToMatchingTab(
    q,
    tab,
    counts,
    TABS.map((t) => t.key),
    (k) => {
      setTab(k);
      setSelected(new Set());
      setVehicleSheetKey(null);
    },
  );

  const tabRows = useMemo(
    () =>
      base.filter(
        (o) =>
          matchesPipelineTab(o, tab, stageOf(o)) &&
          orderMatchesTabOffice(o, tab, viewScope) &&
          orderMatchesCounterOffice(o, tab, counterOffice[tab] ?? ""),
      ),
    [base, tab, viewScope, counterOffice],
  );
  const homeCount = useMemo(() => tabRows.filter((o) => o.homeDelivery).length, [tabRows]);
  const rows = useMemo(() => {
    const list = homeOnly && tab === "DEST_WH_IN" ? tabRows.filter((o) => o.homeDelivery) : tabRows;
    if (!STAGE_TIME[tab]) return list;
    const ts = (o: OrderX) => {
      const t = Date.parse(stageTimeOf(o, tab)?.at ?? "") || Date.parse(o.createdAt ?? "");
      return Number.isNaN(t) ? 0 : t;
    };
    return list
      .map((o) => ({ o, t: ts(o as OrderX) }))
      .sort((a, b) => b.t - a.t)
      .map((x) => x.o);
  }, [tabRows, homeOnly, tab]);
  const { pageRows, pager } = usePagedRows(rows, "nhap-kho-luan-chuyen");

  const vehicleGroups = useMemo(() => {
    const map = new Map<string, VehicleGroup>();
    for (const o of rows) {
      const { key, plate } = plateOf(o, tripByCode);
      const trip = o.tripCode ? tripByCode.get(o.tripCode) : undefined;
      let g = map.get(key);
      if (!g) {
        g = {
          key,
          plate,
          tripCodes: [],
          orders: [],
          qty: 0,
          weight: 0,
          driver: driverOf(o, trip),
          route: trip?.route,
          departAt: trip?.departAt || o.departAt,
          froms: [],
          tos: [],
          partner: !!o.linehaulPartnerCode?.trim(),
        };
        map.set(key, g);
      }
      g.orders.push(o);
      if (o.linehaulPartnerCode?.trim()) g.partner = true;
      const seg = segmentOf(o);
      if (seg.from && !g.froms.includes(seg.from)) g.froms.push(seg.from);
      if (seg.to && !g.tos.includes(seg.to)) g.tos.push(seg.to);
      const at = stageTimeOf(o as OrderX, tab)?.at;
      if (at && (!g.oldestAt || at < g.oldestAt)) g.oldestAt = at;
      // Hàng trên xe: kiện còn lại chưa nhập kho giao. Đợi trung chuyển: tổng kiện đã gán.
      const pkgs =
        tab === "TRANSFERRING"
          ? Math.max(0, packageCount(o) - warehouseInSeqs(o).length)
          : packageCount(o);
      g.qty += pkgs;
      g.weight += o.weightKg ?? 0;
      if (o.tripCode && !g.tripCodes.includes(o.tripCode)) g.tripCodes.push(o.tripCode);
      if (!g.driver) g.driver = driverOf(o, trip);
      if (!g.route && trip?.route) g.route = trip.route;
      // Cùng BKS có thể gộp nhiều chuyến — lấy giờ xuất phát gần nhất để hiển thị.
      const depart = trip?.departAt || o.departAt;
      if (depart && (!g.departAt || depart > g.departAt)) g.departAt = depart;
    }
    return [...map.values()]
      .filter((g) => g.orders.length > 0 && g.qty > 0)
      .sort(byDepartThenPlate);
  }, [rows, tripByCode, tab]);
  const { pageRows: pageGroups, pager: groupPager } = usePagedRows(
    vehicleGroups,
    "nhap-kho-luan-chuyen-xe",
  );
  const [groupLimit, setGroupLimit] = useState<Record<string, number>>({});

  /** Xe đang mang hàng tới VP đang xem — chỉ đếm đơn/kiện giao tới VP đó (hỗ trợ nhiều VP). */
  const inboundPlateSummary = useMemo(() => {
    if (isViewAllOffices(viewScope) || scopedCodes.length === 0) return [];
    const map = new Map<
      string,
      {
        key: string;
        plate: string;
        driver?: string;
        departAt?: string;
        orderCount: number;
        packageCount: number;
        orders: OrderX[];
        partner?: boolean;
      }
    >();
    for (const o of base) {
      if (!matchesPipelineTab(o, "TRANSFERRING", stageOf(o))) continue;
      if (!scopedCodes.some((c) => officeCodeEq(unloadTargetOffice(o), c))) continue;
      const remaining = Math.max(0, packageCount(o) - warehouseInSeqs(o).length);
      if (remaining <= 0) continue;
      const { key, plate } = plateOf(o, tripByCode);
      const trip = o.tripCode ? tripByCode.get(o.tripCode) : undefined;
      let g = map.get(key);
      if (!g) {
        g = {
          key,
          plate,
          driver: driverOf(o, trip),
          orderCount: 0,
          packageCount: 0,
          orders: [],
          partner: !!o.linehaulPartnerCode?.trim(),
        };
        map.set(key, g);
      }
      g.orders.push(o as OrderX);
      g.orderCount += 1;
      g.packageCount += remaining;
      if (o.linehaulPartnerCode?.trim()) g.partner = true;
      if (!g.driver) g.driver = driverOf(o, trip);
      const depart = trip?.departAt || o.departAt;
      if (depart && (!g.departAt || depart > g.departAt)) g.departAt = depart;
    }
    return [...map.values()].sort(byDepartThenPlate);
  }, [base, viewScope, scopedCodes, tripByCode]);

  const inboundTotals = useMemo(
    () => ({
      vehicles: inboundPlateSummary.length,
      orders: inboundPlateSummary.reduce((s, x) => s + x.orderCount, 0),
      packages: inboundPlateSummary.reduce((s, x) => s + x.packageCount, 0),
    }),
    [inboundPlateSummary],
  );

  const allChecked = rows.length > 0 && rows.every((r) => selected.has(r.code));
  const toggleAll = (v: boolean) => setSelected(v ? new Set(rows.map((r) => r.code)) : new Set());
  const toggle = (code: string, v: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (v) next.add(code);
      else next.delete(code);
      return next;
    });

  const move = (codes: string[], next: Stage, detail: string) => {
    if (!codes.length) return;
    const st = useStore.getState();
    const by = st.session?.username ?? "system";
    const at = new Date().toISOString();
    const targetStatus = STAGE_STATUS[next];
    let okCount = 0;
    for (const code of codes) {
      const o = st.orders.find((x) => x.code === code);
      if (!o) continue;

      // Đơn đang hoàn: chỉ đổi forwardStage, giữ status RETURNING tới khi POD → RETURNED.
      // BE setForwardStage ghi OrderEvent — trước đây chỉ patch local nên refresh mất lịch sử.
      if (o.status === "RETURNING") {
        void st.updateOrder(
          code,
          { stage: next, updatedAt: at } as Partial<Order>,
          { eventAction: next, eventDetail: `HOÀN · ${detail}` },
        );
        okCount++;
        continue;
      }

      // Status-changing pipeline steps must hit BE transition (not only local + forwardStage).
      if (
        targetStatus &&
        o.status !== targetStatus &&
        (targetStatus === "OUT_FOR_DELIVERY" ||
          targetStatus === "FAILED_DELIVERY" ||
          targetStatus === "AT_DEST")
      ) {
        const tr = st.transitionOrder(code, targetStatus, next, detail);
        if (!tr.ok) {
          toast.error(`${code}: ${tr.error}`);
          continue;
        }
        // BE transition tự đặt forwardStage theo trạng thái; gọi forward-stage song song sẽ bị lần lưu đó ghi đè.
        useStore.setState((s) => ({
          orders: s.orders.map((x) => (x.code === code ? { ...x, stage: next, updatedAt: at } : x)),
        }));
        okCount++;
        continue;
      }

      st.updateOrder(code, {
        stage: next,
        status: targetStatus,
        updatedAt: at,
        ...(next === "WH_IN" && !o.pickedUpAt ? { pickedUpAt: at } : {}),
        events: [...(o.events ?? []), { at, by, action: next, detail }],
      } as Partial<Order>);
      st.audit({ action: next, entityType: "order", entityId: code, detail });
      okCount++;
    }
    setSelected(new Set());
    if (okCount) {
      if (TABS.some((t) => t.key === next)) setTab(next);
      toast.success(`${detail} · ${okCount} đơn`);
      void refreshOrdersNow();
    }
  };

  // Giao thành công phải qua bước ảnh POD (dialog) → transitionOrder action "POD"
  // → pushOrderTransition gọi POST /api/orders/{code}/pod (DELIVERED hoặc RETURNED nếu đang hoàn).
  const deliver = (codes: string[]) => {
    const st = useStore.getState();
    const live = codes.filter((code) => {
      const o = st.orders.find((x) => x.code === code);
      return o && o.status !== "DELIVERED" && o.status !== "RETURNED";
    });
    const pending = live.filter(
      (code) =>
        !ahamovePodBlocked(
          st.orders.find((x) => x.code === code),
          session?.role,
        ),
    );
    if (pending.length < live.length) {
      toast.warning(
        `Bỏ qua ${live.length - pending.length} đơn đang giao qua Ahamove — tự giao thành công khi Ahamove báo về`,
      );
    }
    if (!pending.length) {
      if (pending.length === live.length)
        toast.error("Không có đơn cần giao (đã giao/hoàn hoặc không tìm thấy)");
      return;
    }
    setPodCodes(pending);
    setPodOpen(true);
  };

  const fail = (codes: string[]) => {
    const st = useStore.getState();
    const running = codes.filter((code) => {
      const o = st.orders.find((x) => x.code === code);
      return (
        (o?.partnerCode === "AHAMOVE" || o?.partnerCode === "GRAB") &&
        !!o.partnerOrderId &&
        !!o.partnerStatus &&
        !["CANCELLED", "COMPLETED", "FAILED"].includes(o.partnerStatus.toUpperCase())
      );
    });
    if (running.length) {
      toast.error(
        `${running.join(", ")} đang giao đối tác — hủy chuyến đối tác trước khi báo giao không thành công`,
      );
    }
    const rest = codes.filter((c) => !running.includes(c));
    if (rest.length) move(rest, "FAILED", "Giao không thành công, trả về bưu cục");
  };

  /** Giao thất bại → Nhập kho giao (AT_DEST): chờ bàn giao shipper / book Ahamove giao lại; BE gọi Auto Call lại.
   *  Đơn hoàn (RETURNING) cùng tab: chỉ đổi forwardStage → DEST_WH_IN, giữ RETURNING. */
  const redeliverIn = (codes: string[]) => {
    const st = useStore.getState();
    const at = new Date().toISOString();
    let okCount = 0;
    let skipped = 0;
    for (const code of codes) {
      const o = st.orders.find((x) => x.code === code);
      if (!o) {
        skipped++;
        continue;
      }
      const detail = "Nhập kho giao lại — chờ bàn giao giao lại";
      // Đơn đang hoàn nằm tab giao thất bại: không transition status (vẫn RETURNING).
      if (o.status === "RETURNING") {
        void st.updateOrder(
          code,
          { stage: "DEST_WH_IN", updatedAt: at } as Partial<Order>,
          { eventAction: "REDELIVER_IN", eventDetail: `HOÀN · ${detail}` },
        );
        okCount++;
        continue;
      }
      if (o.status !== "FAILED_DELIVERY") {
        skipped++;
        continue;
      }
      const tr = st.transitionOrder(code, "AT_DEST", "REDELIVER_IN", detail);
      if (!tr.ok) {
        toast.error(`${code}: ${tr.error}`);
        continue;
      }
      useStore.setState((s) => ({
        orders: s.orders.map((x) =>
          x.code === code ? { ...x, stage: "DEST_WH_IN", updatedAt: at } : x,
        ),
      }));
      okCount++;
    }
    setSelected(new Set());
    if (okCount) {
      toast.success(`Đã nhập kho giao lại ${okCount} đơn · chờ bàn giao ở tab Nhập kho giao`);
      setTab("DEST_WH_IN");
      void refreshOrdersNow();
    } else if (skipped || codes.length) {
      toast.error(
        "Không nhập kho giao lại được — chỉ áp dụng đơn giao thất bại hoặc đơn đang hoàn ở tab này",
      );
    }
  };

  /** Giao thất bại → Giao thành công (POD + lý do bắt buộc). Chỉ Admin / Điều phối. */
  const canDeliverFromFailed =
    tab === "FAILED" && (session?.role === "AD" || session?.role === "DH");
  /** Quên quét giao khách / Ahamove mất callback: Admin giao thành công bù từ Nhập kho giao. */
  const canCatchUpDeliver = tab === "DEST_WH_IN" && session?.role === "AD";
  /** Đơn HOÀN ở Nhập kho giao: AD/DH POD trả người gửi → RETURNED (trước đây chỉ AD «giao bù», ĐP dễ bỏ sót). */
  const canCompleteReturnPod =
    tab === "DEST_WH_IN" && (session?.role === "AD" || session?.role === "DH");
  const selectedReturning = useMemo(() => {
    if (!canCompleteReturnPod || selected.size === 0) return [] as string[];
    const st = useStore.getState();
    return [...selected].filter((code) => st.orders.find((x) => x.code === code)?.status === "RETURNING");
  }, [canCompleteReturnPod, selected, orders]);

  /** Chuyển hoàn về người gửi — POST /return-start; giữ forwardStage trên pipeline chung. */
  const canStartReturn = tab === "WH_IN" || tab === "DEST_WH_IN" || tab === "FAILED";
  const canPressReturn = canStartReturn && (session?.role === "AD" || session?.role === "DH");

  const startReturn = (codes: string[], reason: string) => {
    if (!codes.length || !canPressReturn) return;
    const why = reason.trim();
    if (!why) {
      toast.error("Nhập lý do hoàn về người gửi");
      return;
    }
    const st = useStore.getState();
    const context =
      tab === "FAILED"
        ? "Giao thất bại, chuyển hoàn về người gửi"
        : tab === "DEST_WH_IN"
          ? "Huỷ giao từ nhập kho giao, chuyển hoàn về người gửi"
          : "Huỷ giao từ nhập kho gửi, chuyển hoàn về người gửi";
    const detail = `${context} · ${why}`.slice(0, 255);
    let okCount = 0;
    for (const code of codes) {
      const o = st.orders.find((x) => x.code === code);
      if (!o || o.status === "RETURNING" || o.status === "RETURNED") continue;
      // Case A: WH_IN → DEST_WH_IN; Case B: → WH_IN (chiều hoàn).
      const nextStage: Stage = tab === "WH_IN" ? "DEST_WH_IN" : "WH_IN";
      st.updateOrder(
        code,
        {
          status: "RETURNING",
          returnStage: "RETURN_PENDING",
          stage: nextStage,
          codAmount: 0,
          codFee: 0,
          // Rời chuyến chiều đi khi bắt đầu hoàn (Case A/B đều về kho).
          tripCode: undefined,
        } as Partial<Order>,
        { eventAction: "RETURN_START", eventDetail: detail },
      );
      st.audit({ action: "RETURN_START", entityType: "order", entityId: code, detail });
      okCount++;
    }
    setSelected(new Set());
    if (okCount) {
      toast.success(`Đã chuyển hoàn ${okCount} đơn · theo dõi trên nhập kho (tag HOÀN)`);
      if (tab === "WH_IN") setTab("DEST_WH_IN");
      else setTab("WH_IN");
      void refreshOrdersNow();
    }
  };

  const askStartReturn = (codes: string[]) => {
    const pending = codes.filter((code) => {
      const o = useStore.getState().orders.find((x) => x.code === code);
      return o && o.status !== "RETURNING" && o.status !== "RETURNED";
    });
    if (!pending.length) {
      toast.error("Không có đơn cần chuyển hoàn");
      return;
    }
    setReturnStartCodes(pending);
    setReturnStartOpen(true);
  };

  /** Admin: huỷ hoàn khi còn ở kho đầu (WH_IN / DEST_WH_IN) — hoàn nhầm tại kho gửi hay nằm tab Nhập kho. */
  const canCancelReturn = (tab === "WH_IN" || tab === "DEST_WH_IN") && session?.role === "AD";
  const isCancelableReturn = (o: Order | undefined) =>
    !!o && o.status === "RETURNING" && (stageOf(o) === "WH_IN" || stageOf(o) === "DEST_WH_IN");
  /** Đợi trung chuyển + Hàng trên xe: DH/AD gỡ đơn khỏi xe (về nhập kho gửi). */
  const canUnassignTransferring = tab === "TRANSFERRING" && canAssignOnWeb;
  const canUnassignTrip = tab === "TRANSFER_PENDING" || canUnassignTransferring;
  const cancelReturn = async (codes: string[]) => {
    if (!canCancelReturn || !codes.length) return;
    const pending = codes.filter((code) =>
      isCancelableReturn(useStore.getState().orders.find((x) => x.code === code)),
    );
    if (!pending.length) {
      toast.error("Chỉ huỷ được đơn đang hoàn còn ở nhập kho gửi / nhập kho (chưa lên xe)");
      return;
    }
    if (!(await askConfirm(`Huỷ hoàn ${pending.length} đơn? Đơn sẽ về tab trước khi bấm hoàn.`)))
      return;

    const domain = await import("@/lib/api/domain-api");
    let ok = 0;
    let lastStage: Stage | null = null;
    for (const code of pending) {
      try {
        const dto = await domain.returnCancel(code, "Huỷ hoàn (admin)");
        const mapped = domain.mapOrder(dto as OrderSummary);
        const restored = (mapped.stage as Stage | undefined) ?? null;
        const at = new Date().toISOString();
        const by = useStore.getState().session?.username ?? "system";
        useStore.setState((st) => ({
          orders: st.orders.map((o) =>
            o.code === code
              ? {
                  ...o,
                  ...mapped,
                  returnStage: undefined,
                  updatedAt: at,
                  events: [
                    ...(o.events ?? []),
                    { at, by, action: "RETURN_CANCEL", detail: "Huỷ hoàn (admin)" },
                  ],
                }
              : o,
          ),
        }));
        useStore.getState().audit({
          action: "RETURN_CANCEL",
          entityType: "order",
          entityId: code,
          detail: restored ? `→ ${restored}` : "Huỷ hoàn",
        });
        if (restored) lastStage = restored;
        ok++;
      } catch (e: unknown) {
        toast.error(e instanceof Error ? e.message : `Không huỷ hoàn được ${code}`);
      }
    }
    setSelected(new Set());
    if (ok) {
      toast.success(`Đã huỷ hoàn ${ok} đơn`);
      if (lastStage && TABS.some((t) => t.key === lastStage)) setTab(lastStage);
      void refreshOrdersNow();
    }
  };

  /** AD/DH ở nhập kho gửi: sửa / thêm / nhân bản / xóa kiện (đơn chưa lên xe). */
  const canEditPackagesHere =
    tab === "WH_IN" &&
    (session?.role === "AD" || session?.role === "DH") &&
    canWrite(session?.role, "nhap-kho-luan-chuyen");
  const packagesEditable = (o: Order) =>
    canEditPackagesHere && !o.tripCode && orderEditableFields(o, session?.role).packages;
  const packageActions = usePackageActions();

  /** Admin: huỷ đơn tại nhập kho gửi (chưa lên xe, không phải đơn hoàn). */
  const canCancelOrder = tab === "WH_IN" && session?.role === "AD";
  const isCancellable = (o: Order | undefined) =>
    Boolean(o) && (o!.status === "CONFIRMED" || o!.status === "WAITING");
  const [cancelCodes, setCancelCodes] = useState<string[]>([]);
  const cancelHasTransfer = cancelCodes.some(
    (c) => orders.find((o) => o.code === c)?.transferPaidAt,
  );
  const askCancelOrders = (codes: string[]) => {
    const pending = codes.filter((c) =>
      isCancellable(useStore.getState().orders.find((x) => x.code === c)),
    );
    if (!pending.length) {
      toast.error("Không có đơn huỷ được (đơn hoàn / đã lên xe không huỷ ở đây)");
      return;
    }
    setCancelCodes(pending);
  };
  const canRequestCancel = tab === "WH_IN" && session?.role === "DH";
  const isCancelRequestable = (o: Order | undefined) =>
    Boolean(o) && o!.status === "CONFIRMED" && !o!.tripCode;
  const [cancelRequestCodes, setCancelRequestCodes] = useState<string[]>([]);
  const cancelRequestHasTransfer = cancelRequestCodes.some(
    (c) => orders.find((o) => o.code === c)?.transferPaidAt,
  );
  const askCancelRequest = (codes: string[]) => {
    const pending = codes.filter((c) =>
      isCancelRequestable(useStore.getState().orders.find((x) => x.code === c)),
    );
    if (!pending.length) {
      toast.error("Không có đơn gửi yêu cầu huỷ được (đơn hoàn / đã gán xe không huỷ ở đây)");
      return;
    }
    setCancelRequestCodes(pending);
  };
  const sendCancelRequests = async (codes: string[], reason: string) => {
    if (!canRequestCancel) return;
    const domain = await import("@/lib/api/domain-api");
    const sent = new Set<string>();
    for (const code of codes) {
      try {
        await domain.openIssue(code, "CANCEL_REQUEST", reason);
        sent.add(code);
      } catch (e: unknown) {
        toast.error(e instanceof Error ? e.message : `Không gửi được yêu cầu huỷ ${code}`);
      }
    }
    setSelected(new Set());
    if (sent.size) {
      useStore.setState((st) => ({ orders: st.orders.filter((o) => !sent.has(o.code)) }));
      toast.success(`Đã gửi yêu cầu huỷ ${sent.size} đơn · đơn tạm ẩn tới khi admin duyệt`);
    }
  };

  const cancelOrders = async (codes: string[], reason: string) => {
    if (!canCancelOrder) return;
    const detail = `Huỷ từ nhập kho gửi · ${reason}`.slice(0, 255);
    const domain = await import("@/lib/api/domain-api");
    let ok = 0;
    for (const code of codes) {
      try {
        if (isApiEnabled()) await domain.transitionOrderApi(code, "CANCELLED", "CANCEL", detail);
        const at = new Date().toISOString();
        const by = useStore.getState().session?.username ?? "system";
        useStore.setState((st) => ({
          orders: st.orders.map((o) =>
            o.code === code
              ? {
                  ...o,
                  status: "CANCELLED",
                  stage: undefined,
                  updatedAt: at,
                  events: [...(o.events ?? []), { at, by, action: "CANCEL", detail }],
                }
              : o,
          ),
        }));
        useStore
          .getState()
          .audit({ action: "CANCEL", entityType: "order", entityId: code, detail });
        ok++;
      } catch (e: unknown) {
        toast.error(e instanceof Error ? e.message : `Không huỷ được ${code}`);
      }
    }
    setSelected(new Set());
    if (ok) {
      toast.success(`Đã huỷ ${ok} đơn · xem ở màn Đơn huỷ`);
      void refreshOrdersNow();
    }
  };

  const activeTab = TABS.find((t) => t.key === tab)!;

  const [podOpen, setPodOpen] = useState(false);
  const [podCodes, setPodCodes] = useState<string[]>([]);
  const [returnStartOpen, setReturnStartOpen] = useState(false);
  const [returnStartCodes, setReturnStartCodes] = useState<string[]>([]);

  const [assignOpen, setAssignOpen] = useState(false);
  const [assignCodes, setAssignCodes] = useState<string[]>([]);
  const [assignPick, setAssignPick] = useState<AssignVehiclePick>(null);
  const [reassignFrom, setReassignFrom] = useState<string | null>(null);
  const [unassigning, setUnassigning] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const assigningRef = useRef(false);

  const assignRows = useMemo(
    () => orders.filter((o) => assignCodes.includes(o.code)),
    [orders, assignCodes],
  );

  const assignPresetBranch = useMemo(() => {
    const vals = [...new Set(assignRows.map((o) => (o.route || "").trim()).filter(Boolean))];
    return vals[0] ?? "";
  }, [assignRows]);
  const assignPresetItinerary = useMemo(() => {
    const vals = [...new Set(assignRows.map((o) => (o.itinerary || "").trim()).filter(Boolean))];
    return vals[0] ?? "";
  }, [assignRows]);

  const confirmAssign = async () => {
    if (assigningRef.current) return;
    if (!assignPick) {
      toast.error("Vui lòng chọn xe");
      return;
    }
    assigningRef.current = true;
    setAssigning(true);
    try {
      const domain = await import("@/lib/api/domain-api");
      const { syncOrdersFromApi, syncTripsFromApi, resolveOfficeCodeStrict } =
        await import("@/lib/api/sync");
      const sessionOffice = assignedOfficeCode(
        resolveViewOffice(useStore.getState().session, useStore.getState().viewOffice),
      );
      // Toàn hệ thống / multi-VP: lấy VP gửi của đơn đang gán (không phụ thuộc offices[0]).
      const fromOrderOffice =
        assignRows
          .map((o) => resolveOfficeCodeStrict(o.fromOffice) || (o.fromOffice || "").trim())
          .find((c) => !!c) || "";
      const officeCode =
        (sessionOffice && sessionOffice !== "ALL"
          ? resolveOfficeCodeStrict(sessionOffice) || sessionOffice
          : null) ||
        fromOrderOffice ||
        useStore.getState().offices[0]?.code ||
        "";
      if (!officeCode) {
        toast.error(
          useStore.getState().offices.length === 0
            ? "Danh sách văn phòng chưa tải — F5 rồi thử lại"
            : "Không xác định được VP gửi của đơn để tạo chuyến",
        );
        return;
      }
      const partnerAssign = assignRows.some((o) => !!o.linehaulPartnerCode);
      const plateRaw =
        assignPick.tab === "vthk"
          ? realVehiclePlate(assignPick.trip.vehiclePlate)
          : assignPick.plate;
      // Xe đối tác có thể chỉ có ký hiệu (HTP-01) — dùng làm BKS trên chuyến.
      const plate =
        plateRaw?.trim() ||
        (partnerAssign
          ? assignRows.find((o) => o.linehaulPartnerCode)?.linehaulPartnerCode || "DOI-TAC"
          : "");
      const driverName =
        assignPick.tab === "vthk"
          ? realDriverName(assignPick.trip.assignDriverName) ||
            realDriverName(assignPick.trip.driverName)
          : realDriverName(assignPick.driver);
      const routeCode = await resolveTripRouteCode({
        branchName: assignPick.branchName,
        routeHint: assignPick.tab === "vthh" ? assignPick.route : undefined,
        orders: assignRows.map((o) => ({
          fromOffice: o.fromOffice,
          toOffice: o.toOffice || o.finalToOffice || o.hubOffice,
          hubOffice: o.hubOffice,
        })),
      });
      const itineraryLabel =
        tripItineraryLabel(assignPick) ||
        (partnerAssign
          ? assignRows.find((o) => o.linehaulDestLabel)?.linehaulDestLabel ||
            assignRows.find((o) => o.linehaulPartnerCode)?.linehaulPartnerCode ||
            "Đối tác"
          : "");
      if (!routeCode) {
        toast.error("Không xác định được tuyến cho xe đã chọn");
        return;
      }
      // Xe đối tác Master có thể chỉ có ký hiệu, không có biển số VN.
      if (assignPick.tab === "vthh" && !plate?.trim() && !partnerAssign) {
        toast.error("Xe đã chọn chưa có biển số");
        return;
      }

      const listed = plate
        ? await domain.listTrips({ keyword: plate, size: 50 }).catch(() => [])
        : [];
      const match = pickDepartMatch(assignPick);
      const existing = plate
        ? (findOpenTripByPlate(listed, plate, match) ??
          findOpenTripByPlate(useStore.getState().trips, plate, match))
        : undefined;

      const trip =
        existing ??
        (await domain.createTrip({
          officeCode,
          routeCode,
          ...(itineraryLabel ? { itineraryLabel } : {}),
          ...(plate ? { vehiclePlate: plate } : {}),
          // Xe Master đối tác (id âm) không có Vehicle BE — bỏ vehicleId.
          vehicleId:
            assignPick.tab === "vthh" && assignPick.vehicleId != null && assignPick.vehicleId > 0
              ? assignPick.vehicleId
              : undefined,
          ...(partnerAssign ? { partnerTruck: true } : {}),
          ...(driverName ? { driverName } : {}),
          ...tripAuditFields(assignPick),
          departAt: assignPick.tab === "vthk" ? assignPick.trip.departAt : assignPick.departAt,
        }));
      await domain.assignOrdersToTrip(trip.code, assignCodes, itineraryLabel, driverName);
      const at = new Date().toISOString();
      const assigned = new Set(assignCodes);
      const tripForStore = {
        ...trip,
        bks: realVehiclePlate(trip.bks) || plate,
        driver: driverName || realDriverName(trip.driver),
        route: itineraryLabel || trip.route,
      };
      useStore.setState((st) => ({
        trips: [tripForStore, ...st.trips.filter((t) => t.code !== trip.code)],
        orders: st.orders.map((o) =>
          assigned.has(o.code)
            ? {
                ...o,
                stage: "TRANSFER_PENDING",
                tripCode: trip.code,
                vehiclePlate: realVehiclePlate(tripForStore.bks) || o.vehiclePlate,
                driverName: realDriverName(tripForStore.driver) || o.driverName,
                departAt: tripForStore.departAt || o.departAt,
                updatedAt: at,
              }
            : o,
        ),
      }));
      await Promise.all([syncOrdersFromApi(), syncTripsFromApi()]);
      useStore.setState((st) => ({
        trips: st.trips.some((t) => t.code === tripForStore.code)
          ? st.trips.map((t) =>
              t.code === tripForStore.code
                ? {
                    ...t,
                    bks: realVehiclePlate(t.bks) || tripForStore.bks,
                    driver: realDriverName(t.driver) || tripForStore.driver,
                    route: tripForStore.route || t.route,
                  }
                : t,
            )
          : [tripForStore, ...st.trips],
      }));
      setAssignOpen(false);
      setSelected(new Set());
      setTab("TRANSFER_PENDING");
      const verb = reassignFrom ? "chuyển" : "gán";
      toast.success(
        plate
          ? `Đã ${verb} ${assignCodes.length} đơn sang xe ${plate}`
          : `Đã ${verb} ${assignCodes.length} đơn lên chuyến (chưa có BKS/tài xế)`,
      );
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Không gán được chuyến trên máy chủ");
    } finally {
      assigningRef.current = false;
      setAssigning(false);
    }
  };

  const unassignFromTrip = async (codes: string[]) => {
    if (!codes.length || unassigning) return;
    if (tab === "TRANSFERRING" && !canAssignOnWeb) {
      toast.error("Không có quyền gỡ đơn đang trên xe");
      return;
    }
    const candidates = orders.filter((o) => codes.includes(o.code) && o.tripCode);
    if (!candidates.length) {
      toast.error("Các đơn đã chọn chưa được gán chuyến");
      return;
    }
    if (
      tab === "TRANSFERRING" &&
      !(await askConfirm(
        `Gỡ ${candidates.length} đơn khỏi xe?\nĐơn sẽ về tab Nhập kho gửi (có thể gán lại lên xe khác).`,
      ))
    ) {
      return;
    }

    setUnassigning(true);
    try {
      const domain = await import("@/lib/api/domain-api");
      const { syncOrdersFromApi, syncTripsFromApi } = await import("@/lib/api/sync");
      const results = await Promise.allSettled(
        candidates.map((o) => domain.removeOrderFromTrip(o.tripCode!, o.code)),
      );
      const removed = new Set(
        candidates.filter((_, index) => results[index].status === "fulfilled").map((o) => o.code),
      );
      const failed = candidates.length - removed.size;
      const at = new Date().toISOString();

      if (removed.size) {
        useStore.setState((st) => ({
          orders: st.orders.map((o) =>
            removed.has(o.code) ? { ...o, stage: "WH_IN", tripCode: undefined, updatedAt: at } : o,
          ),
        }));
      }

      await Promise.all([syncOrdersFromApi(), syncTripsFromApi()]);
      setSelected(new Set());
      if (removed.size) {
        toast.success(`Đã gỡ ${removed.size} đơn khỏi xe`);
        if (tab === "TRANSFERRING") setTab("WH_IN");
      }
      if (failed) toast.error(`${failed} đơn không gỡ được khỏi xe`);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Không gỡ được đơn khỏi xe");
    } finally {
      setUnassigning(false);
    }
  };

  const canReassign = tab === "TRANSFER_PENDING" && canAssignOnWeb;
  const openReassign = (codes: string[], fromPlate?: string) => {
    const pending = orders
      .filter((o) => codes.includes(o.code) && o.tripCode && stageOf(o) === "TRANSFER_PENDING")
      .map((o) => o.code);
    if (!pending.length) {
      toast.error("Chỉ chuyển xe được đơn đang Đợi trung chuyển giao");
      return;
    }
    setAssignCodes(pending);
    setAssignPick(null);
    setReassignFrom(fromPlate ?? "");
    setAssignOpen(true);
  };

  const runAction = (codes: string[]) => {
    if (!codes.length) return;
    if (tab === "TRANSFERRING") return;
    if (tab === "WH_IN") {
      if (!canAssignOnWeb) {
        toast.info("Gán lên xe trên app Lên hàng. Admin / điều phối vẫn gán được tại đây.");
        return;
      }
      setAssignCodes(codes);
      setAssignPick(null);
      setReassignFrom(null);
      setAssignOpen(true);
      return;
    }

    if (tab === "DELIVERING") return deliver(codes);
    if (tab === "FAILED") return redeliverIn(codes);
    if (HANDOVER_TABS.has(tab)) {
      if (codes.length !== 1) return;
      const o = orders.find((x) => x.code === codes[0]);
      if (!o || !orderNeedsShipperAssign(o)) {
        toast.error("Chỉ bàn giao shipper cho đơn lấy tận nơi hoặc giao tận nơi");
        return;
      }
      setShipperCode(codes[0]);
      return;
    }
    if (activeTab.next) move(codes, activeTab.next, activeTab.label + " → " + activeTab.action);
  };

  const assignInternal = async (o: OrderX, { shipper, note }: InternalAssign) => {
    const who = `${shipper.fullName}${shipper.phone ? ` · ${shipper.phone}` : ""}`;
    if (isApiEnabled() && (o.status === "AT_DEST" || o.status === "FAILED_DELIVERY")) {
      await assignShipper(o.code, {
        mode: "INTERNAL",
        shipperId: shipper.id,
        note: note || undefined,
      });
      toast.success(`Đã bàn giao ${o.code} cho ${who}`);
      setSelected(new Set());
      setTab("DELIVERING");
      void refreshOrdersNow();
      return true;
    }
    // Đơn đang hoàn chỉ đổi bước (giữ RETURNING) — đi luồng cũ, ghi tên shipper vào lịch sử.
    move(
      [o.code],
      "DELIVERING",
      `${activeTab.label} → Bàn giao shipper ${who}${note ? ` — ${note}` : ""}`,
    );
    return true;
  };

  const assignExternal = async (o: OrderX, { feeListed, feeActual, note }: ExternalAssign) => {
    if (isApiEnabled() && (o.status === "AT_DEST" || o.status === "FAILED_DELIVERY")) {
      await assignShipper(o.code, {
        mode: "EXTERNAL",
        partnerFeeAmount: feeActual,
        note: note || undefined,
      });
      toast.success(
        `Đã bàn giao ${o.code} cho shipper ngoài — trả ${feeActual.toLocaleString("vi-VN")}đ (cước ${feeListed.toLocaleString("vi-VN")}đ)`,
      );
      setSelected(new Set());
      setTab("DELIVERING");
      void refreshOrdersNow();
      return true;
    }
    move(
      [o.code],
      "DELIVERING",
      `${activeTab.label} → Shipper ngoài · trả ${feeActual.toLocaleString("vi-VN")}đ${note ? ` — ${note}` : ""}`,
    );
    return true;
  };

  const canAhamove = isApiEnabled() && canWrite(session?.role, "nhap-kho-luan-chuyen");
  const selectedOne = selected.size === 1 ? orders.find((o) => selected.has(o.code)) : undefined;
  const ahamoveRunning =
    !!selectedOne?.partnerStatus &&
    !["CANCELLED", "COMPLETED", "FAILED"].includes(selectedOne.partnerStatus.toUpperCase());
  const ahamoveCancellable =
    (selectedOne?.partnerCode === "AHAMOVE" || selectedOne?.partnerCode === "GRAB") &&
    !!selectedOne.partnerOrderId &&
    (selectedOne.status === "AT_DEST" ||
      selectedOne.status === "OUT_FOR_DELIVERY" ||
      (selectedOne.status === "FAILED_DELIVERY" && ahamoveRunning));
  const cancelAhamove = async (o: OrderX) => {
    const grab = o.partnerCode === "GRAB";
    if (
      !(await askConfirm(
        `Hủy đơn ${grab ? "Grab" : "Ahamove"} của ${o.code}? Chỉ hủy được khi tài xế chưa lấy hàng.`,
      ))
    )
      return;
    setAhamoveCancelling(true);
    try {
      if (grab) await grabCancel(o.code, "CPN hủy giao Grab");
      else await ahamoveCancel(o.code, "CPN hủy giao Ahamove");
      toast.success(`Đã hủy ${grab ? "Grab" : "Ahamove"} — ${o.code} chuyển Giao thất bại`);
      setSelected(new Set());
      void refreshOrdersNow();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Hủy Ahamove thất bại");
    } finally {
      setAhamoveCancelling(false);
    }
  };

  const canCatchUpCall =
    tab === "DEST_WH_IN" && isApiEnabled() && canWrite(session?.role, "nhap-kho-luan-chuyen");
  const [catchUp, setCatchUp] = useState<AutoCallCatchUpResult | null>(null);
  const [catchUpOpen, setCatchUpOpen] = useState(false);
  const [catchUpBusy, setCatchUpBusy] = useState(false);
  const previewCatchUp = async () => {
    const codes = selected.size > 0 ? [...selected] : rows.map((r) => r.code);
    if (!codes.length) return;
    setCatchUpBusy(true);
    try {
      const r = await autoCallCatchUp(codes, true);
      if (!r.eligible.length) {
        toast.info("Không có đơn nào cần gọi bù — các đơn đã được gọi hoặc đang hẹn gọi");
        return;
      }
      setCatchUp(r);
      setCatchUpOpen(true);
    } catch (e) {
      toast.error((e as Error)?.message || "Không kiểm tra được đơn cần gọi bù");
    } finally {
      setCatchUpBusy(false);
    }
  };
  const confirmCatchUp = async () => {
    if (!catchUp || !catchUp.eligible.length) return;
    setCatchUpBusy(true);
    try {
      const r = await autoCallCatchUp(catchUp.eligible, false);
      const parts = [
        r.sent ? `đã gửi ${r.sent} cuộc gọi` : "",
        r.scheduled ? `hẹn ${r.scheduled} cuộc vào khung giờ gọi` : "",
        r.skipped.length ? `bỏ qua ${r.skipped.length} đơn` : "",
      ].filter(Boolean);
      toast.success(`Gọi bù: ${parts.join(", ") || "không có đơn nào"}`);
      setCatchUpOpen(false);
      setSelected(new Set());
      void refreshOrdersNow();
    } catch (e) {
      toast.error((e as Error)?.message || "Gọi bù thất bại");
    } finally {
      setCatchUpBusy(false);
    }
  };
  const catchUpSkipSummary = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of catchUp?.skipped ?? []) m.set(s.reason, (m.get(s.reason) ?? 0) + 1);
    return [...m.entries()];
  }, [catchUp]);

  const showCounterOffice = COUNTER_OFFICE_TABS.has(tab);
  const counterLabel = isDestPipelineTab(tab) ? "VP gửi" : "VP nhận";
  const counterOfficeValue = counterOfficeOf(tab);
  const clearPageFilters = useCallback(() => {
    setCounterOffice((prev) => ({ ...prev, [tab]: "" }));
    setSelected(new Set());
  }, [tab]);
  const pageFilterNode = useMemo(
    () =>
      showCounterOffice ? (
        <label className="field" title={`Lọc theo ${counterLabel}`}>
          <span className="l">{counterLabel}</span>
          <SearchableSelect
            value={counterOfficeValue}
            onValueChange={(v) => {
              setCounterOffice((prev) => ({ ...prev, [tab]: v }));
              setSelected(new Set());
            }}
            allowClear
            clearLabel={`Tất cả ${counterLabel}`}
            placeholder={`Tất cả ${counterLabel}`}
            options={offices.map((o) => ({ value: o.code, label: o.name }))}
          />
        </label>
      ) : null,
    [showCounterOffice, counterLabel, counterOfficeValue, tab, offices],
  );
  useRegisterPageFilters(pageFilterNode, {
    activeCount: showCounterOffice && counterOfficeValue ? 1 : 0,
    clear: clearPageFilters,
  });

  /** Icon tab — khớp design-ref NhapKho.dc.html (TI). */
  const tabIcons: Partial<Record<Stage, string>> = {
    PICKED: "move_to_inbox",
    WH_IN: "inventory_2",
    TRANSFER_PENDING: "sync_alt",
    TRANSFERRING: "local_shipping",
    DEST_WH_IN: "warehouse",
    DELIVERING: "delivery_dining",
    FAILED: "assignment_late",
  };

  return (
    <div className="m3-page stack" style={{ gap: 16 }}>
      <M3PageHeader title={activeTab.label} description={activeTab.hint} />

      <StageTabRow>
        {TABS.map((t) => (
          <StageTabButton
            key={t.key}
            active={t.key === tab}
            onClick={() => {
              setTab(t.key);
              setSelected(new Set());
              setVehicleSheetKey(null);
            }}
          >
            <span className="ms" aria-hidden="true">
              {tabIcons[t.key] ?? "inventory_2"}
            </span>
            {t.label}
            <span className="count num">{counts[t.key] ?? 0}</span>
          </StageTabButton>
        ))}
      </StageTabRow>

      <Section
        title={
          tab === "TRANSFERRING" || tab === "TRANSFER_PENDING"
            ? `${activeTab.label} (${vehicleGroups.length} xe · ${rows.length} đơn)${loadingMore}`
            : `${activeTab.label} (${rows.length})${loadingMore}`
        }
        right={
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 4 }}>
            <FilterLoadingChip
              loading={ordersRefreshing}
              label={ordersLoad.firstPageReady ? "Đang tải thêm…" : "Đang tải đơn…"}
            />
            {tab === "TRANSFERRING" && scopedCodes.length > 0 ? (
              <button
                type="button"
                className="btn tonal"
                onClick={() => setInboundPlatesOpen(true)}
              >
                Xe đang tới ({inboundTotals.vehicles} BKS · {inboundTotals.orders} đơn ·{" "}
                {inboundTotals.packages} kiện)
              </button>
            ) : null}
            {tab !== "TRANSFERRING" && tab === "DELIVERING" && (
              <button
                type="button"
                className="btn ghost"
                disabled={selected.size === 0}
                onClick={() => fail([...selected])}
              >
                Giao thất bại ({selected.size})
              </button>
            )}
            {tab === "DEST_WH_IN" && (
              <label
                className="lab"
                style={{ display: "inline-flex", alignItems: "center", gap: 8, cursor: "pointer" }}
              >
                <input
                  className="check"
                  type="checkbox"
                  checked={homeOnly}
                  onChange={(e) => {
                    setHomeOnly(e.target.checked);
                    setSelected(new Set());
                  }}
                />
                Giao tận nơi ({homeCount})
              </label>
            )}
            {tab !== "TRANSFERRING" && canPressReturn && (
              <button
                type="button"
                className="btn ghost"
                disabled={
                  selected.size === 0 ||
                  ![...selected].some((c) => {
                    const o = orders.find((x) => x.code === c);
                    return o && o.status !== "RETURNING" && o.status !== "RETURNED";
                  })
                }
                onClick={() => askStartReturn([...selected])}
              >
                Hoàn người gửi ({selected.size})
              </button>
            )}
            {tab !== "TRANSFERRING" && canCancelReturn && (
              <button
                type="button"
                className="btn text"
                disabled={
                  selected.size === 0 ||
                  ![...selected].some((c) => isCancelableReturn(orders.find((x) => x.code === c)))
                }
                onClick={() => void cancelReturn([...selected])}
              >
                Huỷ hoàn ({selected.size})
              </button>
            )}
            {canCancelOrder && (
              <button
                type="button"
                className="btn text"
                disabled={
                  selected.size === 0 ||
                  ![...selected].some((c) => isCancellable(orders.find((x) => x.code === c)))
                }
                onClick={() => askCancelOrders([...selected])}
              >
                Huỷ đơn ({selected.size})
              </button>
            )}
            {canRequestCancel && (
              <button
                type="button"
                className="btn text"
                disabled={
                  selected.size === 0 ||
                  ![...selected].some((c) => isCancelRequestable(orders.find((x) => x.code === c)))
                }
                onClick={() => askCancelRequest([...selected])}
              >
                Yêu cầu huỷ ({selected.size})
              </button>
            )}
            {canCatchUpCall && (
              <button
                type="button"
                className="btn tonal"
                disabled={catchUpBusy || rows.length === 0}
                title="Gọi Auto Call cho đơn chưa được gọi (vd. nhập kho lúc Auto Call tắt / lỗi). Không chọn đơn = kiểm tra cả danh sách đang lọc."
                onClick={() => void previewCatchUp()}
              >
                {catchUpBusy && !catchUpOpen
                  ? "Đang kiểm tra…"
                  : selected.size > 0
                    ? `Gọi Auto Call bù (${selected.size})`
                    : "Gọi Auto Call bù"}
              </button>
            )}
            {canAhamove &&
              (tab === "DEST_WH_IN" || tab === "DELIVERING" || tab === "FAILED") &&
              ahamoveCancellable && (
                <button
                  type="button"
                  className="btn text"
                  disabled={ahamoveCancelling}
                  onClick={() => selectedOne && void cancelAhamove(selectedOne)}
                >
                  {ahamoveCancelling ? "Đang hủy…" : "Hủy Ahamove"}
                </button>
              )}
            {tab !== "TRANSFERRING" &&
              !HANDOVER_TABS.has(tab) &&
              activeTab.action &&
              !(tab === "WH_IN" && !canAssignOnWeb) && (
                <button
                  type="button"
                  className="btn"
                  disabled={selected.size === 0}
                  onClick={() => runAction([...selected])}
                >
                  {activeTab.action} ({selected.size})
                </button>
              )}
            {canDeliverFromFailed && (
              <button
                type="button"
                className="btn tonal"
                disabled={selected.size === 0}
                onClick={() => deliver([...selected])}
              >
                Giao thành công ({selected.size})
              </button>
            )}
            {canCompleteReturnPod && selectedReturning.length > 0 && (
              <button
                type="button"
                className="btn"
                title="Đơn đang hoàn đã về kho gửi — xác nhận trả người gửi (POD → hoàn thành công)"
                onClick={() => deliver(selectedReturning)}
              >
                Hoàn thành công / Trả NG ({selectedReturning.length})
              </button>
            )}
            {canCatchUpDeliver && (
              <button
                type="button"
                className="btn tonal"
                disabled={selected.size === 0}
                title="Đơn đã giao khách nhưng quên quét, hoặc Ahamove giao xong mà không báo về"
                onClick={() => deliver([...selected])}
              >
                Giao thành công bù ({selected.size})
              </button>
            )}
            {tab === "WH_IN" && !canAssignOnWeb ? (
              <span className="muted" style={{ fontSize: 12, alignSelf: "center" }}>
                Gán lên xe: dùng app Lên hàng
              </span>
            ) : null}
          </div>
        }
      >
        {rows.length === 0 ? (
          <EmptyState>
            {ordersLoad.fullyLoaded ? "Không có đơn trong mục này" : "Đang tải đơn…"}
          </EmptyState>
        ) : tab === "TRANSFERRING" || tab === "TRANSFER_PENDING" ? (
          <>
            <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
              {departSlots(pageGroups).map((slot) => (
                <div key={slot.key} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <h2 className="group-title num">{slot.label}</h2>
                  <div className="veh-grid">
                    {slot.groups.map((g) => {
                      const health = vehicleHealth(g.oldestAt);
                      const partner = g.partner || isPartnerVehicleGroup(g.orders);
                      const driverLine = partner
                        ? tab === "TRANSFER_PENDING"
                          ? "Chờ lái xe đối tác đến lấy và quét đơn"
                          : g.driver?.trim() || "Đang giao qua đối tác"
                        : g.driver || "—";
                      return (
                        <button
                          key={g.key}
                          type="button"
                          className={cn("veh veh-btn num", partner && "veh-partner")}
                          aria-label={`Xe ${g.plate}${partner ? ", xe đối tác" : ""}, ${g.orders.length} đơn`}
                          onClick={() => setVehicleSheetKey(g.key)}
                        >
                          <span
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 8,
                            }}
                          >
                            <span className="plate">{g.plate}</span>
                            {partner ? <PartnerVehicleTag /> : null}
                          </span>
                          <span
                            style={{
                              display: "block",
                              fontSize: 13,
                              lineHeight: "18px",
                              fontWeight: 500,
                            }}
                          >
                            {driverLine}
                            {g.route ? (
                              <span className="sub" style={{ fontWeight: 400 }}>
                                {g.route}
                              </span>
                            ) : null}
                          </span>
                          <span
                            style={{
                              display: "grid",
                              gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                              gap: 8,
                            }}
                          >
                            <span>
                              <span className="val-sm" style={{ display: "block" }}>
                                {g.orders.length}
                              </span>
                              <span className="sub" style={{ margin: 0 }}>
                                Số đơn
                              </span>
                            </span>
                            <span>
                              <span className="val-sm" style={{ display: "block" }}>
                                {g.qty}
                              </span>
                              <span className="sub" style={{ margin: 0 }}>
                                Số kiện
                              </span>
                            </span>
                            <span>
                              <span className="val-sm" style={{ display: "block" }}>
                                {g.weight.toFixed(1)}
                              </span>
                              <span className="sub" style={{ margin: 0 }}>
                                Tổng cân nặng
                              </span>
                            </span>
                          </span>
                          {health !== "ok" ? (
                            <span className="sub" style={{ margin: 0 }}>
                              {health === "late" ? "Quá giờ" : "Cần theo dõi"}
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
            <TablePagination pager={groupPager} />

            {(() => {
              const g = vehicleGroups.find((x) => x.key === vehicleSheetKey);
              if (!g) return null;
              const partner = g.partner || isPartnerVehicleGroup(g.orders);
              const hasCheckbox = canUnassignTrip;
              const limit = groupLimit[g.key] ?? GROUP_ORDER_STEP;
              return (
                <M3Sheet
                  open={!!vehicleSheetKey}
                  onOpenChange={(v) => !v && setVehicleSheetKey(null)}
                  variant="sheet"
                  className="veh-orders-sheet"
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      justifyContent: "space-between",
                      gap: 16,
                    }}
                  >
                    <div>
                      <M3SheetTitle
                        className="num"
                        style={{
                          margin: 0,
                          fontSize: 22,
                          lineHeight: "28px",
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        {g.plate}
                        {partner ? <PartnerVehicleTag /> : null}
                      </M3SheetTitle>
                      <div className="muted" style={{ fontSize: 13, lineHeight: "20px" }}>
                        {partner
                          ? tab === "TRANSFER_PENDING"
                            ? "Chờ lái xe đối tác đến lấy và quét đơn"
                            : g.driver?.trim() || "Đang giao qua đối tác"
                          : g.driver || "—"}
                        {g.route ? ` · ${g.route}` : ""}
                      </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
                      {(() => {
                        const sheetSel = g.orders.filter((o) => selected.has(o.code)).map((o) => o.code);
                        const n = sheetSel.length;
                        return (
                          <>
                            {tab === "TRANSFER_PENDING" && canReassign && g.key !== UNASSIGNED_PLATE ? (
                              <button
                                type="button"
                                className="btn ghost"
                                disabled={n === 0}
                                onClick={() => openReassign(sheetSel, g.plate)}
                              >
                                Chuyển xe ({n})
                              </button>
                            ) : null}
                            {(tab === "TRANSFER_PENDING" || tab === "TRANSFERRING") && canUnassignTrip ? (
                              <button
                                type="button"
                                className="btn text"
                                disabled={n === 0 || unassigning}
                                onClick={() => void unassignFromTrip(sheetSel)}
                              >
                                {unassigning ? "Đang gỡ…" : `Gỡ khỏi xe (${n})`}
                              </button>
                            ) : null}
                          </>
                        );
                      })()}
                      <M3SheetClose />
                    </div>
                  </div>
                  <div
                    className="num"
                    style={{ display: "flex", flexWrap: "wrap", gap: "8px 32px" }}
                  >
                    <div>
                      <div className="val-sm">{g.orders.length}</div>
                      <div className="sub" style={{ margin: 0 }}>
                        Số đơn
                      </div>
                    </div>
                    <div>
                      <div className="val-sm">{g.qty}</div>
                      <div className="sub" style={{ margin: 0 }}>
                        Số kiện
                      </div>
                    </div>
                    <div>
                      <div className="val-sm">{g.weight.toFixed(1)}</div>
                      <div className="sub" style={{ margin: 0 }}>
                        Tổng cân nặng
                      </div>
                    </div>
                  </div>
                  {partner ? (
                    <div className="note">
                      {tab === "TRANSFER_PENDING"
                        ? "Đơn giao qua đối tác. Có thể gỡ khỏi xe nếu gán nhầm; lái xe đối tác quét đơn khi đến lấy."
                        : "Đơn giao qua đối tác đang trên xe. Có thể gỡ về nhập kho gửi nếu cần xử lý lại."}
                    </div>
                  ) : null}
                  <div className="scroller">
                    <table className="tbl" style={{ ["--tbl-min" as string]: "680px" }}>
                      <thead>
                        <tr>
                          {hasCheckbox ? (
                            <th style={{ width: 18 }}>
                              <input
                                className="check"
                                type="checkbox"
                                checked={
                                  g.orders.length > 0 && g.orders.every((r) => selected.has(r.code))
                                }
                                onChange={(e) => {
                                  const on = e.target.checked;
                                  setSelected((prev) => {
                                    const next = new Set(prev);
                                    for (const r of g.orders) {
                                      if (on) next.add(r.code);
                                      else next.delete(r.code);
                                    }
                                    return next;
                                  });
                                }}
                                aria-label={`Chọn tất cả đơn xe ${g.plate}`}
                              />
                            </th>
                          ) : null}
                          <th>Mã đơn</th>
                          <th>Người gửi</th>
                          <th>Người nhận</th>
                          <th>Hàng</th>
                          <OrderFeeHeader />
                          <th className="r">Tác vụ</th>
                        </tr>
                      </thead>
                      <tbody>
                        {g.orders.slice(0, limit).map((r) => (
                          <Fragment key={r.code}>
                            <tr className={selected.has(r.code) ? "sel" : undefined}>
                              {hasCheckbox ? (
                                <td>
                                  <input
                                    className="check"
                                    type="checkbox"
                                    checked={selected.has(r.code)}
                                    onChange={(e) => toggle(r.code, e.target.checked)}
                                    aria-label={`Chọn ${r.code}`}
                                  />
                                </td>
                              ) : null}
                              <td>
                                <OrderCodeLink code={r.code} className="code" />
                                {r.linehaulPartnerCode ? (
                                  <span className="row-tags">
                                    <LinehaulPartnerTag code={r.linehaulPartnerCode} />
                                  </span>
                                ) : null}
                                <TransferPaidBadge order={r} />
                                <StageTime order={r} tab={tab} />
                              </td>
                              <td>
                                <span style={{ fontWeight: 500 }}>{r.senderName ?? "-"}</span>
                                <span className="sub">{r.senderPhone}</span>
                              </td>
                              <td>
                                <span style={{ fontWeight: 500 }}>{r.receiverName}</span>
                                <span className="sub">{r.receiverPhone}</span>
                              </td>
                              <OrderCargoCell
                                order={r}
                                count={
                                  tab === "TRANSFERRING" ? (
                                    <InboundCountCell order={r} context="ON_TRUCK" />
                                  ) : undefined
                                }
                              />
                              <OrderFeeCell order={r} />
                              <td>
                                <div className="act">
                                  {activeTab.action ? (
                                    <button
                                      type="button"
                                      className="ok"
                                      onClick={() => runAction([r.code])}
                                    >
                                      {activeTab.action}
                                    </button>
                                  ) : null}
                                  <NhapKhoRowActions code={r.code} />
                                </div>
                              </td>
                            </tr>
                          </Fragment>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {g.orders.length > limit ? (
                    <div style={{ display: "flex", justifyContent: "center", gap: 8 }}>
                      <span className="muted" style={{ fontSize: 13 }}>
                        Đang hiện {limit}/{g.orders.length} đơn
                      </span>
                      <button
                        type="button"
                        className="btn tonal"
                        style={{ height: 32 }}
                        onClick={() =>
                          setGroupLimit((prev) => ({ ...prev, [g.key]: limit + GROUP_ORDER_STEP }))
                        }
                      >
                        Xem thêm {Math.min(GROUP_ORDER_STEP, g.orders.length - limit)} đơn
                      </button>
                    </div>
                  ) : null}
                </M3Sheet>
              );
            })()}
          </>
        ) : (
          <>
            <div className="scroller">
              <table className="tbl" style={{ ["--tbl-min" as string]: "1180px" }}>
                <thead>
                  <tr>
                    <th style={{ width: 18 }}>
                      <input
                        className="check"
                        type="checkbox"
                        checked={allChecked}
                        onChange={(e) => toggleAll(e.target.checked)}
                        aria-label="Chọn tất cả"
                      />
                    </th>
                    <th>Mã đơn</th>
                    <th>Người gửi</th>
                    <th>Người nhận</th>
                    <th>VP gửi → VP nhận</th>
                    <OrderCargoHeader />
                    <OrderFeeHeader />
                    {tab === "DEST_WH_IN" ? <th>Ghi chú</th> : null}
                    <th className="r">Tác vụ</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((r) => (
                    <Fragment key={r.code}>
                      <tr className={cn(selected.has(r.code) && "sel")}>
                        <td>
                          <input
                            className="check"
                            type="checkbox"
                            checked={selected.has(r.code)}
                            onChange={(e) => toggle(r.code, e.target.checked)}
                            aria-label={`Chọn ${r.code}`}
                          />
                        </td>
                        <td>
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                            <button
                              type="button"
                              className="link"
                              style={{ display: "inline-flex", padding: 0, textDecoration: "none" }}
                              title={expandedOrders.has(r.code) ? "Ẩn kiện" : "Xem kiện"}
                              aria-expanded={expandedOrders.has(r.code)}
                              onClick={() => toggleOrderPkgs(r.code)}
                            >
                              <ChevronDown
                                className={cn(
                                  "h-4 w-4 shrink-0 transition-transform",
                                  expandedOrders.has(r.code) && "rotate-180",
                                )}
                                style={{ color: "var(--on-surface-variant)" }}
                              />
                            </button>
                            <OrderCodeLink code={r.code} className="code" />
                          </span>
                          {r.linehaulPartnerCode ? (
                            <span className="row-tags">
                              <LinehaulPartnerTag code={r.linehaulPartnerCode} />
                            </span>
                          ) : null}
                          <TransferPaidBadge order={r} />
                          <StageTime order={r} tab={tab} />
                          {isReturnFlow(r) || r.homeDelivery ? (
                            <span className="row-tags" style={{ marginTop: 8, gap: 6 }}>
                              {isReturnFlow(r) ? (
                                <span
                                  className="tag warn"
                                  title="Đơn đang hoàn về người gửi"
                                  style={{ fontWeight: 700 }}
                                >
                                  HOÀN
                                </span>
                              ) : null}
                              {r.homeDelivery ? (
                                <span className="tag sm" title="Giao tận nơi">
                                  Giao tận nơi
                                </span>
                              ) : null}
                            </span>
                          ) : null}
                          {(r.partnerCode === "AHAMOVE" || r.partnerCode === "GRAB") &&
                          r.partnerOrderId ? (
                            <AhamoveInfo order={r} />
                          ) : (
                            <InternalShipperInfo order={r} />
                          )}
                        </td>
                        <td>
                          <span style={{ fontWeight: 500 }}>{r.senderName ?? "-"}</span>
                          <span className="sub">{r.senderPhone}</span>
                        </td>
                        <td>
                          <span style={{ fontWeight: 500 }}>{r.receiverName}</span>
                          <span className="sub">{r.receiverPhone}</span>
                          {r.homeDelivery && r.address ? (
                            <span className="sub" style={{ maxWidth: 200 }}>
                              Giao tận nơi: {r.address}
                            </span>
                          ) : null}
                        </td>
                        <td>
                          <OfficeRouteCell order={r} hideAddress />
                        </td>
                        <OrderCargoCell
                          order={r}
                          count={
                            tab === "DEST_WH_IN" ? (
                              <InboundCountCell order={r} context="DEST_WH_IN" />
                            ) : undefined
                          }
                        />
                        <OrderFeeCell order={r} />
                        {tab === "DEST_WH_IN" ? (
                          <td className="muted">{displayOrderNote(r.note).trim() || "—"}</td>
                        ) : null}
                        <td>
                          <div className="act">
                            {tab === "DEST_WH_IN" &&
                            canCompleteReturnPod &&
                            r.status === "RETURNING" ? (
                              <button
                                type="button"
                                className="ok"
                                title="Xác nhận đã trả hàng cho người gửi"
                                onClick={() => deliver([r.code])}
                              >
                                Trả người gửi
                              </button>
                            ) : null}
                            {activeTab.action &&
                            !(tab === "WH_IN" && !canAssignOnWeb) &&
                            !(tab === "DELIVERING" && ahamovePodBlocked(r, session?.role)) &&
                            !(HANDOVER_TABS.has(tab) && !orderNeedsShipperAssign(r)) &&
                            !(tab === "DEST_WH_IN" && r.status === "RETURNING") ? (
                              <button
                                type="button"
                                className="ok"
                                onClick={() => runAction([r.code])}
                              >
                                {activeTab.action}
                              </button>
                            ) : null}
                            <NhapKhoRowActions code={r.code}>
                              {tab === "WH_IN" || tab === "DEST_WH_IN" ? (
                                <DropdownMenuItem
                                  onClick={() =>
                                    setPrintTarget({ code: r.code, batchPackages: true })
                                  }
                                >
                                  <Printer className="mr-2 h-4 w-4" /> In các kiện
                                </DropdownMenuItem>
                              ) : null}
                              {tab === "DELIVERING" ? (
                                <DropdownMenuItem onClick={() => fail([r.code])}>
                                  <XCircle className="mr-2 h-4 w-4" /> Thất bại
                                </DropdownMenuItem>
                              ) : null}
                              {canPressReturn &&
                              r.status !== "RETURNING" &&
                              r.status !== "RETURNED" ? (
                                <DropdownMenuItem onClick={() => askStartReturn([r.code])}>
                                  <Undo2 className="mr-2 h-4 w-4" /> Hoàn người gửi
                                </DropdownMenuItem>
                              ) : null}
                              {canCancelReturn && isCancelableReturn(r) ? (
                                <DropdownMenuItem
                                  className="text-destructive focus:text-destructive"
                                  onClick={() => void cancelReturn([r.code])}
                                >
                                  <Ban className="mr-2 h-4 w-4" /> Huỷ hoàn
                                </DropdownMenuItem>
                              ) : null}
                              {canCancelOrder && isCancellable(r) ? (
                                <DropdownMenuItem
                                  className="text-destructive focus:text-destructive"
                                  onClick={() => askCancelOrders([r.code])}
                                >
                                  <Ban className="mr-2 h-4 w-4" /> Huỷ đơn
                                </DropdownMenuItem>
                              ) : null}
                              {canRequestCancel && isCancelRequestable(r) ? (
                                <DropdownMenuItem
                                  className="text-destructive focus:text-destructive"
                                  onClick={() => askCancelRequest([r.code])}
                                >
                                  <Ban className="mr-2 h-4 w-4" /> Yêu cầu huỷ
                                </DropdownMenuItem>
                              ) : null}
                            </NhapKhoRowActions>
                          </div>
                        </td>
                      </tr>
                      {expandedOrders.has(r.code) && (
                        <OrderPackageListRow
                          order={r}
                          layout="rows"
                          leadingCols={1}
                          feeCols={FEE_COL_COUNT}
                          extraTailCols={tab === "DEST_WH_IN" ? 1 : 0}
                          inboundContext={tab === "DEST_WH_IN" ? "DEST_WH_IN" : undefined}
                          onPrintPackage={
                            tab === "WH_IN" || tab === "DEST_WH_IN"
                              ? undefined
                              : (code, seq) => setPrintTarget({ code, packageSeq: seq })
                          }
                          {...(packagesEditable(r) ? packageActions.handlers : {})}
                        />
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePagination pager={pager} />
          </>
        )}
      </Section>

      <AssignShipperDialog
        order={shipperCode ? (orders.find((o) => o.code === shipperCode) ?? null) : null}
        onOpenChange={(v) => !v && setShipperCode(null)}
        onInternal={assignInternal}
        onExternal={assignExternal}
        onDone={() => {
          setSelected(new Set());
          void refreshOrdersNow();
        }}
      />
      <PodConfirmDialog
        codes={podCodes}
        open={podOpen}
        onOpenChange={setPodOpen}
        onFinished={() => {
          setSelected(new Set());
          void refreshOrdersNow();
        }}
      />

      <ReturnStartDialog
        open={returnStartOpen}
        codes={returnStartCodes}
        onOpenChange={setReturnStartOpen}
        onConfirm={startReturn}
      />

      <CancelOrderDialog
        open={cancelCodes.length > 0}
        codes={cancelCodes}
        onOpenChange={(v) => !v && setCancelCodes([])}
        onConfirm={(codes, reason) => void cancelOrders(codes, reason)}
        minReasonLength={cancelHasTransfer ? CANCEL_REASON_MIN_TRANSFER : undefined}
      />

      <CancelOrderDialog
        open={cancelRequestCodes.length > 0}
        codes={cancelRequestCodes}
        onOpenChange={(v) => !v && setCancelRequestCodes([])}
        onConfirm={(codes, reason) => void sendCancelRequests(codes, reason)}
        minReasonLength={cancelRequestHasTransfer ? CANCEL_REASON_MIN_TRANSFER : undefined}
        title="Gửi yêu cầu huỷ đơn"
        description="sẽ tạm ẩn khỏi danh sách và chờ admin duyệt. Admin duyệt thì đơn mới huỷ; từ chối thì đơn hiện lại ở Nhập kho gửi."
        confirmLabel="Gửi yêu cầu huỷ"
      />

      <EditOrderBriefDialog
        orderCode={editOrderCode}
        open={!!editOrderCode}
        onOpenChange={(v) => !v && setEditOrderCode(null)}
      />

      <EditPackageDialog
        orderCode={editPkg?.code ?? null}
        packageSeq={editPkg?.seq ?? null}
        open={!!editPkg}
        onOpenChange={(v) => !v && setEditPkg(null)}
      />

      {packageActions.dialogs}

      <Dialog open={inboundPlatesOpen} onOpenChange={setInboundPlatesOpen}>
        <DialogContent className="max-h-[85vh] w-[min(92vw,680px)] max-w-[680px] overflow-hidden flex flex-col gap-3">
          <DialogHeader>
            <DialogTitle>
              Xe đang giao tới{" "}
              {scopedCodes.length === 1
                ? officeName(scopedOffice) || scopedOffice
                : `${scopedCodes.length} văn phòng`}
            </DialogTitle>
            <p className="text-sm text-muted-foreground">
              Chỉ đếm đơn / kiện còn trên xe sẽ giao tới VP này ({inboundTotals.vehicles} BKS ·{" "}
              {inboundTotals.orders} đơn · {inboundTotals.packages} kiện).
            </p>
          </DialogHeader>
          {inboundPlateSummary.length === 0 ? (
            <EmptyState>Không có xe đang mang hàng tới VP này</EmptyState>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto rounded-md border">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/40 text-left text-sm font-bold uppercase text-muted-foreground">
                    <th className="px-3 py-2">BKS</th>
                    <th className="px-3 py-2">Tài xế</th>
                    <th className="px-3 py-2 whitespace-nowrap">Xuất phát</th>
                    <th className="px-3 py-2 text-right">SL đơn</th>
                    <th className="px-3 py-2 text-right">SL kiện</th>
                  </tr>
                </thead>
                <tbody>
                  {inboundPlateSummary.map((g) => (
                    <tr key={g.key} className="border-b last:border-0 hover:bg-muted/30">
                      <td className="px-3 py-2 font-semibold tracking-wide">
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          {g.plate}
                          {g.partner ? <PartnerVehicleTag /> : null}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">{g.driver || "—"}</td>
                      <td className="px-3 py-2 whitespace-nowrap tabular-nums text-muted-foreground">
                        {formatDepartFull(g.departAt) || "—"}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        <CountButton
                          value={g.orderCount}
                          onClick={() => openInboundOrders(`Đơn trên xe ${g.plate}`, g.orders)}
                        />
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-medium">
                        {g.packageCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t bg-muted/30 font-medium">
                    <td className="px-3 py-2" colSpan={3}>
                      Tổng
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      <CountButton
                        value={inboundTotals.orders}
                        onClick={() =>
                          openInboundOrders(
                            `Đơn đang giao tới ${officeName(scopedOffice) || scopedOffice}`,
                            inboundPlateSummary.flatMap((g) => g.orders),
                          )
                        }
                      />
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{inboundTotals.packages}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setInboundPlatesOpen(false)}>
              Đóng
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <OrderListDialog
        title={inboundOrderList?.title ?? ""}
        description="Đơn còn kiện trên xe sẽ giao tới VP này"
        timeLabel="Ký nhận"
        rows={inboundOrderList?.rows ?? null}
        onClose={() => setInboundOrderList(null)}
      />

      <PrintLabelDialog
        code={printTarget?.code ?? null}
        packageSeq={printTarget?.packageSeq}
        batchPackages={printTarget?.batchPackages}
        open={!!printTarget}
        onOpenChange={(v) => !v && setPrintTarget(null)}
      />

      <Dialog open={assignOpen} onOpenChange={setAssignOpen}>
        <DialogContent className="!flex max-h-[90vh] w-[calc(100vw-2rem)] max-w-4xl flex-col gap-4 overflow-hidden p-6">
          <DialogHeader className="shrink-0">
            <DialogTitle>
              {reassignFrom === null
                ? "Gán hàng lên xe"
                : `Chuyển sang xe khác${reassignFrom ? ` (đang ở xe ${reassignFrom})` : ""}`}
            </DialogTitle>
          </DialogHeader>

          <div className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden pr-1">
            <AssignVehiclePicker
              open={assignOpen}
              onPick={setAssignPick}
              presetBranch={assignPresetBranch}
              presetItinerary={assignPresetItinerary}
              partnerMode={assignRows.some((o) => !!o.linehaulPartnerCode)}
              partnerCodeHint={
                assignRows.find((o) => o.linehaulPartnerCode)?.linehaulPartnerCode || undefined
              }
            />

            <div className="min-w-0">
              <Label className="text-xs">Đơn hàng đã chọn ({assignRows.length})</Label>
              <div className="mt-2 max-h-[200px] overflow-auto rounded-md border">
                <table className="w-full min-w-[980px] text-sm">
                  <thead>
                    <tr className="border-b bg-muted/50 text-left text-sm font-bold uppercase tracking-wide">
                      <th className={`${TH_MUTED} pl-4`}>Mã đơn</th>
                      <th className={TH_MUTED}>Người gửi</th>
                      <th className={TH_MUTED}>Người nhận</th>
                      <th className={TH_MUTED}>VP gửi → VP nhận</th>
                      <OrderCargoHeader className={TH_MUTED} />
                      <OrderFeeHeader />
                    </tr>
                  </thead>
                  <tbody>
                    {assignRows.map((r) => (
                      <tr key={r.code} className="border-b last:border-0">
                        <td className="px-2 py-2 font-medium">
                          <OrderCodeLink code={r.code} />
                          {r.linehaulPartnerCode ? (
                            <span className="row-tags">
                              <LinehaulPartnerTag code={r.linehaulPartnerCode} />
                            </span>
                          ) : null}
                        </td>
                        <td className="px-2 py-2">{r.senderName ?? r.senderPhone}</td>
                        <td className="px-2 py-2">{r.receiverName}</td>
                        <td className="px-2 py-2 whitespace-nowrap">
                          <OfficeRouteCell order={r} hideAddress />
                        </td>
                        <OrderCargoCell order={r} />
                        <OrderFeeCell order={r} />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-2 text-right text-xs text-muted-foreground">
                Tổng khối lượng: {assignRows.reduce((s, r) => s + (r.weightKg ?? 0), 0).toFixed(1)}{" "}
                KG
              </div>
            </div>
          </div>

          <DialogFooter className="shrink-0">
            <Button variant="outline" onClick={() => setAssignOpen(false)}>
              Huỷ
            </Button>
            <Button disabled={!assignPick || assigning} onClick={confirmAssign}>
              {assigning
                ? reassignFrom === null
                  ? "Đang gán…"
                  : "Đang chuyển…"
                : reassignFrom === null
                  ? "Xác nhận gán lên xe"
                  : "Xác nhận chuyển xe"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={catchUpOpen} onOpenChange={(o) => !o && !catchUpBusy && setCatchUpOpen(false)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Gọi Auto Call bù</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <p>
              Gọi giao cho người nhận của{" "}
              <span className="font-semibold">{catchUp?.eligible.length ?? 0} đơn</span> chưa được
              gọi. Ngoài khung giờ gọi sẽ tự hẹn gọi vào đầu khung giờ kế tiếp.
            </p>
            <div className="max-h-32 overflow-y-auto rounded border p-2 font-mono text-xs">
              {catchUp?.eligible.join(", ")}
            </div>
            {catchUpSkipSummary.length > 0 && (
              <div className="text-xs text-muted-foreground">
                <p className="font-medium">Không gọi bù:</p>
                <ul className="list-disc pl-4">
                  {catchUpSkipSummary.map(([reason, n]) => (
                    <li key={reason}>
                      {reason}: {n} đơn
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={catchUpBusy} onClick={() => setCatchUpOpen(false)}>
              Huỷ
            </Button>
            <Button disabled={catchUpBusy} onClick={() => void confirmCatchUp()}>
              {catchUpBusy ? "Đang gọi…" : `Gọi ${catchUp?.eligible.length ?? 0} đơn`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function NhapKhoRowActions({ code, children }: { code: string; children?: ReactNode }) {
  const { session } = useAuth();
  const order = useStore((s) => s.orders.find((o) => o.code === code));
  const { menuItems: issueMenuItems, dialog: issueDialog } = useAdminIssueMenu(code);
  const [transferQrOpen, setTransferQrOpen] = useState(false);
  const canTransferQr = canStaffSenderTransferQr(order);
  const canIssues = !!order && canAdminMarkIssue(order, session?.role);
  const hasExtra = !!children || canTransferQr;
  if (!canIssues && !hasExtra) return null;

  return (
    <>
      <RowActionsMenu title="Tác vụ đơn">
        {canTransferQr ? (
          <DropdownMenuItem onClick={() => setTransferQrOpen(true)}>
            <QrCode className="mr-2 h-4 w-4" /> Tạo QR chuyển khoản
          </DropdownMenuItem>
        ) : null}
        {children}
        {issueMenuItems}
      </RowActionsMenu>
      {issueDialog}
      {/* Dialog ngoài menu — đóng dropdown không unmount popup QR */}
      {canTransferQr ? (
        <OrderTransferQrDialog
          open={transferQrOpen}
          orderCode={code}
          onOpenChange={setTransferQrOpen}
        />
      ) : null}
    </>
  );
}
