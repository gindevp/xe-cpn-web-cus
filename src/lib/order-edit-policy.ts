import { isPendingCancelRequest, type Order, type Role } from "./mock-data";

/**
 * Ma trận sửa đơn theo sheet "trạng thái" (_X.E Chuyển phát nhanh.xlsx).
 *
 * Bỏ qua money_collect_* (web không có).
 * Field sheet chưa có UI (insurance, DxRxC, payment, ảnh SP…): chưa map.
 */

export type AdminIssueType = "EXCEPTION" | "LOST" | "DAMAGED";

/** Nguồn kho lúc AD ghi nhận vụ việc — quyết định CTA "Nhập kho gửi/giao" trên /ngoai-le. */
export type IssueFromStage = "WH_IN" | "DEST_WH_IN";

const FROM_STAGE_RE = /\|\s*FROM=(WH_IN|DEST_WH_IN)\s*$/;

/** AD ghi nhận ngoại lệ / thất lạc / hư hỏng — mọi trạng thái trừ giao/hoàn thành công. */
export function canAdminMarkIssue(
  o: Pick<Order, "status"> & { issue?: { type?: string; resolvedAt?: string } | null },
  role?: Role | null,
  type?: AdminIssueType,
): boolean {
  if (role !== "AD") return false;
  if (o.status === "DELIVERED" || o.status === "RETURNED") return false;
  if (type && o.issue && !o.issue.resolvedAt && o.issue.type === type) return false;
  return true;
}

/** @deprecated dùng canAdminMarkIssue(..., "LOST") */
export function canAdminMarkLost(
  o: Pick<Order, "status"> & { issue?: { type?: string; resolvedAt?: string } | null },
  role?: Role | null,
): boolean {
  return canAdminMarkIssue(o, role, "LOST");
}

export const ADMIN_ISSUE_LABEL: Record<AdminIssueType, string> = {
  EXCEPTION: "Ngoại lệ",
  LOST: "Thất lạc",
  DAMAGED: "Hư hỏng",
};

export const ISSUE_FROM_STAGE_LABEL: Record<IssueFromStage, string> = {
  WH_IN: "Nhập kho gửi",
  DEST_WH_IN: "Nhập kho giao",
};

/** Suy ra kho nguồn từ stage/status hiện tại (khi AD bấm vụ việc). */
export function resolveIssueFromStage(
  o: Pick<Order, "status"> & { stage?: string | null },
): IssueFromStage {
  const stage = o.stage ?? undefined;
  if (
    stage === "DEST_WH_IN" ||
    stage === "DELIVERING" ||
    stage === "FAILED" ||
    stage === "REDELIVER_WAIT"
  ) {
    return "DEST_WH_IN";
  }
  if (
    stage === "WH_IN" ||
    stage === "TRANSFER_PENDING" ||
    stage === "TRANSFERRING" ||
    stage === "PICKED"
  ) {
    return "WH_IN";
  }
  if (o.status === "AT_DEST" || o.status === "OUT_FOR_DELIVERY" || o.status === "FAILED_DELIVERY") {
    return "DEST_WH_IN";
  }
  return "WH_IN";
}

export function encodeIssueReason(detail: string, fromStage: IssueFromStage): string {
  const suffix = ` | FROM=${fromStage}`;
  const max = 1000;
  const base = detail.replace(FROM_STAGE_RE, "").trim();
  const clipped = base.slice(0, Math.max(0, max - suffix.length));
  return `${clipped}${suffix}`;
}

export function parseIssueFromStage(
  reason?: string | null,
  fallback: IssueFromStage = "DEST_WH_IN",
): IssueFromStage {
  const m = reason?.match(FROM_STAGE_RE);
  if (m?.[1] === "WH_IN" || m?.[1] === "DEST_WH_IN") return m[1];
  return fallback;
}

export function displayIssueReason(reason?: string | null): string {
  const t = reason?.replace(FROM_STAGE_RE, "").trim();
  return t || "-";
}

/** Ngoại lệ / hư hỏng bắt buộc nhập lý do; thất lạc không bắt buộc. */
export function adminIssueRequiresNote(type: AdminIssueType): boolean {
  return type === "EXCEPTION" || type === "DAMAGED";
}

export function issueFromStageOf(
  o: Pick<Order, "status"> & {
    stage?: string | null;
    issue?: { fromStage?: IssueFromStage; reason?: string } | null;
  },
): IssueFromStage {
  if (o.issue?.fromStage === "WH_IN" || o.issue?.fromStage === "DEST_WH_IN") return o.issue.fromStage;
  if (o.issue?.reason) return parseIssueFromStage(o.issue.reason, resolveIssueFromStage(o));
  return resolveIssueFromStage(o);
}

