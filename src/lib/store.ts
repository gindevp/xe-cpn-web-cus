// Global store X.E — persist key `xe-vthh-v1` (chỉ session; master/đơn/chuyến lấy từ API).
// Mọi thao tác ghi phải đi qua store; state machine chặn transition sai.
import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  type Order,
  type OrderStatus,
  type Trip,
  type TripStatus,
  type Role,
  type OfficeRec,
  canonicalOfficeCode,
} from "./mock-data";
import { assignedOfficeCode, resolveViewOffice, VIEW_ALL_OFFICES } from "./office-scope";
import type { ReceiptPortion } from "./api/finance-config-api";
import {
  patchMayRaiseFare,
  requestExtraFarePayer,
  senderPaidFull,
  type ExtraFarePayer,
} from "./extra-fare-payer";
import type { AutoCallRateConfig } from "./phone-carrier";
import { apiRequest, getToken, isApiEnabled, setToken } from "./api/client";
import { clearRuntimePermissions } from "./rbac";

export type { AutoCallRateConfig };

// ---------- Types ----------
export type Session = { username: string; role: Role; office: string };

export type VehicleRec = {
  id?: number;
  bks: string;
  capacity: number;
  vehicleType?: string;
  volumeM3?: number;
  note?: string;
  officeCode?: string;
  driverName?: string;
  active?: boolean;
  /** Xe đối tác vận chuyển (Vexere linehaul). */
  partnerTruck?: boolean;
};

export type OrderEvent = {
  at: string;
  by: string;
  byStaffCode?: string;
  byName?: string;
  action: string;
  detail?: string;
};

export type Payment = {
  at: string;
  by: string;
  amount: number; // âm = hoàn
  method: "TM" | "CK" | "THE";
  kind: "TRUOC" | "SAU" | "HOAN" | "COD";
  note?: string;
};

export type PodPhoto = { at: string; by: string; url: string; label?: string };

export type FailRecord = { at: string; by: string; reason: string };

export type OrderX = Order & {
  events?: OrderEvent[];
  payments?: Payment[];
  podPhotos?: PodPhoto[];
  /** Danh sách đơn không kèm file ảnh; cờ này để biết đã có POD. */
  hasPodPhoto?: boolean;
  hasCodBillPhoto?: boolean;
  labelPrintedAt?: string;
  labelReprintCount?: number;
  failCount?: number;
  failHistory?: FailRecord[];
  receiverActualName?: string;
  receiverActualPhone?: string;
  cancelReason?: string;
  issue?: {
    type: "EXCEPTION" | "LOST" | "DAMAGED" | "CANCEL_REQUEST";
    reason?: string;
    at: string;
    by: string;
    /** Kho nguồn lúc ghi nhận — WH_IN = gửi, DEST_WH_IN = giao. */
    fromStage?: "WH_IN" | "DEST_WH_IN";
    /** Ảnh minh chứng (tùy chọn) — data-URL. */
    photos?: string[];
    resolvedAt?: string;
  };
  pendingFareApprove?: { newFare: number; reason: string; by: string; at: string };
  partnerCode?: string;
  partnerFee?: number;
  /** BALANCE = ví Ahamove, CASH = tiền mặt. */
  partnerPayMethod?: "BALANCE" | "CASH" | string;
  /** Voucher Ahamove đã áp lúc book (giảm phí CPN trả Aha). */
  partnerPromoCode?: string;
  partnerOrderId?: string;
  partnerStatus?: string;
  partnerSubStatus?: string;
  partnerTrackingUrl?: string;
  partnerDriverName?: string;
  partnerDriverPhone?: string;
  partnerPodUrl?: string;
  partnerFailReason?: string;
  partnerUpdatedAt?: string;
  partnerCodAmount?: number;
  partnerCodCollectedAt?: string;
  partnerCodCollectedBy?: string;
  partnerShipConfirmedBy?: string;
  partnerShipConfirmedAt?: string;
  /** PICKUP = chuyến lấy tận nơi, DELIVERY = chuyến giao. */
  partnerTripKind?: string;
  shipperId?: number;
  shipperName?: string;
  shipperPhone?: string;
  paymentPercent?: number; // % trước
  returnRequest?: {
    reason: string;
    requestedBy: string;
    requestedAt: string;
    status: "PENDING" | "APPROVED" | "REJECTED";
    decidedBy?: string;
    decidedAt?: string;
  };
};

export type TripX = Trip & {
  scannedCodes?: string[];
  loadedCodes?: string[]; // đơn gắn lúc xuất
  events?: OrderEvent[];
};

export type PricingRule = {
  id: string;
  /** Tuyến (Branch) display name */
  route: string;
  /** Lộ trình (Itinerary) display name — filter key with route */
  itinerary?: string;
  tier: string; // "0-2kg"
  minKg: number;
  maxKg: number;
  unit: number;
  surcharge: number;
  dimDivisor?: number;
  effectiveFrom: string;
  effectiveTo?: string;
  kmMin?: number;
  kmRate?: number;
  /** Bước tăng thêm (gram) sau mức cân tối đa */
  stepG?: number;
  /** Phí cộng thêm cho mỗi bước tăng (VND) */
  addFee?: number;
  /** SIZE = mức theo Dài × Rộng × Cao: maxKg = cân quy đổi D×R×C/5000, stepG = bước kg (gram). Mặc định KG. */
  basis?: "KG" | "SIZE";
  /** Mức SIZE: Dài / Rộng / Cao tối đa (cm). */
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
};

export type PricingLog = {
  at: string;
  by: string;
  ruleId: string;
  before: Partial<PricingRule> | null;
  after: Partial<PricingRule>;
};

export type UserRec = {
  username: string;
  role: Role;
  office: string;
  /** VP cụ thể khi nhiều VP trùng mã. */
  officeId?: number;
  active: boolean;
  passwordHash?: string;
  /** Permission group code (chức danh). Defaults to the built-in group of `role`. */
  roleGroup?: string;
  staffCode?: string;
  displayName?: string;
  /** VP được chuyển sang ngoài VP đang dùng. */
  allowedOfficeIds?: number[];
  /** Mã đối tác linehaul — bắt buộc với role DT. */
  partnerCode?: string;
};

export type AuditLog = {
  at: string;
  by: string;
  action: string;
  entityType: string;
  entityId: string;
  detail?: string;
};

export type DayClosure = {
  office: string;
  date: string; // yyyy-mm-dd
  confirmedBy: string;
  confirmedAt: string;
  reopenedBy?: string;
  reopenedAt?: string;
};

export type OfflineAction = {
  id: string;
  at: string;
  kind: "SCAN_OUT" | "SCAN_IN" | "POD_HOME" | "POD_COUNTER" | "FAIL";
  payload: any;
};

export type MapProvider = "OSM" | "GOONG";

export type Integrations = {
  ahamoveApiKey?: string;
  ahamoveMobile?: string;
  /** SĐT tài xế gọi lúc lấy hàng. Trống thì dùng ahamoveMobile. */
  ahamoveSenderMobile?: string;
  ahamoveTokenFetchedAt?: string;
  /** BE sinh khi Lưu — dùng cho URL callback Ahamove. */
  ahamoveWebhookToken?: string;
  /** BALANCE (trừ ví) | CASH (trả tài xế) */
  ahamovePaymentMethod?: "BALANCE" | "CASH";
  grabToken?: string;
  grabClientId?: string;
  grabClientSecret?: string;
  grabClientSecretConfigured?: boolean;
  grabPartnerId?: string;
  grabWebhookToken?: string;
  /** true = sandbox. false hoặc trống = production. */
  grabSandbox?: boolean;
  /** BALANCE = trừ ví Grab. CASH = trả tiền mặt cho tài xế. */
  grabPaymentMethod?: "BALANCE" | "CASH";
  /** GapOne Zalo ZNS — client_id từ app.gapone.vn */
  gaponeClientId?: string;
  gaponeClientSecret?: string;
  gaponeClientSecretConfigured?: boolean;
  /** Zalo OA id (sender) khi gửi ZNS */
  gaponeOaId?: string;
  gaponeTokenExpiresAt?: string;
  /** BE sinh — đăng ký webhook delivery trên GapOne */
  gaponeWebhookToken?: string;
  /** Hết vòng Auto Call ngày 1 (không nghe) → ZNS */
  gaponeAutocallZnsEnabled?: boolean;
  gaponeAutocallZnsTemplateId?: string;
  /** JSON map param mẫu → trường đơn */
  gaponeAutocallZnsFieldMap?: string;
  /** Khách đăng nhập web bằng SĐT → OTP qua mẫu ZNS */
  gaponeLoginOtpEnabled?: boolean;
  gaponeLoginOtpTemplateId?: string;
  gaponeLoginOtpParam?: string;
  /** SĐT test (phân cách dấu phẩy) dùng mã cố định, không gửi ZNS */
  gaponeLoginOtpTestPhones?: string;
  gaponeLoginOtpTestCode?: string;
  xanhsmToken?: string;
  /** Goong REST Places / Distance (rsapi.goong.io) */
  goongToken?: string;
  /** Goong Map tiles key (goong-js) */
  goongMapTilesKey?: string;
  /** Bản đồ pin: OSM (Leaflet) | GOONG */
  mapProvider?: MapProvider;
  telegramToken?: string;
  telegramChatId?: string;
  webhookUrl?: string;
  webhookSecret?: string; // HMAC secret
  /** Auto Call HHVN Tech */
  autocallEnabled?: boolean;
  autocallBaseUrl?: string;
  /** Chỉ gửi lên khi nhập mới — BE không trả key/secret về. */
  autocallApiKey?: string;
  autocallWebhookSecret?: string;
  autocallApiKeyConfigured?: boolean;
  autocallApiKeyMode?: "SANDBOX" | "LIVE" | "UNKNOWN";
  autocallApiKeySuffix?: string;
  autocallWebhookSecretConfigured?: boolean;
  autocallRetry?: AutoCallRetryConfig;
  /** Nhà cung cấp đang dùng gửi cuộc gọi; cấu hình mỗi bên lưu riêng. */
  autocallProvider?: AutoCallProvider;
  /** Auto Call Vtech (tongdai.ai) */
  autocallVtechBaseUrl?: string;
  autocallVtechApiKey?: string;
  autocallVtechApiKeyConfigured?: boolean;
  autocallVtechApiKeySuffix?: string;
  /** CPN sinh — gắn vào URL webhook cấu hình bên Vtech. */
  autocallVtechWebhookToken?: string;
  /** Cách tính tiền ước tính trên tab Cuộc gọi. */
  autocallRates?: AutoCallRateConfig;
  /** MinIO — ảnh/file. Secret không trả về, chỉ cờ đã lưu. */
  minioEndpoint?: string;
  minioBucket?: string;
  minioRegion?: string;
  minioAccessKey?: string;
  minioSecretKey?: string;
  minioSecretConfigured?: boolean;
  minioConfigured?: boolean;
  /** TTL ảnh MinIO (ngày). null / không set = không xóa tự động. */
  mediaRetentionAttendanceDays?: number | null;
  mediaRetentionVehicleDays?: number | null;
  mediaRetentionInventoryDays?: number | null;
  updatedAt?: string;
};

export type AutoCallProvider = "HHVN" | "VTECH";

/** CPN tự gọi lại khi cuộc gọi Auto Call không thành công. */
export type AutoCallRetryConfig = {
  enabled: boolean;
  /** Phút chờ trước lần gọi lại thứ 1, 2, … (tính từ khi có kết quả cuộc trước). Độ dài = số lần gọi lại. */
  intervals: number[];
  /** 1 = chỉ 1 đợt; N > 1 = hết đợt vẫn chưa gọi được thì hôm sau gọi lại đợt mới, tối đa N ngày. */
  days: number;
  onNoAnswer: boolean;
  onCarrierError: boolean;
  onSendError: boolean;
  /** Khung giờ gọi — áp dụng cả cuộc gọi đầu; ngoài khung thì dời sang đầu khung kế tiếp. */
  callFrom: string;
  callTo: string;
};

