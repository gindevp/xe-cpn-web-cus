import type { Order } from "./mock-data";

type HandoverOrder = Pick<
  Order,
  "homePickup" | "qrDropOff" | "pickedUpAt" | "tripCode" | "status" | "fromOffice" | "createdBy" | "warehouseInAt"
> & {
  events?: Array<{ action?: string | null }> | null;
};

const WH_IN_ACTIONS = new Set(["WAREHOUSE_RECEIVE", "WH_IN", "CONFIRM"]);

function hasWarehouseInEvent(o: { events?: Array<{ action?: string | null }> | null }): boolean {
  for (const e of o.events ?? []) {
    if (WH_IN_ACTIONS.has(String(e.action ?? "").toUpperCase())) return true;
  }
  return false;
}

/**
 * Khách tự tạo, VP chưa xác nhận nhập kho gửi.
 * Không tin {@code pickedUpAt} (từng bị gắn nhầm lúc tạo → đơn tự hiện nhập kho gửi / gán xe).
 */
export function customerNotWarehouseReceived(o: {
  createdBy?: string | null;
  warehouseInAt?: string | null;
  events?: Array<{ action?: string | null }> | null;
}): boolean {
  if ((o.createdBy ?? "").trim().toLowerCase() !== "customer") return false;
  if (o.warehouseInAt) return false;
  if (hasWarehouseInEvent(o)) return false;
  return true;
}

/** Trạng thái đã rời luồng chờ bàn giao (đã đi tuyến / kết thúc). */
const CLOSED_STATUSES = ["CANCELLED", "DELIVERED", "RETURNED", "IN_TRANSIT", "AT_DEST"];

/**
 * Đơn thuộc màn "Chờ bàn giao", chưa nhập kho:
 * - lấy tận nơi (chờ shipper đi lấy), hoặc
 * - khách mang đến / quét QR (qrDropOff).
 * Legacy: DRAFT && !homePickup (đơn cũ trước khi bỏ nghiệp vụ nháp).
 */
export function isPendingHandover(o: HandoverOrder): boolean {
  if (customerNotWarehouseReceived(o)) {
    if (o.tripCode) return false;
    return !CLOSED_STATUSES.includes(o.status);
  }
  const legacyDraftDropOff = o.status === "DRAFT" && !o.homePickup;
  if (!o.homePickup && !o.qrDropOff && !legacyDraftDropOff) return false;
  if (o.pickedUpAt) return false; // đã nhập kho → sang Đơn chờ gán xe
  if (o.tripCode) return false;
  return !CLOSED_STATUSES.includes(o.status);
}

/**
 * Đơn chờ bàn giao trong phạm vi xem của user — dùng cho cả danh sách màn và badge trên nav
 * để hai chỗ không lệch số. Không phải admin thì chỉ thấy đơn của VP mình.
 */
export function pendingHandoverOrders<T extends HandoverOrder>(
  orders: T[],
  opts: { allOffices: boolean; office?: string },
): T[] {
  return orders.filter((o) => {
    if (!isPendingHandover(o)) return false;
    if (!opts.allOffices && opts.office && o.fromOffice !== opts.office) return false;
    return true;
  });
}