const POST_WAREHOUSE_STAGES = new Set([
  "PICKED",
  "WH_IN",
  "TRANSFER_PENDING",
  "TRANSFERRING",
  "DEST_WH_IN",
  "FAILED",
  "REDELIVER_WAIT",
]);

type OrderEditShape = Pick<
  Order,
  "status" | "stage" | "homePickup" | "homeDelivery" | "pickingAt" | "pickupStaff" | "pickedUpAt" | "codAmount"
> & {
  returnStage?: string | null;
  issue?: { type?: string; resolvedAt?: string } | null;
};

export type OrderEditableFields = {
  sender: boolean;
  receiver: boolean;
  cod: boolean;
  /** Ngân hàng / STK / chủ TK nhận tiền COD. */
  codBank: boolean;
  packages: boolean;
  note: boolean;
  senderAddress: boolean;
  receiverAddress: boolean;
  homePickup: boolean;
  homeDelivery: boolean;
  returnContact: boolean;
  /** Giá trị hàng của kiện (phí khai giá) — mở ở mọi bước trước giao thành công, kể cả khi kiện khóa. */
  declaredValue: boolean;
};

const NONE: OrderEditableFields = {
  sender: false,
  receiver: false,
  cod: false,
  codBank: false,
  packages: false,
  note: false,
  senderAddress: false,
  receiverAddress: false,
  homePickup: false,
  homeDelivery: false,
  returnContact: false,
  declaredValue: false,
};

const FULL_PRE: OrderEditableFields = {
  sender: true,
  receiver: true,
  cod: true,
  codBank: true,
  packages: true,
  note: true,
  senderAddress: true,
  receiverAddress: true,
  homePickup: true,
  homeDelivery: true,
  returnContact: true,
  declaredValue: true,
};

/** Ship đang lấy — sheet: không sửa bên gửi / địa chỉ gửi / lấy tận nơi. */
const PICKING: OrderEditableFields = {
  sender: false,
  receiver: true,
  cod: true,
  codBank: true,
  packages: true,
  note: true,
  senderAddress: false,
  receiverAddress: true,
  homePickup: false,
  homeDelivery: true,
  returnContact: true,
  declaredValue: true,
};

/** Sau nhập kho / pipeline tới chờ giao lại. Kiện khóa — trừ admin ở nhập kho giao. */
const POST_WH: OrderEditableFields = {
  sender: false,
  receiver: true,
  cod: true,
  codBank: true,
  packages: false,
  note: true,
  senderAddress: false,
  receiverAddress: true,
  homePickup: false,
  homeDelivery: true,
  returnContact: true,
  declaredValue: true,
};

/** Đơn COD đã giao thành công: chỉ sửa TK nhận COD (để đối soát / chi trả). */
const DELIVERED_COD_BANK: OrderEditableFields = {
  ...NONE,
  codBank: true,
};

/**
 * Người gửi đã trả đủ phí giao tận nơi trên đơn (điều kiện hiện nút huỷ + hoàn phí).
 * Tiền đã thu trả cước hàng trước — phí giao chỉ coi là đã trả khi thu đủ tổng cước.
 */
export function senderPaidDoorFee(
  o: Pick<Order, "paidAmount" | "deliveryFee" | "fare"> | null | undefined,
): boolean {
  const fee = Math.round(Number(o?.deliveryFee) || 0);
  const paid = Math.round(Number(o?.paidAmount) || 0);
  const fare = Math.round(Number(o?.fare) || 0);
  return fee > 0 && paid >= fare;
}

/**
 * Nút «Huỷ giao tận nơi»: ops, đang GTN, đã thu đủ phí giao, chưa huỷ trước đó,
 * không đang giao/hoàn/đã kết thúc.
 */
export function canCancelHomeDelivery(
  o: Pick<Order, "status" | "homeDelivery" | "doorCancelAt" | "paidAmount" | "deliveryFee" | "fare"> & {
    stage?: string | null;
    returnStage?: string | null;
  } | null | undefined,
  canOps: boolean,
): boolean {
  if (!canOps || !o?.homeDelivery || o.doorCancelAt) return false;
  if (!senderPaidDoorFee(o)) return false;
  if (o.returnStage || o.status === "RETURNING") return false;
  if (o.stage === "DELIVERING" || o.status === "OUT_FOR_DELIVERY") return false;
  if (o.status === "DELIVERED" || o.status === "CANCELLED" || o.status === "RETURNED") return false;
  return true;
}

export function orderHasCod(o: Pick<Order, "codAmount"> | null | undefined): boolean {
  return Math.round(Number(o?.codAmount) || 0) > 0;
}

/** Nằm ở kho gửi, chưa gán xe: sửa thêm được kiện (loại / tên hàng, SL, KL, kích thước). */
const SENDER_WH: OrderEditableFields = {
  ...POST_WH,
  packages: true,
};