export type CodFeeTier = {
  /** Cận dưới: 0 = Từ 0 (gồm 0); >0 = Trên mức này (không gồm đúng bằng) */
  minAmount: number;
  /** Cận trên gồm biên; null = không giới hạn (bậc %) */
  maxAmount: number | null;
  /** Phí cố định VNĐ; null khi bậc % */
  feeAmount: number | null;
  /** % trên tiền thu hộ; null khi bậc cố định */
  feePercent: number | null;
};

export type DoorOverageSide = { kgStep: number; kgFee: number; kmStep: number; kmFee: number };

/** Phí áp dụng thêm (mưa gió / sự kiện) — bật thì cộng vào cước tận nơi. */
export type DoorExtraSide = { enabled: boolean; amount: number };

export type SurchargeConfig = {
  homeDelivery: { enabled: boolean; amount: number };
  /** percent/minFee: fallback khi chưa có tiers */
  cod: { enabled: boolean; percent: number; minFee: number; tiers: CodFeeTier[] };
  storage: { enabled: boolean; freeDays: number; feePerDay: number };
  /** Phí khai báo giá trị 2 bậc: <= threshold thu percentUnder%, > threshold thu percentOver% */
  insurance: {
    enabled: boolean;
    threshold: number;
    percentUnder: number;
    percentOver: number;
  };
  refund: { enabled: boolean; percent: number };
  /** Vượt bậc cuối, tách lấy tận nơi và giao tận nơi. Bước = 0 thì không cộng thêm. */
  doorOverage: { pickup: DoorOverageSide; delivery: DoorOverageSide };
  /** Phí áp dụng thêm tách lấy / giao tận nơi. */
  doorExtra: { pickup: DoorExtraSide; delivery: DoorExtraSide };
  updatedAt?: string;
};

/** Bậc COD mặc định theo thẻ phí khách (mức 1–5 cố định, mức 6 = 1%). */
export const DEFAULT_COD_TIERS: CodFeeTier[] = [
  { minAmount: 0, maxAmount: 2_000_000, feeAmount: 30_000, feePercent: null },
  { minAmount: 2_000_000, maxAmount: 5_000_000, feeAmount: 40_000, feePercent: null },
  { minAmount: 5_000_000, maxAmount: 10_000_000, feeAmount: 60_000, feePercent: null },
  { minAmount: 10_000_000, maxAmount: 15_000_000, feeAmount: 80_000, feePercent: null },
  { minAmount: 15_000_000, maxAmount: 20_000_000, feeAmount: 100_000, feePercent: null },
  { minAmount: 20_000_000, maxAmount: null, feeAmount: null, feePercent: 1 },
];

const ZERO_DOOR_OVERAGE: DoorOverageSide = { kgStep: 0, kgFee: 0, kmStep: 0, kmFee: 0 };
const ZERO_DOOR_EXTRA: DoorExtraSide = { enabled: false, amount: 0 };

export const DEFAULT_SURCHARGES: SurchargeConfig = {
  homeDelivery: { enabled: false, amount: 0 },
  cod: { enabled: false, percent: 0, minFee: 0, tiers: DEFAULT_COD_TIERS.map((t) => ({ ...t })) },
  storage: { enabled: false, freeDays: 0, feePerDay: 0 },
  insurance: { enabled: false, threshold: 0, percentUnder: 0, percentOver: 0 },
  refund: { enabled: false, percent: 0 },
  doorOverage: {
    pickup: { ...ZERO_DOOR_OVERAGE },
    delivery: { ...ZERO_DOOR_OVERAGE },
  },
  doorExtra: {
    pickup: { ...ZERO_DOOR_EXTRA },
    delivery: { ...ZERO_DOOR_EXTRA },
  },
};

/** Bảng phí lấy/giao hàng tận nơi: theo khoảng cân × khoảng cách */
export type DoorFeeRule = {
  id: string;
  kind: "PICKUP" | "DELIVERY";
  minKg: number;
  maxKg: number;
  minKm: number;
  maxKm: number;
  fee: number;
};

/** Kiểu mức giảm: số tiền cố định hoặc phần trăm. */
export type FareDiscountKind = "FIXED" | "PERCENT";

/** Bậc giảm giá theo chương trình (màn Cài đặt giảm giá). Ngày yyyy-mm-dd (giờ VN). */
export type FareDiscountRule = {
  id: string;
  name: string;
  minFare: number;
  /** Mốc "đến" (tính cả); undefined = không giới hạn. */
  maxFare?: number;
  /** VNĐ khi FIXED; % (1–100) khi PERCENT. */
  discountAmount: number;
  discountType: FareDiscountKind;
  /** Trần VNĐ khi PERCENT; undefined = không giới hạn. */
  maxDiscount?: number;
  effectiveFrom?: string;
  effectiveTo?: string;
  active: boolean;
  applyCpn: boolean;
  applyPartner: boolean;
  /** Nhóm hàng áp dụng (Bảng giá); mặc định ["Khác"]. */
  goodsGroups: string[];
};

/** Mã giảm giá nhập lúc tạo đơn. */
export type FareDiscountCode = {
  id: string;
  code: string;
  name: string;
  discountAmount: number;
  discountType: FareDiscountKind;
  maxDiscount?: number;
  minFare?: number;
  effectiveFrom?: string;
  effectiveTo?: string;
  active: boolean;
  createdBy?: string;
  createdAt?: string;
};

/** Bảng giá đặc thù theo sản phẩm (ngoài bảng giá theo cân nặng) */
export type ProductPriceRule = {
  id: string;
  group: string; // Nhóm hàng: Tivi, Tủ lạnh...
  name: string; // Tên hàng hóa / quy cách
  currentPrice: number; // Bảng giá hiện tại
  price: number; // Bảng giá đề xuất/áp dụng
  note?: string;
};

export type CustomerProfile = { phone: string; name: string; lastAt: string; count: number };

// ---------- State machine ----------
const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  DRAFT: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["IN_TRANSIT", "DELIVERED", "CANCELLED", "RETURNING"],
  WAITING: ["IN_TRANSIT", "CANCELLED", "RETURNING"],
  IN_TRANSIT: ["WAITING", "AT_DEST", "RETURNING"],
  AT_DEST: ["OUT_FOR_DELIVERY", "DELIVERED", "RETURNING"],
  OUT_FOR_DELIVERY: ["DELIVERED", "FAILED_DELIVERY", "RETURNING"],
  FAILED_DELIVERY: ["OUT_FOR_DELIVERY", "AT_DEST", "DELIVERED", "RETURNING"],
  DELIVERED: ["RETURNING"],
  CANCELLED: [],
  RETURNING: [
    "RETURNED",
    "CONFIRMED",
    "WAITING",
    "IN_TRANSIT",
    "AT_DEST",
    "OUT_FOR_DELIVERY",
    "FAILED_DELIVERY",
    "DELIVERED",
  ],
  RETURNED: ["RETURNING"],
};

export function canTransitionOrder(from: OrderStatus, to: OrderStatus) {
  return ORDER_TRANSITIONS[from]?.includes(to) ?? false;
}

const TRIP_TRANSITIONS: Record<TripStatus, TripStatus[]> = {
  CREATED: ["LOADING", "CANCELLED"],
  LOADING: ["DEPARTED", "CANCELLED"],
  DEPARTED: ["UNLOADING"],
  UNLOADING: ["CLOSED"],
  CLOSED: [],
  CANCELLED: [],
};

export function canTransitionTrip(from: TripStatus, to: TripStatus) {
  return TRIP_TRANSITIONS[from]?.includes(to) ?? false;
}

// ---------- Helpers ----------
const nowIso = () => new Date().toISOString();

function humanReceiptError(raw?: string): string {
  const m = String(raw ?? "");
  if (/receiptNotConfirmed|not confirmed/i.test(m)) {
    return "Phiếu thu chưa được xác nhận (đã hoàn tác hoặc chưa thu)";
  }
  if (/receiptAlreadyConfirmed|already confirmed/i.test(m)) {
    return "Phiếu thu đã được xác nhận";
  }
  if (/receiptUnconfirmExpired|after midnight|after 24 hours/i.test(m)) {
    return "Đã qua 0h — không hoàn tác phiếu xác nhận ngày trước";
  }
  if (/receiptProofRequired|proof image is required|Transaction proof/i.test(m)) {
    return "Vui lòng thêm ảnh giao dịch khi xác nhận thu";
  }
  if (/receiptProofTooLarge|Proof image too large/i.test(m)) {
    return "Ảnh giao dịch quá lớn — hãy chụp lại hoặc chọn ảnh nhỏ hơn";
  }
  if (/^error\./i.test(m)) return m;
  return m;
}
const rid = () => Math.random().toString(36).slice(2, 10);

export type ReceiptRec = {
  code: string;
  createdBy: string;
  payer: string; // người nộp tiền (điều phối viên)
  payerCode?: string; // mã nhân viên
  /** Họ tên hồ sơ nhân viên (API); không có thì dùng payer / createdBy. */
  payerName?: string;
  createdByName?: string;
  createdAt: string;
  /** Thời điểm nhận tiền khách (payment/POD); fallback createdAt. */
  customerPaidAt?: string;
  total: number;
  orderCodes: string[];
  /** Số tiền thu theo từng mã đơn trên phiếu (nếu API có lines). */
  lineAmounts?: Record<string, number>;
  /** Tiền COD theo mã đơn (từ đơn gắn phiếu). */
  lineCodAmounts?: Record<string, number>;
  office?: string;
  confirmedAt?: string;
  confirmedBy?: string;
  /** Ảnh chứng từ giao dịch khi KT/AD xác nhận thu (danh sách từ API không kèm — tải khi bấm xem). */
  confirmProofImage?: string;
  hasConfirmProof?: boolean;
  /** NV đã gửi ảnh chuyển khoản từ app Nộp tiền — KT xác nhận dùng luôn ảnh này. */
  hasTransferProof?: boolean;
  /** Nội dung KT/AD nhập khi xác nhận thu (cấn trừ, ghi chú). */
  confirmNote?: string;
  /** Nội dung chuyển khoản theo mẫu cấu hình QR nộp tiền (API danh sách). */
  transferContent?: string;
  /** Mã giao dịch OnePay khi thu hộ phiếu. */
  paidTransId?: string;
};

function vehicleToApiBody(v: VehicleRec, id?: number) {
  return {
    ...(id != null ? { id } : {}),
    plateNumber: v.bks,
    capacityKg: v.capacity,
    vehicleType: v.vehicleType || null,
    volumeM3: v.volumeM3 ?? null,
    note: v.note || null,
    active: v.active !== false,
    partnerTruck: v.partnerTruck === true,
    office: v.officeCode ? { code: v.officeCode } : null,
    defaultDriver: v.driverName ? { fullName: v.driverName } : null,
  };
}

// ---------- Store ----------
type State = {
  session: Session | null;
  /** Admin-selected viewing office; non-admin is always the assigned office. */
  viewOffice: string;
  hydrated: boolean;
  orders: OrderX[];
  trips: TripX[];
  pricingRules: PricingRule[];
  pricingLogs: PricingLog[];
  users: UserRec[];
  auditLogs: AuditLog[];
  receipts: ReceiptRec[];
  dayClosures: DayClosure[];
  offlineQueue: OfflineAction[];
  customerProfiles: Record<string, CustomerProfile>;
  integrations: Integrations;
  surcharges: SurchargeConfig;
  doorFees: DoorFeeRule[];
  fareDiscountRules: FareDiscountRule[];
  fareDiscountCodes: FareDiscountCode[];
  productPricing: ProductPriceRule[];
  online: boolean;
  // masters
  offices: OfficeRec[];
  routes: string[];
  vehicles: VehicleRec[];
  drivers: string[];
};

