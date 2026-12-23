import { apiRequest } from "./client";

export type AhamovePickupKmResult = {
  serviceId?: string;
  distanceMeters?: number | null;
  distanceKm?: number | null;
  /** Phí Ahamove ước tính sau voucher (nếu có) — chi phí đối tác, không phải cước khách. */
  totalPrice?: number | null;
  /** Phí trước khi áp voucher (cùng payment lúc book). */
  totalPriceBeforePromo?: number | null;
  /** Mã voucher Aha được chọn (giảm nhiều nhất). */
  promoCode?: string | null;
  /** Số tiền giảm voucher (VND). */
  voucherDiscount?: number | null;
  /** TIER_2..TIER_4 khi phí đã cộng hàng cồng kềnh theo kích thước/cân nặng của đơn. */
  bulkyTier?: string | null;
  tipUnits?: number | null;
  /** false khi kiện vượt BIKE và đã/đang ước VAN|TRUCK. */
  bikeOk?: boolean | null;
  /** BIKE | VAN-500 | TRUCK-500 | … */
  groupService?: string | null;
  bikeHint?: string | null;
  services?: Array<{ id?: string; _id?: string; name?: string }>;
};

export type AhamoveEstimatePackage = {
  weightKg?: number;
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
};

export async function estimatePickupKm(body: {
  officeLat: number;
  officeLng: number;
  officeAddress?: string;
  /** Bỏ trống → Ahamove ước tính theo {@link pinAddress}. */
  pinLat?: number;
  pinLng?: number;
  pinAddress?: string;
  /** Có mã đơn thì ước tính kèm kích thước và cân nặng của đơn. */
  orderCode?: string;
  /** Form tạo đơn: gửi kiện để Aha tính BULKY / chặn vượt BIKE (không cần mã đơn). */
  packages?: AhamoveEstimatePackage[];
  /** "" = tiêu chuẩn. TIER_2/3/4 = phụ phí NV chọn. Bỏ trống field = tự xét theo kiện. */
  bulkyTier?: string;
  /** Số suất tip, 0–6. Mỗi suất 5.000đ, cộng vào phí đối tác. */
  tipUnits?: number;
  /** BIKE / VAN-500 / TRUCK-* ; bỏ trống = tự (BIKE, vượt thì VAN/TRUCK). */
  groupService?: string;
}): Promise<AhamovePickupKmResult> {
  return apiRequest<AhamovePickupKmResult>("/api/ahamove/estimate-pickup-km", {
    method: "POST",
    body,
  });
}

/** Loại xe Ahamove (group_service) — tạo đơn / book ship. */
export const AHA_VEHICLE_CHOICES = [
  { id: "", title: "Tự chọn", size: "Ưu tiên xe máy; vượt thì Van/tải" },
  { id: "BIKE", title: "Xe máy", size: "≤80kg · 90×90×70cm" },
  { id: "VAN-500", title: "Van", size: "Hàng vừa" },
  { id: "TRUCK-500", title: "Xe tải 500", size: "≤ ~500kg" },
  { id: "TRUCK-1000", title: "Xe tải 1000", size: "≤ ~1000kg" },
  { id: "TRUCK-2000", title: "Xe tải 2000", size: "Hàng lớn" },
] as const;

/** group_service Aha có tại GPS VP — GET /api/ahamove/group-services. */
export async function listAhaGroupServices(lat: number, lng: number): Promise<string[]> {
  const q = new URLSearchParams({ lat: String(lat), lng: String(lng) });
  const rows = await apiRequest<string[]>(`/api/ahamove/group-services?${q}`);
  return Array.isArray(rows) ? rows.map((g) => String(g).trim().toUpperCase()).filter(Boolean) : [];
}

/**
 * Lọc nút chọn xe theo dịch vụ có tại khu vực.
 * {@code available == null} → chưa biết (giữ full list).
 * Có danh sách → chỉ hiện Tự chọn + group có thật (tránh SERVICE_NOT_FOUND).
 */
export function filterAhaVehicleChoices(available: string[] | null | undefined) {
  if (available == null) return [...AHA_VEHICLE_CHOICES];
  const set = new Set(available.map((g) => g.trim().toUpperCase()).filter(Boolean));
  return AHA_VEHICLE_CHOICES.filter((c) => !c.id || set.has(c.id));
}