/** Đang giao / hoàn fail: liên hệ hoàn + ghi chú (ops hay cần bổ sung ghi chú). */
const RETURN_ONLY: OrderEditableFields = {
  ...NONE,
  returnContact: true,
  note: true,
  declaredValue: true,
};

/** Đơn đang ngoại lệ chưa xử lý: khóa field nghiệp vụ, vẫn cho sửa ghi chú. */
const ISSUE_NOTE_ONLY: OrderEditableFields = {
  ...NONE,
  note: true,
};

function isPickingPhase(o: OrderEditShape): boolean {
  if (o.stage || o.pickedUpAt) return false;
  if (!o.homePickup) return false;
  return Boolean(o.pickupStaff || o.pickingAt);
}

function anyEditable(f: OrderEditableFields): boolean {
  return Object.values(f).some(Boolean);
}

/** Điều phối (tổng đài) và Admin được sửa thông tin người gửi ở mọi trạng thái. */
export function canAlwaysEditSender(role?: Role | null): boolean {
  return role === "AD" || role === "DH";
}

function withSenderPrivilege(fields: OrderEditableFields, role?: Role | null): OrderEditableFields {
  if (!canAlwaysEditSender(role)) return fields;
  // AD/DH hỗ trợ khách: luôn sửa được ghi chú kèm thông tin người gửi.
  return { ...fields, sender: true, senderAddress: true, note: true };
}

/** Field nào được sửa theo ma trận. */
export function orderEditableFields(
  o: OrderEditShape | null | undefined,
  role?: Role | null,
): OrderEditableFields {
  const base = fieldsByStatus(o, role);
  if (!o) return base;
  return withSenderPrivilege(base, role);
}

function fieldsByStatus(
  o: OrderEditShape | null | undefined,
  role?: Role | null,
): OrderEditableFields {
  if (!o) return NONE;

  if (o.status === "DELIVERED") return orderHasCod(o) ? DELIVERED_COD_BANK : NONE;
  if (o.status === "CANCELLED" || o.status === "RETURNED") return NONE;
  // Chờ duyệt huỷ: vẫn cho sửa địa chỉ giao tận nơi. Ngoại lệ / thất lạc / hư hỏng thì chỉ ghi chú.
  if (o.issue && !o.issue.resolvedAt) {
    if (isPendingCancelRequest(o) && o.homeDelivery)
      return { ...ISSUE_NOTE_ONLY, receiverAddress: true };
    return ISSUE_NOTE_ONLY;
  }

  // Hoàn fail: liên hệ hoàn + ghi chú
  if (o.returnStage === "RT_FAILED") return { ...RETURN_ONLY, declaredValue: false };
  // Các giai đoạn hoàn khác: không sửa
  if (o.returnStage || o.status === "RETURNING") return NONE;

  // Đang giao: liên hệ hoàn + ghi chú
  if (o.stage === "DELIVERING" || o.status === "OUT_FOR_DELIVERY") return RETURN_ONLY;

  if (o.stage === "WH_IN") return SENDER_WH;
  if (o.stage && POST_WAREHOUSE_STAGES.has(o.stage)) {
    if (role === "AD" && o.stage === "DEST_WH_IN") return { ...POST_WH, packages: true };
    return POST_WH;
  }

  if (isPickingPhase(o)) return PICKING;

  if (o.status === "CONFIRMED" || o.status === "DRAFT" || o.status === "WAITING") return FULL_PRE;

  // Status đã qua kho nhưng thiếu/không khớp stage — vẫn cho sửa như sau nhập kho (gồm ghi chú).
  if (o.status === "IN_TRANSIT" || o.status === "AT_DEST" || o.status === "FAILED_DELIVERY") {
    return POST_WH;
  }

  return NONE;
}

/** Đơn có được mở chế độ sửa không. */
export function orderStatusAllowsFieldEdit(
  o: OrderEditShape | null | undefined,
  role?: Role | null,
): boolean {
  return anyEditable(orderEditableFields(o, role));
}

/** AD / DH được sửa VP nhận chỉ khi đơn đang ở nhập kho gửi (WH_IN). */
export function canEditReceiverOffice(
  o:
    | (Pick<Order, "status" | "stage"> & { returnStage?: string | null })
    | null
    | undefined,
  role?: Role | null,
): boolean {
  if ((role !== "AD" && role !== "DH") || !o) return false;
  if (o.status === "DELIVERED" || o.status === "CANCELLED" || o.status === "RETURNED") return false;
  if (o.returnStage || o.status === "RETURNING") return false;
  if (o.stage === "WH_IN") return true;
  // Chưa ghi stage nhưng đã xác nhận — vẫn nằm tab nhập kho gửi
  if (!o.stage && o.status === "CONFIRMED") return true;
  return false;
}