type Actions = {
  setHydrated: (v: boolean) => void;
  setOnline: (v: boolean) => void;
  // auth
  login: (u: string, p: string) => Promise<{ ok: true; role: Role } | { ok: false; error: string }>;
  logout: () => void;
  setViewOffice: (code: string) => void;
  // audit
  audit: (a: Omit<AuditLog, "at" | "by"> & { by?: string }) => void;
  addReceipt: (
    r: Omit<ReceiptRec, "code" | "createdAt" | "createdBy"> & {
      code?: string;
      /** due theo candidates — tránh store đơn cũ sau POD */
      lineAmounts?: Record<string, number>;
      /** SENDER | DELIVERY theo candidates; thiếu = BE tự phân bổ */
      linePortions?: Record<string, ReceiptPortion | undefined>;
    },
  ) => ReceiptRec;
  // order
  addOrder: (
    o: OrderX,
    opts?: { skipApi?: boolean; confirmDailyOverflow?: boolean; requestSenderTransfer?: boolean },
  ) => Promise<
    /** warning: đơn đã tạo trên BE nhưng bước phụ (ghi thu đầu gửi) lỗi — không được tạo lại. */
    | { ok: true; code: string; warning?: string; collect?: import("./api/domain-api").GuestCollect | null }
    /** needsDailyOverflowConfirm: VP đã tạo >1000 đơn hôm nay — hỏi nhân viên rồi gọi lại với confirmDailyOverflow. */
    | { ok: false; error: string; needsDailyOverflowConfirm?: boolean }
  >;
  updateOrder: (
    code: string,
    patch: Partial<OrderX>,
    opts?: {
      eventAction?: string;
      eventDetail?: string;
      extraFarePayer?: ExtraFarePayer;
      returnCollect?: { amount: number; method: "TM" | "CK" | "THE" };
    },
  ) => Promise<boolean>;
  /** Ghi lịch sử thao tác (in tem, …) — không đổi field đơn. */
  logOrderEvent: (code: string, action: string, detail?: string) => void;
  transitionOrder: (
    code: string,
    to: OrderStatus,
    action: string,
    detail?: string,
    /** POD: nêu rõ số thu của chính lần POD này (0 = không thu tại bước này). */
    opts?: import("./api/push").PushTransitionOpts,
  ) => { ok: true } | { ok: false; error: string };
  advanceOrderLeg: (code: string) => { ok: true; finished: boolean } | { ok: false; error: string };
  addPayment: (code: string, p: Payment) => void;
  addPodPhoto: (code: string, url: string) => void;
  // trip
  addTrip: (t: TripX) => void;
  updateTrip: (code: string, patch: Partial<TripX>) => void;
  transitionTrip: (code: string, to: TripStatus) => { ok: true } | { ok: false; error: string };
  // pricing
  upsertPricing: (rule: PricingRule) => Promise<void>;
  removePricing: (id: string) => Promise<void>;
  copyPricingToRoutes: (
    sourceRoute: string,
    targetRoutes: string[],
    opts?: { replaceExisting?: boolean },
  ) => Promise<{ copiedTo: string[]; skipped: string[] }>;
  // users
  upsertUser: (u: UserRec) => { ok: true } | { ok: false; error: string };
  removeUser: (username: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  // day closure
  closeDay: (office: string, date: string, by: string) => void;
  reopenDay: (office: string, date: string, by: string) => void;
  confirmReceipt: (
    code: string,
    proofImage: string | string[],
    note?: string,
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  unconfirmReceipt: (code: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  // offline
  enqueueOffline: (a: Omit<OfflineAction, "id" | "at">) => void;
  flushOffline: () => number;
  // integrations
  setIntegrations: (i: Partial<Integrations>) => void;
  setSurcharges: (s: SurchargeConfig) => void;
  setDoorFees: (r: DoorFeeRule[]) => void;
  setFareDiscountRules: (r: FareDiscountRule[]) => void;
  setFareDiscountCodes: (r: FareDiscountCode[]) => void;
  upsertProductPrice: (r: ProductPriceRule) => void;
  removeProductPrice: (id: string) => void;
  // customer
  upsertCustomer: (phone: string, name: string) => void;
  // maintenance
  expireDrafts: () => number; // DRAFT >24h -> CANCELLED
  // masters CRUD
  addOffice: (
    code: string,
    name: string,
    extras?: {
      address?: string;
      sourceId?: number;
      latitude?: number | null;
      longitude?: number | null;
      itineraryPoint?: string;
      customerVisible?: boolean;
      dispatchVisible?: boolean;
    },
  ) => void;
  updateOffice: (
    current: OfficeRec,
    patch: {
      code?: string;
      name: string;
      address?: string;
      sourceId?: number | null;
      latitude?: number | null;
      longitude?: number | null;
      itineraryPoint?: string;
      customerVisible?: boolean;
      dispatchVisible?: boolean;
    },
  ) => void;
  removeOffice: (current: OfficeRec) => void;
  addRoute: (r: string) => void;
  updateRoute: (oldName: string, newName: string) => void;
  removeRoute: (r: string) => void;
  addVehicle: (v: VehicleRec) => void;
  updateVehicle: (bks: string, patch: VehicleRec) => void;
  removeVehicle: (bks: string) => Promise<number>;
  /** Xoá nhiều xe; trả về số xe máy chủ từ chối xoá. */
  removeVehicles: (plates: string[]) => Promise<number>;
  addDriver: (n: string) => void;
  updateDriver: (oldName: string, newName: string) => void;
  removeDriver: (n: string) => Promise<number>;
  /** Xoá nhiều tài xế; trả về số tài xế máy chủ từ chối xoá. */
  removeDrivers: (names: string[]) => Promise<number>;
};

export type Store = State & Actions;

export const useStore = create<Store>()(
  persist(
    (set, get) => ({
      session: null,
      viewOffice: "",
      hydrated: false,
      orders: [],
      trips: [],
      pricingRules: [],
      pricingLogs: [],
      users: [],
      auditLogs: [],
      receipts: [],
      dayClosures: [],
      offlineQueue: [],
      customerProfiles: {},
      integrations: {},
      surcharges: DEFAULT_SURCHARGES,
      doorFees: [],
      fareDiscountRules: [],
      fareDiscountCodes: [],
      productPricing: [],
      online: typeof navigator !== "undefined" ? navigator.onLine : true,
      offices: [],
      routes: [],
      vehicles: [],
      drivers: [],

      setHydrated: (v) => set({ hydrated: v }),
      setOnline: (v) => set({ online: v }),

      login: async (username, password) => {
        const { isApiEnabled } = await import("./api/client");
        if (isApiEnabled()) {
          const { loginWithApi } = await import("./api/auth-api");
          const { syncAllFromApi } = await import("./api/sync");
          const r = await loginWithApi(username, password);
          if (!r.ok) return r;
          const assigned = r.office && r.office !== "ALL" ? r.office : "";
          set({
            session: { username: r.username, role: r.role, office: r.office },
            viewOffice: r.office === "ALL" ? assigned || get().viewOffice || "ALL" : assigned,
          });
          get().audit({ action: "LOGIN", entityType: "user", entityId: r.username, detail: "API" });
          // Chạy đồng bộ ở nền — không chặn return của login() (tránh delay toast và giật redirect về màn mặc định).
          void syncAllFromApi().catch((e: any) => {
            get().audit({
              action: "API_SYNC_FAIL",
              entityType: "session",
              entityId: r.username,
              detail: e?.message ?? "sync",
            });
          });
          return { ok: true, role: r.role };
        }
        return { ok: false, error: "API chưa cấu hình" };
      },
      logout: () => {
        const s = get().session;
        if (s) get().audit({ action: "LOGOUT", entityType: "user", entityId: s.username });
        // Xóa JWT đồng bộ trước redirect — nếu đợi POST logout-session rồi mới clear,
        // AppShell reload /login còn token → hydrateFromToken đăng nhập lại (phải bấm 2–3 lần).
        const token = getToken();
        setToken(null);
        clearRuntimePermissions();
        set({ session: null, viewOffice: "" });
        if (token && isApiEnabled()) {
          void apiRequest("/api/logout-session", {
            method: "POST",
            auth: false,
            headers: { Authorization: `Bearer ${token}` },
          }).catch(() => undefined);
        }
      },

      setViewOffice: (code) => {
        const next = code?.trim() || "";
        if (get().viewOffice === next) return;
        set({ viewOffice: next });
        if (!get().session || !get().hydrated) return;
        void import("./api/sync").then((m) => m.syncOrdersFromApi().catch(() => undefined));
      },

      audit: (a) => {
        const by = a.by ?? get().session?.username ?? "system";
        set((st) => ({
          auditLogs: [
            ...st.auditLogs,
            {
              at: nowIso(),
              by,
              action: a.action,
              entityType: a.entityType,
              entityId: a.entityId,
              detail: a.detail,
            },
          ].slice(-2000),
        }));
      },

      addReceipt: (r) => {
        const st = get();
        const viewOffice = resolveViewOffice(st.session, st.viewOffice);
        const payerKey = (r.payerCode ?? r.payer ?? "").trim().toUpperCase();
        const payerUser = payerKey
          ? st.users.find((u) => u.username.trim().toUpperCase() === payerKey)
          : undefined;
        const payerOffice = assignedOfficeCode(payerUser?.office);
        const officeCode =
          (r.office && r.office !== VIEW_ALL_OFFICES ? r.office : undefined) ||
          payerOffice ||
          assignedOfficeCode(viewOffice) ||
          (st.session?.office !== VIEW_ALL_OFFICES ? st.session?.office : undefined);
        const seq = st.receipts.length + 1;
        const rec: ReceiptRec = {
          code:
            r.code ??
            `PT${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${String(seq).padStart(4, "0")}`,
          createdBy: st.session?.username ?? "system",
          createdAt: nowIso(),
          payer: r.payer,
          payerCode: r.payerCode,
          total: r.total,
          orderCodes: r.orderCodes,
          lineAmounts: r.lineAmounts,
          office: officeCode,
        };
        set((s) => ({ receipts: [rec, ...s.receipts] }));
        void (async () => {
          try {
            const { isApiEnabled } = await import("./api/client");
            if (!isApiEnabled() || !get().online) return;
            const fin = await import("./api/finance-config-api");
            const created = await fin.createReceipt({
              payerName: rec.payer,
              payerCode: rec.payerCode,
              officeCode: rec.office && rec.office !== "ALL" ? rec.office : undefined,
              lines: rec.orderCodes.map((orderCode) => {
                const fromLine = r.lineAmounts?.[orderCode];
                if (fromLine != null && Number.isFinite(fromLine)) {
                  return {
                    orderCode,
                    amountCollected: Math.max(0, fromLine),
                    portion: r.linePortions?.[orderCode],
                  };
                }
                const o = get().orders.find((x) => x.code === orderCode);
                const due = Math.max(0, (o?.fare ?? 0) - (o?.paidAmount ?? 0));
                const cod = Math.max(0, o?.codAmount ?? 0);
                return { orderCode, amountCollected: due + cod };
              }),
            });
            set((s) => ({
              receipts: s.receipts.map((x) => (x.code === rec.code ? created : x)),
            }));
            const { syncOrdersFromApi, syncFinanceFromApi } = await import("./api/sync");
            await Promise.all([syncOrdersFromApi(), syncFinanceFromApi().catch(() => undefined)]);
          } catch (e: any) {
            get().audit({
              action: "API_SYNC_FAIL",
              entityType: "receipt",
              entityId: rec.code,
              detail: e?.message ?? "createReceipt",
            });
          }
        })();
        return rec;
      },

      addOrder: async (o, opts) => {
        const withEvents: OrderX = {
          ...o,
          events: o.events ?? [
            { at: nowIso(), by: get().session?.username ?? "system", action: "CREATED" },
          ],
        };

        if (opts?.skipApi) {
          set((st) => ({ orders: [withEvents, ...st.orders] }));
          return { ok: true, code: o.code };
        }

        const { isApiEnabled } = await import("./api/client");
        if (!isApiEnabled()) {
          return { ok: false, error: "API chưa cấu hình — không thể lưu đơn lên máy chủ" };
        }
        if (!get().online) {
          return { ok: false, error: "Không có kết nối mạng — vui lòng thử lại" };
        }
        if (!get().offices.length) {
          return {
            ok: false,
            error: "Danh sách văn phòng chưa tải xong — vui lòng đợi vài giây rồi thử lại",
          };
        }

        const domain = await import("./api/domain-api");
        const { resolveOfficeCodeStrict } = await import("./api/sync");
        const { embedGoodsName } = await import("./package-label");
        const { goodsTypeFromName } = await import("./mock-data");
        const goods = [
          "THUONG",
          "DE_VO",
          "DIEN_TU",
          "THUC_PHAM_KHO",
          "GIAY_TO",
          "CONG_KENH",
        ].includes(o.goodsType)
          ? o.goodsType
          : goodsTypeFromName(o.goodsType);
        const paymentTerm = ["GUI_TRA", "NHAN_TRA", "P30_70", "P50_50", "P70_30", "COD"].includes(
          o.collectForm,
        )
          ? o.collectForm
          : "GUI_TRA";
        const note = embedGoodsName(o.note, goods === o.goodsType ? undefined : o.goodsType);

        const fromOfficeCode = resolveOfficeCodeStrict(o.fromOffice);
        if (!fromOfficeCode) {
          return {
            ok: false,
            error: `Không xác định được VP gửi (“${o.fromOffice}”). Chọn lại VP hoặc tải lại trang.`,
          };
        }
        const toOfficeCode = resolveOfficeCodeStrict(o.toOffice || o.hubOffice || o.finalToOffice);
        if (!toOfficeCode) {
          return {
            ok: false,
            error: `Không xác định được VP nhận (“${o.toOffice || o.hubOffice}”). Chọn lại VP hoặc tải lại trang.`,
          };
        }
        const finalToOfficeCode = o.finalToOffice
          ? resolveOfficeCodeStrict(o.finalToOffice)
          : toOfficeCode;
        if (o.finalToOffice && !finalToOfficeCode) {
          return { ok: false, error: `Không xác định được VP đích cuối (“${o.finalToOffice}”).` };
        }

        try {
          // Legacy local DRAFT → public guest create (BE trả CONFIRMED + mã thật).
          if (o.status === "DRAFT") {
            const res = await domain.createGuestOrder({
              senderPhone: o.senderPhone,
              senderName: o.senderName,
              receiverName: o.receiverName,
              receiverPhone: o.receiverPhone,
              goodsType: goods,
              paymentTerm,
              estimatedWeightKg: o.weightKg,
              homeDelivery: o.homeDelivery,
              deliveryAddress: o.address,
              homePickup: o.homePickup,
              pickupAddress: o.pickupAddress,
              toOfficeCode,
              fromOfficeCode,
              note,
              branchCode: o.branchCode,
            });
            const mapped = await domain.getOrder(res.orderCode || res.draftCode);
            const saved: OrderX = {
              ...mapped,
              events: withEvents.events,
              address: o.address ?? mapped.address,
              pickupAddress: o.pickupAddress ?? mapped.pickupAddress,
              route: o.route,
              itinerary: o.itinerary,
            };
            set((st) => ({ orders: [saved, ...st.orders.filter((x) => x.code !== o.code)] }));
            return { ok: true, code: saved.code };
          }

          const requestSenderTransfer = Boolean(opts?.requestSenderTransfer);
          const { order: created, collect: createdCollect } = await domain.createOrder({
            senderPhone: o.senderPhone,
            senderName: o.senderName,
            receiverName: o.receiverName,
            receiverPhone: o.receiverPhone,
            goodsType: goods,
            paymentTerm,
            fromOfficeCode,
            toOfficeCode,
            finalToOfficeCode: finalToOfficeCode ?? toOfficeCode,
            weightKg: o.weightKg,
            quantity: o.quantity ?? 1,
            homeDelivery: o.homeDelivery,
            homePickup: o.homePickup,
            qrDropOff: o.qrDropOff,
            linehaulPartnerCode: o.linehaulPartnerCode,
            linehaulProvinceId: o.linehaulProvinceId,
            linehaulZoneId: o.linehaulZoneId,
            linehaulWardCode: o.linehaulWardCode,
            linehaulWardName: o.linehaulWardName,
            linehaulDestLabel: o.linehaulDestLabel,
            linehaulDestCode: o.linehaulDestCode,
            deliveryAddress: o.address,
            deliveryLat: o.deliveryLat,
            deliveryLng: o.deliveryLng,
            pickupAddress: o.pickupAddress,
            note,
            fareAmount: o.fare,
            goodsFareAmount: o.goodsFare,
            declaredFeeAmount: o.declaredFee,
            discountAmount: o.discountAmount,
            discountCode: o.discountCode || undefined,
            pickupFeeAmount: o.pickupFee,
            deliveryFeeAmount: o.deliveryFee,
            pickupKm: o.pickupKm,
            deliveryKm: o.deliveryKm,
            branchCode: o.branchCode,
            codAmount: o.codAmount ?? 0,
            codFeeAmount: o.codFee ?? 0,
            bankName: o.bankName,
            bankAccountNo: o.bankAccountNo,
            bankAccountName: o.bankAccountName,
            invoiceRequested: o.invoiceRequested,
            onCredit: o.onCredit,
            invoiceTaxCode: o.invoiceTaxCode,
            invoiceCompanyName: o.invoiceCompanyName,
            invoiceEmail: o.invoiceEmail,
            invoiceCompanyAddress: o.invoiceCompanyAddress,
            invoiceBuyerName: o.invoiceBuyerName,
            invoiceBuyerIdNumber: o.invoiceBuyerIdNumber,
            invoiceBuyerPhone: o.invoiceBuyerPhone,
            invoiceTaxLinkParty: o.invoiceTaxLinkParty,
            senderIdNumber: o.senderIdNumber,
            routeLabel: o.route,
            itineraryLabel: o.itinerary,
            confirmDailyOverflow: opts?.confirmDailyOverflow ?? false,
            requestSenderTransfer,
          });
          // Thu đầu gửi / thu một phần: ghi payment TRUOC lên BE (create DTO không nhận paidAmount).
          // Khách CK OnePay: không ghi TM — giữ unpaid để VA khớp số tiền.
          let afterPay = created;
          const prepaid = requestSenderTransfer ? 0 : Math.max(0, Math.round(Number(o.paidAmount) || 0));
          if (prepaid > 0) {
            const due = Math.max(0, Math.round((created.fare ?? 0) - (created.paidAmount ?? 0)));
            const amount = Math.min(prepaid, due);
            if (amount > 0) {
              try {
                afterPay = await domain.addOrderPayment(created.code, {
                  amount,
                  method: "TM",
                  paymentKind: "TRUOC",
                  note:
                    amount >= due
                      ? "Thu đầu gửi (người gửi thanh toán)"
                      : "Thu cước một phần đầu gửi",
                });
              } catch (payErr: any) {
                get().audit({
                  action: "API_SYNC_FAIL",
                  entityType: "order",
                  entityId: created.code,
                  detail: payErr?.message ?? "addOrderPayment",
                });
        set((st) => ({
                  orders: [
                    {
                      ...created,
                      events: withEvents.events,
                      address: o.address ?? created.address,
                      pickupAddress: o.pickupAddress ?? created.pickupAddress,
                      route: o.route ?? created.route,
                      itinerary: o.itinerary ?? created.itinerary,
                      paidAmount: created.paidAmount ?? 0,
                    },
                    ...st.orders.filter((x) => x.code !== o.code && x.code !== created.code),
                  ],
                }));
                return {
                  ok: true,
                  code: created.code,
                  warning: `Đã tạo đơn ${created.code} nhưng không ghi được thu đầu gửi (${payErr?.message ?? "lỗi"}). Ghi thanh toán trên đơn trước khi giao.`,
                };
              }
            }
          }
          const saved: OrderX = {
            ...afterPay,
            events: withEvents.events,
            address: o.address ?? afterPay.address,
            pickupAddress: o.pickupAddress ?? afterPay.pickupAddress,
            route: o.route ?? afterPay.route,
            itinerary: o.itinerary ?? afterPay.itinerary,
            hubOffice: afterPay.hubOffice ?? o.hubOffice,
            finalToOffice: afterPay.finalToOffice ?? o.finalToOffice,
            legs: afterPay.legs?.length ? afterPay.legs : o.legs,
            codAmount: o.codAmount ?? afterPay.codAmount,
            codFee: o.codFee ?? afterPay.codFee,
            goodsFare: afterPay.goodsFare ?? o.goodsFare,
            declaredFee: afterPay.declaredFee ?? o.declaredFee,
            discountAmount: afterPay.discountAmount ?? o.discountAmount,
            bankName: o.bankName ?? afterPay.bankName,
            bankAccountNo: o.bankAccountNo ?? afterPay.bankAccountNo,
            bankAccountName: o.bankAccountName ?? afterPay.bankAccountName,
            invoiceRequested: o.invoiceRequested ?? afterPay.invoiceRequested,
            invoiceTaxCode: o.invoiceTaxCode ?? afterPay.invoiceTaxCode,
            invoiceCompanyName: o.invoiceCompanyName ?? afterPay.invoiceCompanyName,
            invoiceEmail: o.invoiceEmail ?? afterPay.invoiceEmail,
            invoiceCompanyAddress: o.invoiceCompanyAddress ?? afterPay.invoiceCompanyAddress,
            invoiceBuyerName: o.invoiceBuyerName ?? afterPay.invoiceBuyerName,
            invoiceBuyerIdNumber: o.invoiceBuyerIdNumber ?? afterPay.invoiceBuyerIdNumber,
            invoiceBuyerPhone: o.invoiceBuyerPhone ?? afterPay.invoiceBuyerPhone,
            senderIdNumber: o.senderIdNumber ?? afterPay.senderIdNumber,
            paidAmount: afterPay.paidAmount ?? o.paidAmount,
          };
          set((st) => ({ orders: [saved, ...st.orders.filter((x) => x.code !== o.code)] }));
          return { ok: true, code: saved.code, collect: createdCollect };
        } catch (e: any) {
          const { isDailyOverflowError } = await import("./api/order-code");
          if (isDailyOverflowError(e)) {
            return {
              ok: false,
              needsDailyOverflowConfirm: true,
              error: `Văn phòng ${fromOfficeCode} đã tạo hơn 1000 đơn hôm nay`,
            };
          }
          get().audit({
            action: "API_SYNC_FAIL",
            entityType: "order",
            entityId: o.code,
            detail: e?.message ?? "createOrder",
          });
          return { ok: false, error: e?.message ?? "Không lưu được đơn lên máy chủ" };
        }
      },

      updateOrder: (code, patch, opts) => {
        const prev = get().orders.find((x) => x.code === code || x.draftCode === code);
        if (prev && !opts?.extraFarePayer && senderPaidFull(prev) && patchMayRaiseFare(prev, patch)) {
          return requestExtraFarePayer(prev, patch.fare).then((payer) =>
            payer ? get().updateOrder(code, patch, { ...opts, extraFarePayer: payer }) : false,
          );
        }
        const by = get().session?.username ?? "system";
        const at = nowIso();
        const eventAction = opts?.eventAction?.trim();
        const eventDetail = opts?.eventDetail?.trim();
        set((st) => ({
          orders: st.orders.map((o) => {
            if (o.code !== code && o.draftCode !== code) return o;
            const next: OrderX = { ...o, ...patch, updatedAt: at };
            if (eventAction) {
              next.events = [
                ...(o.events ?? []),
                { at, by, action: eventAction, detail: eventDetail?.slice(0, 255) },
              ];
            }
            return next;
          }),
        }));
        return import("./api/push").then((m) =>
          m.pushOrderPatch(prev?.code ?? code, patch, prev, opts),
        );
      },
      logOrderEvent: (code, action, detail) => {
        const prev = get().orders.find((x) => x.code === code || x.draftCode === code);
        if (!prev) return;
        const by = get().session?.username ?? "system";
        const at = nowIso();
        const act = action.trim() || "EVENT";
        const det = detail?.trim()?.slice(0, 255);
        const isPrint = act.toUpperCase() === "PRINT";
        set((st) => ({
          orders: st.orders.map((o) => {
            if (o.code !== prev.code) return o;
            const reprint =
              isPrint && o.labelPrintedAt
                ? (o.labelReprintCount ?? 0) + 1
                : isPrint
                  ? 0
                  : o.labelReprintCount;
            return {
              ...o,
              ...(isPrint ? { labelPrintedAt: at, labelReprintCount: reprint } : {}),
              updatedAt: at,
              events: [...(o.events ?? []), { at, by, action: act, detail: det }],
            };
          }),
        }));
        get().audit({
          action: act,
          entityType: "order",
          entityId: prev.code,
          detail: det,
        });
        void import("./api/push").then((m) => m.pushOrderEvent(prev.code, act, det));
      },
      transitionOrder: (code, to, action, detail, opts) => {
        const st = get();
        const o = st.orders.find((x) => x.code === code || x.draftCode === code);
        if (!o) return { ok: false, error: "Không tìm thấy đơn (E-STATE-404)" };
        if (o.status === to) return { ok: true };
        if (!canTransitionOrder(o.status, to))
          return { ok: false, error: `Không thể chuyển ${o.status}→${to} (E-STATE-001)` };
        if (to === "DELIVERED" && (o.status === "CONFIRMED" || o.status === "WAITING")) {
          const from =
            canonicalOfficeCode(o.fromOffice) || (o.fromOffice ?? "").trim().toUpperCase();
          const destRaw = o.finalToOffice || o.toOffice;
          const dest = canonicalOfficeCode(destRaw) || (destRaw ?? "").trim().toUpperCase();
          if (!from || from !== dest) {
            return {
              ok: false,
              error: "Hàng chưa về VP nhận (còn ở VP gửi, chưa đi chuyến) — không thể giao",
            };
          }
        }
        const by = st.session?.username ?? "system";
        const clearStage = to === "DELIVERED" || to === "CANCELLED" || to === "RETURNED";
        set({
          orders: st.orders.map((x) =>
            x.code === o.code
              ? {
                  ...x,
                  status: to,
                  ...(clearStage ? { stage: undefined } : {}),
                  updatedAt: nowIso(),
                  events: [...(x.events ?? []), { at: nowIso(), by, action, detail }],
                }
              : x,
          ),
        });
        get().audit({
          action,
          entityType: "order",
          entityId: o.code,
          detail: `${o.status}→${to}${detail ? " · " + detail : ""}`,
        });
        void import("./api/push").then((m) =>
          m.pushOrderTransition(o.code, to, action, detail, o, opts),
        );
        return { ok: true };
      },

      advanceOrderLeg: (code) => {
        const st = get();
        const o = st.orders.find((x) => x.code === code || x.draftCode === code);
        if (!o) return { ok: false, error: "Không tìm thấy đơn" };
        if (!o.legs || o.legs.length < 2)
          return { ok: false, error: "Đơn không có chặng tiếp theo" };
        const cur = o.currentLegIndex ?? 0;
        const by = st.session?.username ?? "system";
        const at = nowIso();
        // Đánh dấu chặng hiện tại đã đến (AT_HUB nếu còn chặng sau, AT_DEST nếu là chặng cuối).
        const isLast = cur >= o.legs.length - 1;
        const newLegs = o.legs.map((l, i) => {
          if (i !== cur) return l;
          return {
            ...l,
            status: isLast ? ("AT_DEST" as const) : ("AT_HUB" as const),
            arrivedAt: at,
          };
        });
        if (isLast) {
          // Chặng cuối: chuyển đơn sang AT_DEST như bình thường.
          set({
            orders: st.orders.map((x) =>
              x.code === o.code
                ? {
                    ...x,
                    legs: newLegs,
                    status: "AT_DEST" as OrderStatus,
                    updatedAt: at,
                    events: [
                      ...(x.events ?? []),
                      {
                        at,
                        by,
                        action: "LEG_ARRIVE_DEST",
                        detail: `Chặng ${cur + 1}/${o.legs!.length} đến VP đích`,
                      },
                    ],
                  }
                : x,
            ),
          });
          get().audit({ action: "LEG_ARRIVE_DEST", entityType: "order", entityId: o.code });
          void import("./api/push").then((m) => m.pushAdvanceLeg(o.code, o));
          return { ok: true, finished: true };
        }
        // Còn chặng sau: reset để đơn quay lại "Đơn chờ gán xe" tại hub.
        const nextLeg = o.legs[cur + 1];
        set({
          orders: st.orders.map((x) =>
            x.code === o.code
              ? {
                  ...x,
                  legs: newLegs,
                  currentLegIndex: cur + 1,
                  fromOffice: nextLeg.fromOffice,
                  toOffice: nextLeg.toOffice,
                  tripCode: undefined,
                  status: "CONFIRMED" as OrderStatus,
                  updatedAt: at,
                  events: [
                    ...(x.events ?? []),
                    {
                      at,
                      by,
                      action: "LEG_ARRIVE_HUB",
                      detail: `Chặng ${cur + 1}/${o.legs!.length} đến hub ${o.legs![cur].toOffice}`,
                    },
                    {
                      at,
                      by,
                      action: "LEG_START",
                      detail: `Bắt đầu chặng ${cur + 2}/${o.legs!.length}: ${nextLeg.fromOffice} → ${nextLeg.toOffice}`,
                    },
                  ],
                }
              : x,
          ),
        });
        get().audit({
          action: "LEG_ADVANCE",
          entityType: "order",
          entityId: o.code,
          detail: `→ chặng ${cur + 2}`,
        });
        void import("./api/push").then((m) => m.pushAdvanceLeg(o.code, o));
        return { ok: true, finished: false };
      },

      addPayment: (code, p) =>
        set((st) => ({
          orders: st.orders.map((o) => {
            if (o.code !== code && o.draftCode !== code) return o;
            const payments = [...(o.payments ?? []), p];
            const paidAmount = payments.reduce((s, x) => s + x.amount, 0);
            return { ...o, payments, paidAmount, updatedAt: nowIso() };
          }),
        })),

      addPodPhoto: (code, url) =>
        set((st) => ({
          orders: st.orders.map((o) =>
            o.code === code
              ? {
                  ...o,
                  podPhotos: [
                    ...(o.podPhotos ?? []),
                    { at: nowIso(), by: st.session?.username ?? "system", url },
                  ].slice(0, 3),
                  updatedAt: nowIso(),
                }
              : o,
          ),
        })),

      addTrip: (t) => set((st) => ({ trips: [t, ...st.trips] })),
      updateTrip: (code, patch) =>
        set((st) => ({
          trips: st.trips.map((t) => (t.code === code ? { ...t, ...patch } : t)),
        })),
      transitionTrip: (code, to) => {
        const st = get();
        const t = st.trips.find((x) => x.code === code);
        if (!t) return { ok: false, error: "Không tìm thấy chuyến" };
        if (!canTransitionTrip(t.status, to))
          return { ok: false, error: `Không thể chuyển ${t.status}→${to} (E-TRIP-001)` };
        set({ trips: st.trips.map((x) => (x.code === code ? { ...x, status: to } : x)) });
        get().audit({
          action: "TRIP_" + to,
          entityType: "trip",
          entityId: code,
          detail: `${t.status}→${to}`,
        });
        void import("./api/push").then((m) => m.pushTripTransition(code, to, t));
        return { ok: true };
      },

      removePricing: async (id) => {
        const { isApiEnabled } = await import("./api/client");
        if (isApiEnabled() && get().online) {
          try {
            const fin = await import("./api/finance-config-api");
            await fin.deletePricingRule(id);
            const rules = await fin.fetchPricingRules();
            set({ pricingRules: rules });
            get().audit({ action: "PRICING_DELETE", entityType: "pricing", entityId: id });
            return;
          } catch (e: any) {
            get().audit({
              action: "API_SYNC_FAIL",
              entityType: "pricing",
              entityId: id,
              detail: e?.message,
            });
            throw e;
          }
        }
        set((st) => ({ pricingRules: st.pricingRules.filter((r) => r.id !== id) }));
        get().audit({ action: "PRICING_DELETE", entityType: "pricing", entityId: id });
      },

      upsertPricing: async (rule) => {
        const st = get();
        const existing = st.pricingRules.find((r) => r.id === rule.id);
        const { isApiEnabled } = await import("./api/client");
        if (isApiEnabled() && get().online) {
          try {
            const fin = await import("./api/finance-config-api");
            const saved = await fin.savePricingRule(rule);
            set({
              pricingRules: existing
                ? st.pricingRules.map((r) => (r.id === rule.id ? saved : r))
                : [...st.pricingRules.filter((r) => r.id !== rule.id), saved],
              pricingLogs: [
                ...st.pricingLogs,
                {
                  at: nowIso(),
                  by: st.session?.username ?? "system",
                  ruleId: saved.id,
                  before: existing ?? null,
                  after: saved,
                },
              ],
            });
            get().audit({
              action: existing ? "PRICING_UPDATE" : "PRICING_CREATE",
              entityType: "pricing",
              entityId: saved.id,
            });
            return;
          } catch (e: any) {
            get().audit({
              action: "API_SYNC_FAIL",
              entityType: "pricing",
              entityId: rule.id,
              detail: e?.message,
            });
            throw e;
          }
        }
        set({
          pricingRules: existing
            ? st.pricingRules.map((r) => (r.id === rule.id ? rule : r))
            : [...st.pricingRules, rule],
          pricingLogs: [
            ...st.pricingLogs,
            {
              at: nowIso(),
              by: st.session?.username ?? "system",
              ruleId: rule.id,
              before: existing ?? null,
              after: rule,
            },
          ],
        });
        get().audit({
          action: existing ? "PRICING_UPDATE" : "PRICING_CREATE",
          entityType: "pricing",
          entityId: rule.id,
        });
      },

      copyPricingToRoutes: async (sourceRoute, targetRoutes, opts) => {
        const replaceExisting = opts?.replaceExisting !== false;
        const { isApiEnabled } = await import("./api/client");
        if (isApiEnabled() && get().online) {
          const fin = await import("./api/finance-config-api");
          const result = await fin.copyPricingToRoutes({
            sourceRoute,
            targetRoutes,
            rules: get().pricingRules,
            replaceExisting,
          });
          const rules = await fin.fetchPricingRules();
          set({ pricingRules: rules });
          get().audit({
            action: "PRICING_COPY",
            entityType: "pricing",
            entityId: sourceRoute,
            detail: `→ ${result.copiedTo.join(", ") || "(none)"}; skip ${result.skipped.join(", ") || "-"}`,
          });
          return result;
        }
        // Offline: clone in local store only
        const sourceRules = get()
          .pricingRules.filter((r) => r.route === sourceRoute)
          .slice()
          .sort((a, b) => a.minKg - b.minKg);
        if (!sourceRules.length) throw new Error(`Tuyến «${sourceRoute}» chưa có mức cước để copy`);
        const copiedTo: string[] = [];
        const skipped: string[] = [];
        set((st) => {
          let next = [...st.pricingRules];
          for (const target of targetRoutes) {
            if (!target || target === sourceRoute) continue;
            const existing = next.filter((r) => r.route === target);
            if (existing.length && !replaceExisting) {
              skipped.push(target);
              continue;
            }
            if (existing.length && replaceExisting) {
              next = next.filter((r) => r.route !== target);
            }
            for (const src of sourceRules) {
              next.push({
                ...src,
                id: "PR-" + Math.random().toString(36).slice(2, 10).toUpperCase(),
                route: target,
                effectiveFrom: nowIso(),
                effectiveTo: undefined,
              });
            }
            copiedTo.push(target);
          }
          return { pricingRules: next };
        });
        return { copiedTo, skipped };
      },

      upsertUser: (u) => {
        const st = get();
        const existing = st.users.find((x) => x.username === u.username);
        if (!existing && st.users.some((x) => x.username === u.username))
          return { ok: false, error: "Trùng username" };
        // Mật khẩu chỉ gửi lên máy chủ một lần, không giữ trong danh sách — tránh lần sửa sau gửi lại mật khẩu cũ.
        const kept = { ...u, passwordHash: undefined };
        set({
          users: existing
            ? st.users.map((x) => (x.username === u.username ? { ...x, ...kept } : x))
            : [...st.users, kept],
        });
        get().audit({
          action: existing ? "USER_UPDATE" : "USER_CREATE",
          entityType: "user",
          entityId: u.username,
        });
        void (async () => {
          try {
            const { isApiEnabled } = await import("./api/client");
            if (!isApiEnabled() || !get().online) return;
            const { upsertStaffUser } = await import("./api/staff-admin-api");
            let password: string | undefined;
            if (u.passwordHash) {
              try {
                password = atob(u.passwordHash);
              } catch {
                password = undefined;
              }
            }
            await upsertStaffUser({
              username: u.username,
              roleCode: u.role,
              officeCode: u.office,
              officeId: u.officeId,
              active: u.active,
              password,
              roleGroupCode: u.roleGroup,
              staffCode: u.staffCode,
              displayName: u.displayName,
              allowedOfficeIds: u.allowedOfficeIds,
              partnerCode: u.partnerCode,
            });
            if (!existing) {
              const { syncStaffFromApi } = await import("./api/sync");
              void syncStaffFromApi().catch(() => undefined);
            }
          } catch (e: any) {
            console.warn("upsertStaffUser failed", e);
            const { toast } = await import("sonner");
            toast.error(e?.message || "Không lưu được tài khoản");
            const { syncStaffFromApi } = await import("./api/sync");
            void syncStaffFromApi().catch(() => undefined);
          }
        })();
        return { ok: true };
      },

      removeUser: async (username) => {
        const login = username.trim().toLowerCase();
        const self = get().session?.username?.toLowerCase() === login;
        if (self) return { ok: false, error: "Không thể xóa chính tài khoản đang đăng nhập" };
        const prev = get().users;
        set((st) => ({ users: st.users.filter((u) => u.username.toLowerCase() !== login) }));
        try {
          const { isApiEnabled } = await import("./api/client");
          if (isApiEnabled() && get().online) {
            const { deleteStaffUser } = await import("./api/staff-admin-api");
            await deleteStaffUser(login);
          }
          get().audit({ action: "USER_DELETE", entityType: "user", entityId: login });
          return { ok: true };
        } catch (e: any) {
          set({ users: prev });
          return { ok: false, error: e?.message || "Không xóa được tài khoản" };
        }
      },

      closeDay: (office, date, by) => {
        set((st) => ({
          dayClosures: [
            ...st.dayClosures.filter((c) => !(c.office === office && c.date === date)),
            { office, date, confirmedBy: by, confirmedAt: nowIso() },
          ],
        }));
        get().audit({ action: "DAY_CLOSE", entityType: "day", entityId: `${office}-${date}`, by });
        void (async () => {
          try {
            const { isApiEnabled } = await import("./api/client");
            if (!isApiEnabled() || !get().online) return;
            const fin = await import("./api/finance-config-api");
            const dto = await fin.closeDayApi(office, date);
            set((st) => ({
              dayClosures: [
                ...st.dayClosures.filter((c) => !(c.office === office && c.date === date)),
                dto,
              ],
            }));
          } catch (e: any) {
            get().audit({
              action: "API_SYNC_FAIL",
              entityType: "day",
              entityId: `${office}-${date}`,
              detail: e?.message ?? "closeDay",
            });
          }
        })();
      },
      reopenDay: (office, date, by) => {
        set((st) => ({
          dayClosures: st.dayClosures.map((c) =>
            c.office === office && c.date === date
              ? { ...c, reopenedBy: by, reopenedAt: nowIso() }
              : c,
          ),
        }));
        get().audit({ action: "DAY_REOPEN", entityType: "day", entityId: `${office}-${date}`, by });
        void (async () => {
          try {
            const { isApiEnabled } = await import("./api/client");
            if (!isApiEnabled() || !get().online) return;
            const fin = await import("./api/finance-config-api");
            const dto = await fin.reopenDayApi(office, date);
            set((st) => ({
              dayClosures: [
                ...st.dayClosures.filter((c) => !(c.office === office && c.date === date)),
                dto,
              ],
            }));
          } catch (e: any) {
            get().audit({
              action: "API_SYNC_FAIL",
              entityType: "day",
              entityId: `${office}-${date}`,
              detail: e?.message ?? "reopenDay",
            });
          }
        })();
      },

      confirmReceipt: async (code, proofImage, note) => {
        const existing = get().receipts.find((r) => r.code === code);
        if (!existing) return { ok: false, error: "Không tìm thấy phiếu thu" };
        if (existing.confirmedAt) return { ok: false, error: "Phiếu thu đã được xác nhận" };
        const proofs = (Array.isArray(proofImage) ? proofImage : [proofImage ?? ""])
          .map((p) => p.trim())
          .filter(Boolean);
        const proof = proofs[0] ?? "";
        if (!proof) return { ok: false, error: "Vui lòng thêm ảnh giao dịch" };
        const by = get().session?.username ?? "system";
        const at = nowIso();
        try {
          const { isApiEnabled } = await import("./api/client");
          if (isApiEnabled()) {
            const fin = await import("./api/finance-config-api");
            const updated = await fin.confirmReceipt(code, proofs, note);
            set((st) => ({
              receipts: st.receipts.map((r) =>
                r.code === code
                  ? {
                      ...r,
                      ...updated,
                      confirmedAt: updated.confirmedAt ?? at,
                      confirmedBy: updated.confirmedBy ?? by,
                      confirmProofImage: updated.confirmProofImage ?? proof,
                      hasConfirmProof: true,
                    }
                  : r,
              ),
            }));
          } else {
            set((st) => ({
              receipts: st.receipts.map((r) =>
                r.code === code
                  ? {
                      ...r,
                      confirmedAt: at,
                      confirmedBy: by,
                      confirmProofImage: proof,
                      hasConfirmProof: true,
                      confirmNote: note?.trim() || undefined,
                    }
                  : r,
              ),
            }));
          }
          get().audit({
            action: "RECEIPT_CONFIRM",
            entityType: "receipt",
            entityId: code,
            detail: `Xác nhận thu bởi ${by} (có ảnh giao dịch)`,
          });
          return { ok: true };
        } catch (e: any) {
          get().audit({
            action: "API_SYNC_FAIL",
            entityType: "receipt",
            entityId: code,
            detail: e?.message ?? "confirmReceipt",
          });
          return {
            ok: false,
            error: humanReceiptError(e?.message) || "Không xác nhận được phiếu thu",
          };
        }
      },

      unconfirmReceipt: async (code) => {
        const existing = get().receipts.find((r) => r.code === code);
        if (!existing) return { ok: false, error: "Không tìm thấy phiếu thu" };
        if (!existing.confirmedAt) return { ok: false, error: "Phiếu thu chưa được xác nhận" };
        const confirmedMs = Date.parse(existing.confirmedAt);
        if (Number.isFinite(confirmedMs)) {
          const dayOf = (ms: number) =>
            new Intl.DateTimeFormat("en-CA", {
              timeZone: "Asia/Ho_Chi_Minh",
              year: "numeric",
              month: "2-digit",
              day: "2-digit",
            }).format(new Date(ms));
          if (dayOf(confirmedMs) !== dayOf(Date.now())) {
            return { ok: false, error: "Đã qua 0h — không hoàn tác phiếu xác nhận ngày trước" };
          }
        }
        const by = get().session?.username ?? "system";
        const prevBy = existing.confirmedBy ?? "—";
        const clearLocal = () =>
          set((st) => ({
            receipts: st.receipts.map((r) =>
              r.code === code
                ? {
                    ...r,
                    confirmedAt: undefined,
                    confirmedBy: undefined,
                    confirmProofImage: undefined,
                    confirmNote: undefined,
                    hasConfirmProof: false,
                  }
                : r,
            ),
          }));
        try {
          const { isApiEnabled } = await import("./api/client");
          if (isApiEnabled()) {
            const fin = await import("./api/finance-config-api");
            const updated = await fin.unconfirmReceipt(code);
            set((st) => ({
              receipts: st.receipts.map((r) =>
                r.code === code
                  ? {
                      ...r,
                      ...updated,
                      confirmedAt: undefined,
                      confirmedBy: undefined,
                      confirmProofImage: undefined,
                      hasConfirmProof: Boolean(updated.hasTransferProof),
                    }
                  : r,
              ),
            }));
          } else {
            clearLocal();
          }
          get().audit({
            action: "RECEIPT_UNCONFIRM",
            entityType: "receipt",
            entityId: code,
            detail: `Hoàn tác xác nhận thu bởi ${by} (trước đó: ${prevBy})`,
          });
          return { ok: true };
        } catch (e: any) {
          const raw = String(e?.message ?? "");
          // BE cũ / race: đã không còn confirmed — đồng bộ UI và coi như thành công.
          if (/receiptNotConfirmed|not confirmed/i.test(raw)) {
            clearLocal();
            return { ok: true };
          }
          get().audit({
            action: "API_SYNC_FAIL",
            entityType: "receipt",
            entityId: code,
            detail: raw || "unconfirmReceipt",
          });
          return { ok: false, error: humanReceiptError(raw) || "Không hoàn tác được phiếu thu" };
        }
      },

      enqueueOffline: (a) =>
        set((st) => ({
          offlineQueue: [...st.offlineQueue, { id: rid(), at: nowIso(), ...a }],
        })),
      flushOffline: () => {
        const q = get().offlineQueue;
        if (!q.length) return 0;
        let replayed = 0;
        for (const item of q) {
          const st = get();
          try {
            if (item.kind === "SCAN_OUT") {
              const { trip, code, mode } = item.payload;
              const tr = st.trips.find((t) => t.code === trip);
              const order = st.orders.find((o) => o.code === code);
              if (!tr || !order) continue;
              if (mode === "remove") {
                if (!(tr.scannedCodes ?? []).includes(code)) continue;
                get().updateTrip(trip, {
                  scannedCodes: (tr.scannedCodes ?? []).filter((c) => c !== code),
                });
                get().updateOrder(code, { tripCode: undefined });
                get().transitionOrder(code, "WAITING", "SCAN_REMOVE_REPLAY", `Chuyến ${trip}`);
              } else {
                if ((tr.scannedCodes ?? []).includes(code)) continue; // idempotent
                if (order.tripCode && order.tripCode !== trip) continue;
                if (!["CONFIRMED", "WAITING"].includes(order.status)) continue;
                get().updateTrip(trip, {
                  scannedCodes: [...(tr.scannedCodes ?? []), code],
                  loadedCodes: [...(tr.loadedCodes ?? []), code],
                });
                get().updateOrder(code, { tripCode: trip });
                get().transitionOrder(code, "IN_TRANSIT", "SCAN_OUT_REPLAY", `Chuyến ${trip}`);
              }
              replayed++;
            } else if (item.kind === "SCAN_IN") {
              const { code, office } = item.payload;
              const order = st.orders.find((o) => o.code === code);
              if (!order) continue;
              if (
                ["AT_DEST", "OUT_FOR_DELIVERY", "DELIVERED", "RETURNING", "RETURNED"].includes(
                  order.status,
                )
              )
                continue;
                get().transitionOrder(code, "AT_DEST", "SCAN_IN_REPLAY", `VP ${office}`);
              replayed++;
            } else if (item.kind === "POD_HOME" || item.kind === "POD_COUNTER") {
              const { code, actualName, actualPhone, photos, amount, method } = item.payload;
              const order = st.orders.find((o) => o.code === code);
              if (!order) continue;
              if (order.status === "DELIVERED") continue; // E-POD-057 idempotent
              (photos ?? []).slice(0, 3).forEach((p: string) => get().addPodPhoto(code, p));
              get().updateOrder(code, {
                receiverActualName: actualName,
                receiverActualPhone: actualPhone,
              });
              // guard against duplicate payment at same timestamp
              const already = (order.payments ?? []).some(
                (p) => p.kind === "SAU" && p.amount === amount && p.note === "OFFLINE_REPLAY",
              );
              if (amount > 0 && !already) {
                get().addPayment(code, {
                  at: nowIso(),
                  by: st.session?.username ?? "system",
                  amount,
                  method,
                  kind: "SAU",
                  note: "OFFLINE_REPLAY",
                });
              }
              get().transitionOrder(
                code,
                "DELIVERED",
                item.kind === "POD_COUNTER" ? "POD_QUAY_REPLAY" : "POD_REPLAY",
                actualName,
              );
              replayed++;
            } else if (item.kind === "FAIL") {
              const { code, reason } = item.payload;
              const order = st.orders.find((o) => o.code === code);
              if (!order) continue;
              // failCount đã tăng ở UI khi offline; chỉ transition
              if (order.status === "OUT_FOR_DELIVERY") {
                if ((order.failCount ?? 0) >= 3) {
                  const r = get().transitionOrder(code, "FAILED_DELIVERY", "FAIL_REPLAY", reason);
                  if (r.ok) get().transitionOrder(code, "AT_DEST", "FAIL_MAX_REPLAY", "3 lần/48h");
                } else {
                  get().transitionOrder(code, "FAILED_DELIVERY", "FAIL_REPLAY", reason);
                }
                replayed++;
              }
            }
          } catch {
            // skip; loại bỏ khỏi queue để không lặp mãi
          }
        }
        set({ offlineQueue: [] });
        get().audit({
          action: "OFFLINE_FLUSH",
          entityType: "queue",
          entityId: "-",
          detail: `${replayed}/${q.length} replayed`,
        });
        return replayed;
      },

      setSurcharges: (cfg) => {
        set(() => ({ surcharges: { ...cfg, updatedAt: nowIso() } }));
        void (async () => {
          try {
            const { isApiEnabled } = await import("./api/client");
            if (!isApiEnabled() || !get().online) return;
            const fin = await import("./api/finance-config-api");
            const saved = await fin.putSurchargePolicy(cfg);
            set({ surcharges: saved });
          } catch (e: any) {
            get().audit({
              action: "API_SYNC_FAIL",
              entityType: "surcharge",
              entityId: "policy",
              detail: e?.message ?? "putSurcharge",
            });
          }
        })();
      },
      setDoorFees: (rows) => {
        const prev = get().doorFees;
        set(() => ({ doorFees: rows }));
        void (async () => {
          try {
            const { isApiEnabled } = await import("./api/client");
            if (!isApiEnabled() || !get().online) return;
            const fin = await import("./api/finance-config-api");
            const removed = prev.filter((p) => !rows.some((r) => r.id === p.id));
            for (const r of removed) await fin.deleteDoorFeeRule(r.id);
            for (const r of rows) await fin.saveDoorFeeRule(r);
            const saved = await fin.fetchDoorFeeRules();
            if (saved.length) set({ doorFees: saved });
          } catch (e: any) {
            get().audit({
              action: "API_SYNC_FAIL",
              entityType: "door-fee",
              entityId: "set",
              detail: e?.message,
            });
          }
        })();
      },
      setFareDiscountRules: (rows) => {
        const prev = get().fareDiscountRules;
        set(() => ({ fareDiscountRules: rows }));
        void (async () => {
          try {
            const { isApiEnabled } = await import("./api/client");
            if (!isApiEnabled() || !get().online) return;
            const fin = await import("./api/finance-config-api");
            const removed = prev.filter((p) => !rows.some((r) => r.id === p.id));
            for (const r of removed) await fin.deleteFareDiscountRule(r.id);
            for (const r of rows) await fin.saveFareDiscountRule(r);
            const saved = await fin.fetchFareDiscountRules();
            set({ fareDiscountRules: saved });
          } catch (e: any) {
            get().audit({
              action: "API_SYNC_FAIL",
              entityType: "fare-discount",
              entityId: "set",
              detail: e?.message,
            });
          }
        })();
      },
      setFareDiscountCodes: (rows) => {
        const prev = get().fareDiscountCodes;
        set(() => ({ fareDiscountCodes: rows }));
        void (async () => {
          try {
            const { isApiEnabled } = await import("./api/client");
            if (!isApiEnabled() || !get().online) return;
            const fin = await import("./api/finance-config-api");
            const removed = prev.filter((p) => !rows.some((r) => r.id === p.id));
            for (const r of removed) await fin.deleteFareDiscountCode(r.id);
            for (const r of rows) await fin.saveFareDiscountCode(r);
            const saved = await fin.fetchFareDiscountCodes();
            set({ fareDiscountCodes: saved });
          } catch (e: any) {
            get().audit({
              action: "API_SYNC_FAIL",
              entityType: "fare-discount-code",
              entityId: "set",
              detail: e?.message,
            });
          }
        })();
      },
      upsertProductPrice: (r) => {
        set((st) => ({
          productPricing: st.productPricing.some((x) => x.id === r.id)
            ? st.productPricing.map((x) => (x.id === r.id ? r : x))
            : [...st.productPricing, r],
        }));
        void (async () => {
          try {
            const { isApiEnabled } = await import("./api/client");
            if (!isApiEnabled() || !get().online) return;
            const fin = await import("./api/finance-config-api");
            await fin.saveProductPriceRule(r);
            const saved = await fin.fetchProductPriceRules();
            set({ productPricing: saved });
          } catch (e: any) {
            get().audit({
              action: "API_SYNC_FAIL",
              entityType: "product-price",
              entityId: r.id,
              detail: e?.message,
            });
          }
        })();
      },
      removeProductPrice: (id) => {
        set((st) => ({ productPricing: st.productPricing.filter((x) => x.id !== id) }));
        void (async () => {
          try {
            const { isApiEnabled } = await import("./api/client");
            if (!isApiEnabled() || !get().online) return;
            const fin = await import("./api/finance-config-api");
            await fin.deleteProductPriceRule(id);
          } catch (e: any) {
            get().audit({
              action: "API_SYNC_FAIL",
              entityType: "product-price",
              entityId: id,
              detail: e?.message,
            });
          }
        })();
      },

      setIntegrations: (i) => {
        set((st) => ({ integrations: { ...st.integrations, ...i, updatedAt: nowIso() } }));
        void (async () => {
          try {
            const { isApiEnabled } = await import("./api/client");
            if (!isApiEnabled() || !get().online) return;
            const fin = await import("./api/finance-config-api");
            const merged = { ...get().integrations, ...i };
            const saved = await fin.putIntegrationConfig(merged);
            set({ integrations: saved });
          } catch (e: any) {
            get().audit({
              action: "API_SYNC_FAIL",
              entityType: "integration",
              entityId: "config",
              detail: e?.message ?? "putIntegration",
            });
          }
        })();
      },
      upsertCustomer: (phone, name) => {
        if (!phone) return;
        set((st) => {
          const prev = st.customerProfiles[phone];
          return {
            customerProfiles: {
              ...st.customerProfiles,
              [phone]: {
                phone,
                name: name || prev?.name || "",
                lastAt: nowIso(),
                count: (prev?.count ?? 0) + 1,
              },
            },
          };
        });
      },

      expireDrafts: () => {
        const cutoff = Date.now() - 24 * 3600 * 1000;
        let n = 0;
        set((st) => ({
          orders: st.orders.map((o) => {
            if (o.status === "DRAFT" && new Date(o.createdAt).getTime() < cutoff) {
              n++;
              return {
                ...o,
                status: "CANCELLED" as OrderStatus,
                cancelReason: "Hết hạn 24h (hệ thống)",
                updatedAt: nowIso(),
                events: [
                  ...(o.events ?? []),
                  { at: nowIso(), by: "system", action: "AUTO_CANCEL", detail: "DRAFT >24h" },
                ],
              };
            }
            return o;
          }),
        }));
        if (n)
          get().audit({
            action: "AUTO_CANCEL_DRAFTS",
            entityType: "system",
            entityId: "-",
            detail: `${n} đơn`,
          });
        return n;
      },

      addOffice: (code, name, extras) => {
        const normalized = code.trim().toUpperCase();
        const dup = get().offices.find((o) => o.code.toUpperCase() === normalized);
        if (dup) {
          void import("sonner").then(({ toast }) =>
            toast.error(`Mã VP đã tồn tại: ${dup.code}`),
          );
          return;
        }
        set((st) => ({
          offices: [
            ...st.offices,
            {
              code: normalized,
              name,
              address: extras?.address,
              sourceId: extras?.sourceId,
              latitude: extras?.latitude ?? undefined,
              longitude: extras?.longitude ?? undefined,
              itineraryPoint: extras?.itineraryPoint,
              customerVisible: extras?.customerVisible !== false,
              dispatchVisible: extras?.dispatchVisible !== false,
            },
          ],
        }));
        void (async () => {
          try {
            const { isApiEnabled, apiRequest } = await import("./api/client");
            if (!isApiEnabled() || !get().online) {
              const { toast } = await import("sonner");
              toast.success("Đã thêm VP (chưa đồng bộ máy chủ)");
              return;
            }
            await apiRequest("/api/offices", {
              method: "POST",
              body: {
                code: normalized,
                name,
                officeType: "BRANCH",
                isHub: false,
                active: true,
                address: extras?.address || null,
                sourceId: extras?.sourceId ?? null,
                latitude: extras?.latitude ?? null,
                longitude: extras?.longitude ?? null,
                itineraryPoint: extras?.itineraryPoint ?? null,
                customerVisible: extras?.customerVisible !== false,
                dispatchVisible: extras?.dispatchVisible !== false,
              },
            });
            const { syncMasterFromApi } = await import("./api/sync");
            await syncMasterFromApi();
            const { toast } = await import("sonner");
            toast.success("Đã thêm VP");
          } catch (e: any) {
            get().audit({
              action: "API_SYNC_FAIL",
              entityType: "office",
              entityId: normalized,
              detail: e?.message,
            });
            const { toast } = await import("sonner");
            toast.error(e?.message || "Không thêm được VP trên máy chủ");
            const { syncMasterFromApi } = await import("./api/sync");
            await syncMasterFromApi().catch(() => undefined);
          }
        })();
      },
      updateOffice: (current, patch) => {
        const nextCode = (patch.code ?? current.code).trim().toUpperCase();
        const nextName = patch.name.trim();
        const matchOffice = (o: OfficeRec) =>
          (current.id != null && o.id === current.id) ||
          (current.id == null && current.sourceId != null && o.sourceId === current.sourceId) ||
          (current.id == null &&
            current.sourceId == null &&
            o.code === current.code &&
            (o.address ?? "") === (current.address ?? ""));
        set((st) => ({
          offices: st.offices.map((o) =>
            matchOffice(o)
              ? {
                  ...o,
                  code: nextCode,
                  name: nextName,
                  address: patch.address !== undefined ? patch.address : o.address,
                  sourceId:
                    patch.sourceId !== undefined ? (patch.sourceId ?? undefined) : o.sourceId,
                  latitude:
                    patch.latitude !== undefined ? (patch.latitude ?? undefined) : o.latitude,
                  longitude:
                    patch.longitude !== undefined ? (patch.longitude ?? undefined) : o.longitude,
                  itineraryPoint:
                    patch.itineraryPoint !== undefined ? patch.itineraryPoint : o.itineraryPoint,
                  customerVisible:
                    patch.customerVisible !== undefined ? patch.customerVisible : o.customerVisible,
                  dispatchVisible:
                    patch.dispatchVisible !== undefined ? patch.dispatchVisible : o.dispatchVisible,
                }
              : o,
          ),
        }));
        void (async () => {
          try {
            const { isApiEnabled, apiRequest } = await import("./api/client");
            if (!isApiEnabled() || !get().online) return;
            const list = await apiRequest<any[]>("/api/offices?forCustomer=false&size=500");
            const row = (Array.isArray(list) ? list : []).find((o: any) =>
              current.id != null
                ? o.id === current.id
                : current.sourceId != null
                  ? o.sourceId === current.sourceId
                  : o.code === current.code,
            );
            if (row?.id == null) throw new Error("Không tìm thấy VP trên máy chủ");
            await apiRequest(`/api/offices/${row.id}`, {
              method: "PUT",
              body: {
                id: row.id,
                code: nextCode,
                name: nextName,
                officeType: row.officeType ?? "BRANCH",
                isHub: row.isHub ?? false,
                active: row.active !== false,
                address:
                  patch.address !== undefined ? patch.address || null : (row.address ?? null),
                sourceId: patch.sourceId !== undefined ? patch.sourceId : (row.sourceId ?? null),
                latitude: patch.latitude !== undefined ? patch.latitude : (row.latitude ?? null),
                longitude:
                  patch.longitude !== undefined ? patch.longitude : (row.longitude ?? null),
                itineraryPoint:
                  patch.itineraryPoint !== undefined
                    ? patch.itineraryPoint
                    : (row.itineraryPoint ?? null),
                customerVisible:
                  patch.customerVisible !== undefined ? patch.customerVisible : row.customerVisible !== false,
                dispatchVisible:
                  patch.dispatchVisible !== undefined ? patch.dispatchVisible : row.dispatchVisible !== false,
              },
            });
            const { syncMasterFromApi } = await import("./api/sync");
            await syncMasterFromApi();
          } catch (e: any) {
            get().audit({
              action: "API_SYNC_FAIL",
              entityType: "office",
              entityId: String(current.id ?? current.sourceId ?? current.code),
              detail: e?.message,
            });
            const { toast } = await import("sonner");
            toast.error(e?.message || "Không cập nhật được VP");
            const { syncMasterFromApi } = await import("./api/sync");
            await syncMasterFromApi().catch(() => undefined);
          }
        })();
      },
      removeOffice: (current) => {
        set((st) => ({
          offices: st.offices.filter((o) =>
            current.id != null
              ? o.id !== current.id
              : current.sourceId != null
                ? o.sourceId !== current.sourceId
                : !(o.code === current.code && (o.address ?? "") === (current.address ?? "")),
          ),
        }));
        void (async () => {
          try {
            const { isApiEnabled, apiRequest } = await import("./api/client");
            if (!isApiEnabled() || !get().online) return;
            const list = await apiRequest<any[]>("/api/offices?forCustomer=false&size=500");
            const row = (Array.isArray(list) ? list : []).find((o: any) =>
              current.id != null
                ? o.id === current.id
                : current.sourceId != null
                  ? o.sourceId === current.sourceId
                  : o.code === current.code,
            );
            if (row?.id != null) await apiRequest(`/api/offices/${row.id}`, { method: "DELETE" });
            const { syncMasterFromApi } = await import("./api/sync");
            await syncMasterFromApi();
          } catch (e: any) {
            get().audit({
              action: "API_SYNC_FAIL",
              entityType: "office",
              entityId: String(current.id ?? current.sourceId ?? current.code),
              detail: e?.message,
            });
            const { toast } = await import("sonner");
            toast.error(e?.message || "Không xoá được VP trên máy chủ");
            const { syncMasterFromApi } = await import("./api/sync");
            await syncMasterFromApi().catch(() => undefined);
          }
        })();
      },
      addRoute: (r) => {
        set((st) => ({ routes: [...st.routes, r] }));
        void (async () => {
          try {
            const { isApiEnabled, apiRequest } = await import("./api/client");
            if (!isApiEnabled() || !get().online) return;
            const code = r.includes("-")
              ? r.replace(/\s+/g, "")
              : `R-${Date.now().toString().slice(-6)}`;
            const offices = await apiRequest<any[]>("/api/offices");
            const arr = Array.isArray(offices) ? offices : [];
            const from = arr[0];
            const to = arr.find((o) => o.code !== from?.code) || from;
            await apiRequest("/api/routes", {
              method: "POST",
              body: {
                code: code.slice(0, 30),
                name: r,
                active: true,
                fromOffice: from ? { id: from.id } : undefined,
                toOffice: to ? { id: to.id } : undefined,
              },
            });
            const { syncMasterFromApi } = await import("./api/sync");
            await syncMasterFromApi();
          } catch (e: any) {
            get().audit({
              action: "API_SYNC_FAIL",
              entityType: "route",
              entityId: r,
              detail: e?.message,
            });
          }
        })();
      },
      updateRoute: (oldName, newName) => {
        const next = newName.trim();
        if (!next || next === oldName) return;
        set((st) => ({ routes: st.routes.map((x) => (x === oldName ? next : x)) }));
        void (async () => {
          try {
            const { isApiEnabled, apiRequest } = await import("./api/client");
            if (!isApiEnabled() || !get().online) return;
            const list = await apiRequest<any[]>("/api/routes?size=200");
            const row = (Array.isArray(list) ? list : []).find(
              (x: any) => x.name === oldName || x.code === oldName,
            );
            if (row?.id == null) throw new Error("Không tìm thấy tuyến trên máy chủ");
            await apiRequest(`/api/routes/${row.id}`, {
              method: "PUT",
              body: {
                id: row.id,
                code: row.code,
                name: next,
                active: row.active !== false,
                fromOffice: row.fromOffice ?? null,
                toOffice: row.toOffice ?? null,
              },
            });
            const { syncMasterFromApi } = await import("./api/sync");
            await syncMasterFromApi();
          } catch (e: any) {
            get().audit({
              action: "API_SYNC_FAIL",
              entityType: "route",
              entityId: oldName,
              detail: e?.message,
            });
            const { toast } = await import("sonner");
            toast.error(e?.message || "Không cập nhật được tuyến");
            const { syncMasterFromApi } = await import("./api/sync");
            await syncMasterFromApi().catch(() => undefined);
          }
        })();
      },
      removeRoute: (r) => {
        const prev = get().routes;
        set((st) => ({ routes: st.routes.filter((x) => x !== r) }));
        void (async () => {
          try {
            const { isApiEnabled, apiRequest } = await import("./api/client");
            if (!isApiEnabled() || !get().online) return;
            const list = await apiRequest<any[]>("/api/routes?size=200");
            const arr = Array.isArray(list) ? list : [];
            const row = arr.find((x: any) => x.name === r || x.code === r);
            if (row?.id == null) return;
            // Trip bắt buộc gắn Route → xóa cứng thường fail FK; ưu tiên ẩn (active=false).
            try {
              await apiRequest(`/api/routes/${row.id}`, { method: "DELETE" });
            } catch {
              await apiRequest(`/api/routes/${row.id}`, {
                method: "PUT",
                body: {
                  id: row.id,
                  code: row.code,
                  name: row.name,
                  active: false,
                  fromOffice: row.fromOffice ?? null,
                  toOffice: row.toOffice ?? null,
                },
              });
            }
            const { syncMasterFromApi } = await import("./api/sync");
            await syncMasterFromApi();
          } catch (e: any) {
            set({ routes: prev });
            get().audit({
              action: "API_SYNC_FAIL",
              entityType: "route",
              entityId: r,
              detail: e?.message,
            });
            const { toast } = await import("sonner");
            toast.error(
              e?.message ||
                `Không xóa được tuyến "${r}" — có thể đang được dùng bởi chuyến hàng. Đã khôi phục danh sách.`,
            );
          }
        })();
      },
      addVehicle: (v) => {
        set((st) => ({ vehicles: [...st.vehicles, v] }));
        void (async () => {
          try {
            const { isApiEnabled, apiRequest } = await import("./api/client");
            if (!isApiEnabled() || !get().online) return;
            await apiRequest("/api/vehicles", { method: "POST", body: vehicleToApiBody(v) });
            const { syncMasterFromApi } = await import("./api/sync");
            await syncMasterFromApi();
          } catch (e: any) {
            get().audit({
              action: "API_SYNC_FAIL",
              entityType: "vehicle",
              entityId: v.bks,
              detail: e?.message,
            });
          }
        })();
      },
      updateVehicle: (bks, patch) => {
        const prev = get().vehicles.find((x) => x.bks === bks);
        set((st) => ({
          vehicles: st.vehicles.map((x) => (x.bks === bks ? { ...x, ...patch } : x)),
        }));
        void (async () => {
          try {
            const { isApiEnabled, apiRequest } = await import("./api/client");
            if (!isApiEnabled() || !get().online) return;
            let id = prev?.id;
            if (id == null) {
              const { fetchVehicles, asArray } = await import("./api/domain-api");
              id = asArray(await fetchVehicles()).find((row: any) => row.plateNumber === bks)?.id;
            }
            if (id == null) throw new Error("Không tìm thấy xe trên máy chủ");
            await apiRequest(`/api/vehicles/${id}`, {
              method: "PUT",
              body: vehicleToApiBody({ ...prev, ...patch, bks: patch.bks }, id),
            });
            const { syncMasterFromApi } = await import("./api/sync");
            await syncMasterFromApi();
          } catch (e: any) {
            get().audit({
              action: "API_SYNC_FAIL",
              entityType: "vehicle",
              entityId: bks,
              detail: e?.message,
            });
          }
        })();
      },
      removeVehicle: (bks) => get().removeVehicles([bks]),
      removeVehicles: async (plates) => {
        const want = new Set(plates);
        set((st) => ({ vehicles: st.vehicles.filter((v) => !want.has(v.bks)) }));
        const { isApiEnabled, apiRequest } = await import("./api/client");
        if (!isApiEnabled() || !get().online) return 0;
        const list = await apiRequest<any[]>("/api/vehicles");
        const rows = (Array.isArray(list) ? list : []).filter(
          (v: any) => want.has(v.plateNumber) && v.id != null,
        );
        let failed = 0;
        for (const row of rows) {
          try {
            await apiRequest(`/api/vehicles/${row.id}`, { method: "DELETE" });
          } catch (e: any) {
            failed += 1;
            get().audit({
              action: "API_SYNC_FAIL",
              entityType: "vehicle",
              entityId: row.plateNumber,
              detail: e?.message,
            });
          }
        }
        const { syncMasterFromApi } = await import("./api/sync");
        await syncMasterFromApi().catch(() => undefined);
        return failed;
      },
      addDriver: (n) => {
        set((st) => ({ drivers: [...st.drivers, n] }));
        void (async () => {
          try {
            const { isApiEnabled, apiRequest } = await import("./api/client");
            if (!isApiEnabled() || !get().online) return;
            const code = `DRV${Date.now().toString().slice(-6)}`;
            await apiRequest("/api/drivers", {
              method: "POST",
              body: { driverCode: code, fullName: n, active: true },
            });
            const { syncMasterFromApi } = await import("./api/sync");
            await syncMasterFromApi();
          } catch (e: any) {
            get().audit({
              action: "API_SYNC_FAIL",
              entityType: "driver",
              entityId: n,
              detail: e?.message,
            });
          }
        })();
      },
      updateDriver: (oldName, newName) => {
        const next = newName.trim();
        if (!next || next === oldName) return;
        set((st) => ({ drivers: st.drivers.map((x) => (x === oldName ? next : x)) }));
        void (async () => {
          try {
            const { isApiEnabled, apiRequest } = await import("./api/client");
            if (!isApiEnabled() || !get().online) return;
            const list = await apiRequest<any[]>("/api/drivers?size=200");
            const row = (Array.isArray(list) ? list : []).find((d: any) => d.fullName === oldName);
            if (row?.id == null) throw new Error("Không tìm thấy tài xế trên máy chủ");
            await apiRequest(`/api/drivers/${row.id}`, {
              method: "PUT",
              body: {
                id: row.id,
                driverCode: row.driverCode,
                fullName: next,
                phone: row.phone ?? null,
                active: row.active !== false,
              },
            });
            const { syncMasterFromApi } = await import("./api/sync");
            await syncMasterFromApi();
          } catch (e: any) {
            get().audit({
              action: "API_SYNC_FAIL",
              entityType: "driver",
              entityId: oldName,
              detail: e?.message,
            });
            const { toast } = await import("sonner");
            toast.error(e?.message || "Không cập nhật được tài xế");
            const { syncMasterFromApi } = await import("./api/sync");
            await syncMasterFromApi().catch(() => undefined);
          }
        })();
      },
      removeDriver: (n) => get().removeDrivers([n]),
      removeDrivers: async (names) => {
        const want = new Set(names);
        set((st) => ({ drivers: st.drivers.filter((x) => !want.has(x)) }));
        const { isApiEnabled, apiRequest } = await import("./api/client");
        if (!isApiEnabled() || !get().online) return 0;
        const list = await apiRequest<any[]>("/api/drivers");
        const rows = (Array.isArray(list) ? list : []).filter(
          (d: any) => want.has(d.fullName) && d.id != null && d.active !== false,
        );
        let failed = 0;
        for (const row of rows) {
          try {
            await apiRequest(`/api/drivers/${row.id}`, { method: "DELETE" });
          } catch (e: any) {
            failed += 1;
            get().audit({
              action: "API_SYNC_FAIL",
              entityType: "driver",
              entityId: row.fullName,
              detail: e?.message,
            });
          }
        }
        const { syncMasterFromApi } = await import("./api/sync");
        await syncMasterFromApi().catch(() => undefined);
        return failed;
      },
    }),
    {
      name: "xe-vthh-v1",
      partialize: (st) => ({
        session: st.session,
        viewOffice: st.viewOffice,
      }),
      version: 8,
      migrate: (persisted: unknown) => {
        const p = persisted as
          { session?: { office?: string } | null; viewOffice?: string } | undefined;
        if (!p?.session?.office?.trim()) return { session: null, viewOffice: "" };
        return { session: p.session, viewOffice: p.viewOffice ?? "" };
      },
      onRehydrateStorage: () => (state) => {
        state?.setHydrated(true);
        state?.expireDrafts();
      },
    },
  ),
);

// ---------- Selectors ----------
export const useSession = () => useStore((s) => s.session);
export const useHydrated = () => useStore((s) => s.hydrated);