/** Max BIKE (TIER_4) — đồng bộ AhamoveCargo.BOX (cạnh đã sort giảm dần + kg). */
export const AHA_BIKE_MAX_KG = 80;
/** Cạnh max TIER_4 sau khi sort giảm dần: 90 × 90 × 70. */
export const AHA_BIKE_MAX_SIDES_CM = [90, 90, 70] as const;
/** Bậc BOX AhamoveCargo: [cạnh1, cạnh2, cạnh3, kgMax]. */
const AHA_BIKE_BOX = [
  [50, 50, 40, 30],
  [60, 60, 50, 40],
  [70, 70, 60, 60],
  [90, 90, 70, 80],
] as const;

/** true nếu mọi kiện vừa xe máy Aha (xét từng kiện, không cộng tổng). */
export function packagesFitAhaBike(
  packages: Array<{ weightKg?: number; dai?: number; rong?: number; cao?: number; lengthCm?: number; widthCm?: number; heightCm?: number }>,
): boolean {
  if (!packages.length) return true;
  for (const p of packages) {
    const w = Number(p.weightKg) || 0;
    const raw = [Number(p.lengthCm ?? p.dai) || 0, Number(p.widthCm ?? p.rong) || 0, Number(p.heightCm ?? p.cao) || 0];
    const sides = [...raw].sort((a, b) => b - a);
    const hasDim = sides[0] > 0;
    let ok = false;
    for (const box of AHA_BIKE_BOX) {
      const dimOk = !hasDim || (sides[0] <= box[0] + 0.001 && sides[1] <= box[1] + 0.001 && sides[2] <= box[2] + 0.001);
      if (dimOk && w <= box[3] + 0.001) {
        ok = true;
        break;
      }
    }
    if (!ok) return false;
  }
  return true;
}

export async function estimateGrab(body: {
  officeLat: number;
  officeLng: number;
  officeAddress?: string;
  pinLat?: number;
  pinLng?: number;
  pinAddress?: string;
  orderCode?: string;
  pickup?: boolean;
  bulkyTier?: string;
}): Promise<AhamovePickupKmResult> {
  return apiRequest<AhamovePickupKmResult>("/api/grab/estimate", {
    method: "POST",
    body,
  });
}

/** Chuẩn hoá phí trước / sau / mã từ estimate (Aha đôi khi giữ total_price = gốc + voucher_discount riêng). */
export function resolveAhamoveFeeParts(opts: {
  fee?: number | null;
  feeBefore?: number | null;
  promoCode?: string | null;
  voucherDiscount?: number | null;
}): {
  before: number | null;
  after: number | null;
  code: string | null;
  discount: number;
} {
  const code = opts.promoCode?.trim() || null;
  const rawAfter = opts.fee != null && !Number.isNaN(opts.fee) ? opts.fee : null;
  const rawBefore =
    opts.feeBefore != null && !Number.isNaN(opts.feeBefore) ? opts.feeBefore : null;
  let discount =
    opts.voucherDiscount != null && opts.voucherDiscount > 0
      ? Math.round(opts.voucherDiscount)
      : rawBefore != null && rawAfter != null && rawBefore > rawAfter
        ? Math.round(rawBefore - rawAfter)
        : 0;
  let before = rawBefore ?? rawAfter;
  let after = rawAfter;
  // total_price chưa trừ voucher nhưng có voucher_discount → tự tính phí sau.
  if (code && discount > 0 && before != null && (after == null || after >= before)) {
    after = Math.max(0, Math.round(before - discount));
  }
  if (before != null && after != null && before > after && discount <= 0) {
    discount = Math.round(before - after);
  }
  return { before, after, code, discount };
}

/** Dòng phí Aha ước tính / sau book — hiện rõ voucher nếu có. */
export function formatAhamoveFeeLine(opts: {
  fee?: number | null;
  feeBefore?: number | null;
  promoCode?: string | null;
  voucherDiscount?: number | null;
  brand?: string;
}): string {
  const brand = opts.brand ?? "Ahamove";
  const { before, after, code, discount } = resolveAhamoveFeeParts(opts);
  if (after == null) return "";
  const feeStr = after.toLocaleString("vi-VN");
  if (code && discount > 0 && before != null && before > after) {
    return `Phí ${brand} ~${feeStr}đ (gốc ${before.toLocaleString("vi-VN")}đ · voucher ${code} −${discount.toLocaleString("vi-VN")}đ)`;
  }
  if (code && discount > 0) {
    return `Phí ${brand} ~${feeStr}đ (voucher ${code} −${discount.toLocaleString("vi-VN")}đ)`;
  }
  if (code) return `Phí ${brand} ~${feeStr}đ (voucher ${code})`;
  return `Phí ${brand} ~${feeStr}đ`;
}
