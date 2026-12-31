import { ApiError, apiRequest, getApiBase, getToken } from "./client";
import { asArray, fetchBranches } from "./domain-api";
import type {
  ReceiptRec,
  DayClosure,
  SurchargeConfig,
  Integrations,
  PricingRule,
  CodFeeTier,
  DoorFeeRule,
  FareDiscountRule,
  FareDiscountCode,
} from "../store";
import { DEFAULT_SURCHARGES, DEFAULT_COD_TIERS } from "../store";
export type ReceiptDTO = {
  id?: number;
  receiptCode: string;
  payerName: string;
  payerCode?: string;
  totalAmount: number;
  createdAt: string;
  createdByUsername: string;
  officeCode?: string;
  lines?: Array<{ orderCode?: string; amountCollected?: number; codAmount?: number }>;
  confirmedAt?: string | null;
  confirmedByUsername?: string | null;
  customerPaidAt?: string | null;
  confirmProofImage?: string | null;
  /** Danh sách không kèm ảnh — xem qua {@link fetchReceiptProofImages}. */
  hasConfirmProof?: boolean;
  payerDisplayName?: string | null;
  createdByDisplayName?: string | null;
  hasTransferProof?: boolean;
  confirmNote?: string | null;
  /** Mã giao dịch OnePay khi thu hộ phiếu. */
  paidTransId?: string | null;
};

export type DayClosureDTO = {
  id?: number;
  businessDate: string;
  status: "OPEN" | "CLOSED" | "REOPENED" | string;
  officeCode?: string;
  confirmedByUsername?: string;
  confirmedAt?: string;
  reopenedByUsername?: string;
  reopenedAt?: string;
};

export function mapReceipt(dto: ReceiptDTO): ReceiptRec {
  const createdAt =
    typeof dto.createdAt === "string" ? dto.createdAt : new Date(dto.createdAt).toISOString();
  const customerPaidAt = dto.customerPaidAt
    ? typeof dto.customerPaidAt === "string"
      ? dto.customerPaidAt
      : new Date(dto.customerPaidAt).toISOString()
    : createdAt;
  const lineAmounts: Record<string, number> = {};
  const lineCodAmounts: Record<string, number> = {};
  const orderCodes: string[] = [];
  for (const l of dto.lines ?? []) {
    const code = l.orderCode?.trim();
    if (!code) continue;
    orderCodes.push(code);
    if (l.amountCollected != null && Number.isFinite(Number(l.amountCollected))) {
      lineAmounts[code] = Number(l.amountCollected);
    }
    // Chỉ giữ COD > 0; không ghi đè bằng 0 khi phiếu có cả dòng SENDER + DELIVERY.
    if (l.codAmount != null && Number.isFinite(Number(l.codAmount)) && Number(l.codAmount) > 0) {
      lineCodAmounts[code] = Number(l.codAmount);
    }
  }
  const paidFromNote = (() => {
    const m = dto.confirmNote?.match(/\bGD\s+(\S+)/i);
    return m?.[1]?.trim() || undefined;
  })();
  return {
    code: dto.receiptCode,
    createdBy: dto.createdByUsername,
    createdAt,
    customerPaidAt,
    payer: dto.payerName,
    payerCode: dto.payerCode,
    payerName: dto.payerDisplayName?.trim() || undefined,
    createdByName: dto.createdByDisplayName?.trim() || undefined,
    total: Number(dto.totalAmount ?? 0),
    orderCodes,
    lineAmounts: Object.keys(lineAmounts).length ? lineAmounts : undefined,
    lineCodAmounts: Object.keys(lineCodAmounts).length ? lineCodAmounts : undefined,
    office: dto.officeCode,
    confirmedAt: dto.confirmedAt
      ? typeof dto.confirmedAt === "string"
        ? dto.confirmedAt
        : new Date(dto.confirmedAt).toISOString()
      : undefined,
    confirmedBy: dto.confirmedByUsername ?? undefined,
    confirmProofImage: dto.confirmProofImage?.trim() || undefined,
    hasConfirmProof: dto.hasConfirmProof ?? Boolean(dto.confirmProofImage?.trim()),
    hasTransferProof: Boolean(dto.hasTransferProof),
    confirmNote: dto.confirmNote?.trim() || undefined,
    paidTransId: dto.paidTransId?.trim() || paidFromNote,
  };
}

/** Ảnh KT xác nhận (có thể nhiều); chưa xác nhận thì ảnh chuyển khoản NV gửi. */
export async function fetchReceiptProofImages(code: string): Promise<string[]> {
  const res = await apiRequest<{ image?: string; images?: string[] }>(
    `/api/receipts/${encodeURIComponent(code)}/proof-image`,
  );
  const list = res?.images?.length ? res.images : res?.image ? [res.image] : [];
  return list.map((s) => s?.trim()).filter((s): s is string => !!s);
}

export function mapDayClosure(dto: DayClosureDTO): DayClosure {
  return {
    office: dto.officeCode ?? "",
    date: dto.businessDate,
    confirmedBy: dto.confirmedByUsername ?? "",
    confirmedAt: dto.confirmedAt ?? new Date().toISOString(),
    reopenedBy: dto.reopenedByUsername,
    reopenedAt: dto.reopenedAt,
  };
}

export async function listReceiptCandidates(officeCode?: string, keyword?: string) {
  const q = new URLSearchParams();
  if (officeCode) q.set("officeCode", officeCode);
  if (keyword) q.set("keyword", keyword);
  return apiRequest<
    Array<{
      orderCode: string;
      receiverName: string;
      receiverPhone: string;
      fareAmount: number;
      paidAmount: number;
      dueAmount: number;
      status: string;
      fromOfficeCode?: string;
      debtOwnerUsername?: string;
      debtOwnerName?: string;
      portion?: ReceiptPortion;
      collectedAt?: string;
      shipDebtSubstitute?: boolean;
      /** Đã CK thu hộ OnePay — còn thu 0đ, chờ NV lập phiếu ghi nhận. */
      onePayCollected?: boolean;
      /** Dòng PARTNER_FEE: AHAMOVE / GRAB / CANCEL_REFUND (ĐP ứng hoàn khách đơn huỷ). */
      feeKind?: string;
    }>
  >(`/api/receipts/candidates?${q}`);
}

/** Phần tiền trên phiếu thu: VP gửi giữ / thu lúc giao (kèm COD) / phí Ahamove người nộp đã trả (số âm, trừ vào phiếu). */
export type ReceiptPortion = "SENDER" | "DELIVERY" | "PARTNER_FEE";

export async function listReceipts(params?: { officeCode?: string; size?: number }) {
  return (await listReceiptsPage(params)).rows;
}

/** Một trang phiếu thu từ server; {@code dayFrom}–{@code dayTo} = khoảng ngày thu tiền (yyyy-MM-dd, gồm 2 đầu), {@code day} = 1 ngày lập phiếu. totalAmount = tổng mọi phiếu khớp lọc. */
export async function listReceiptsPage(params?: {
  officeCode?: string;
  code?: string;
  payer?: string;
  creator?: string;
  day?: string;
  dayFrom?: string;
  dayTo?: string;
  status?: "CONFIRMED" | "PENDING";
  page?: number;
  size?: number;
}) {
  const q = new URLSearchParams();
  if (params?.status) q.set("status", params.status);
  if (params?.officeCode) q.set("officeCode", params.officeCode);
  if (params?.code?.trim()) q.set("code", params.code.trim());
  if (params?.payer?.trim()) q.set("payer", params.payer.trim());
  if (params?.creator?.trim()) q.set("creator", params.creator.trim());
  if (params?.day) q.set("day", params.day);
  if (params?.dayFrom) q.set("dayFrom", params.dayFrom);
  if (params?.dayTo) q.set("dayTo", params.dayTo);
  if (params?.page != null) q.set("page", String(params.page));
  q.set("size", String(params?.size ?? 100));
  const page = await apiRequest<{
    content: ReceiptDTO[];
    totalElements?: number;
    totalAmount?: number;
    transferContents?: Record<string, string>;
  }>(`/api/receipts?${q}`);
  const contents = page.transferContents ?? {};
  const rows = (page.content ?? []).map((dto) => ({
    ...mapReceipt(dto),
    transferContent: contents[dto.receiptCode] || undefined,
  }));
  return {
    rows,
    total: page.totalElements ?? rows.length,
    totalAmount: Number(page.totalAmount ?? 0),
  };
}

export async function createReceipt(body: {
  payerName: string;
  payerCode?: string;
  officeCode?: string;
  lines: Array<{ orderCode: string; amountCollected: number; portion?: ReceiptPortion }>;
}) {
  return mapReceipt(await apiRequest<ReceiptDTO>("/api/receipts", { method: "POST", body }));
}

/** QR thu tiền phiếu (sau tạo phiếu trên web) — VietQR TK nộp hoặc VA OnePay khi bật thu hộ phiếu. */
export type ReceiptTransferQr = {
  receiptCode: string;
  amount: number;
  expiresAt?: string | null;
  confirmedAt?: string | null;
  /** Ghi chú xác nhận (có mã GD khi OnePay tự xác nhận). */
  confirmNote?: string | null;
  paidTransId?: string | null;
  transfer?: {
    bankBin?: string | null;
    bankName?: string | null;
    accountNo?: string | null;
    accountName?: string | null;
    content?: string | null;
    qrUrl?: string | null;
    /** Payload EMV OnePay — vẽ QR phía client khi có. */
    qrData?: string | null;
  } | null;
};

export async function fetchReceiptTransferQr(code: string) {
  const r = await apiRequest<ReceiptTransferQr>(`/api/receipts/${encodeURIComponent(code)}/transfer-qr`);
  return {
    ...r,
    amount: Number(r.amount ?? 0),
  };
}

export async function confirmReceipt(code: string, proofImages: string[], note?: string) {
  return mapReceipt(
    await apiRequest<ReceiptDTO>(`/api/receipts/${encodeURIComponent(code)}/confirm`, {
      method: "POST",
      body: { proofImages, note: note?.trim() || undefined },
    }),
  );
}

/** Bổ sung ảnh chứng từ — kể cả phiếu đã thu hộ/KT xác nhận. */
export async function appendReceiptProofs(code: string, proofImages: string[], note?: string) {
  return mapReceipt(
    await apiRequest<ReceiptDTO>(`/api/receipts/${encodeURIComponent(code)}/proofs`, {
      method: "POST",
      body: { proofImages, note: note?.trim() || undefined },
    }),
  );
}

export async function unconfirmReceipt(code: string) {
  return mapReceipt(
    await apiRequest<ReceiptDTO>(`/api/receipts/${encodeURIComponent(code)}/unconfirm`, {
      method: "POST",
    }),
  );
}

/** Admin hủy phiếu thu: gỡ tiền phiếu đã ghi vào đơn, đơn quay lại "Đơn cần nộp". */
export async function cancelReceipt(code: string, reason: string) {
  await apiRequest<{ ok: boolean }>(`/api/receipts/${encodeURIComponent(code)}/cancel`, {
    method: "POST",
    body: { reason },
  });
}

/** Admin hủy nộp: bỏ khoản còn phải nộp khỏi "Đơn cần nộp". portion rỗng = cả hai phần. */
export async function waiveReceiptDues(body: {
  reason: string;
  items: Array<{ orderCode: string; portion?: ReceiptPortion }>;
}) {
  return apiRequest<{ count: number; totalAmount: number }>("/api/receipts/waive", {
    method: "POST",
    body,
  });
}

export type ReceiptHistoryRow = {
  id: number;
  at: string;
  username?: string;
  displayName?: string;
  action: string;
  entityType: string;
  entityId?: string;
  detail?: string;
};

export async function listReceiptHistory(from: string, to: string) {
  const q = new URLSearchParams({ from, to });
  return apiRequest<ReceiptHistoryRow[]>(`/api/receipts/history?${q}`);
}

export async function getDayClosure(officeCode: string, businessDate: string) {
  const dto = await apiRequest<DayClosureDTO | null>(
    `/api/day-closures?officeCode=${encodeURIComponent(officeCode)}&businessDate=${encodeURIComponent(businessDate)}`,
  );
  return dto ? mapDayClosure(dto) : null;
}

export async function closeDayApi(officeCode: string, businessDate: string) {
  return mapDayClosure(
    await apiRequest<DayClosureDTO>("/api/day-closures", {
      method: "POST",
      body: { officeCode, businessDate },
    }),
  );
}

export async function reopenDayApi(officeCode: string, businessDate: string) {
  return mapDayClosure(
    await apiRequest<DayClosureDTO>("/api/day-closures/reopen", {
      method: "POST",
      body: { officeCode, businessDate },
    }),
  );
}

type SurchargeDTO = {
  homeDeliveryEnabled?: boolean;
  defaultHomeDeliveryAmount?: number;
  codEnabled?: boolean;
  codPercent?: number;
  codMinFee?: number;
  codTiersJson?: string | null;
  storageEnabled?: boolean;
  storageFreeDays?: number;
  storageFeePerDay?: number;
  insuranceEnabled?: boolean;
  insuranceThreshold?: number;
  insurancePercentUnder?: number;
  insurancePercentOver?: number;
  refundEnabled?: boolean;
  refundPercent?: number;
  doorOverKgStep?: number;
  doorOverKgFee?: number;
  doorOverKmStep?: number;
  doorOverKmFee?: number;
  doorDeliveryOverKgStep?: number;
  doorDeliveryOverKgFee?: number;
  doorDeliveryOverKmStep?: number;
  doorDeliveryOverKmFee?: number;
  doorPickupExtraEnabled?: boolean;
  doorPickupExtraAmount?: number;
  doorDeliveryExtraEnabled?: boolean;
  doorDeliveryExtraAmount?: number;
  updatedAt?: string;
};

function parseCodTiers(raw: string | null | undefined): CodFeeTier[] {
  if (!raw || !String(raw).trim()) return DEFAULT_COD_TIERS.map((t) => ({ ...t }));
  try {
    const arr = JSON.parse(String(raw));
    if (!Array.isArray(arr) || !arr.length) return DEFAULT_COD_TIERS.map((t) => ({ ...t }));
    return arr.map((row: Record<string, unknown>) => ({
      minAmount: Number(row?.minAmount ?? 0),
      maxAmount: row?.maxAmount == null || row?.maxAmount === "" ? null : Number(row.maxAmount),
      feeAmount: row?.feeAmount == null || row?.feeAmount === "" ? null : Number(row.feeAmount),
      feePercent: row?.feePercent == null || row?.feePercent === "" ? null : Number(row.feePercent),
    }));
  } catch {
    return DEFAULT_COD_TIERS.map((t) => ({ ...t }));
  }
}

export function mapSurcharge(dto: SurchargeDTO | null | undefined): SurchargeConfig {
  if (!dto)
    return {
      ...DEFAULT_SURCHARGES,
      cod: { ...DEFAULT_SURCHARGES.cod, tiers: DEFAULT_COD_TIERS.map((t) => ({ ...t })) },
    };
  return {
    homeDelivery: {
      enabled: !!dto.homeDeliveryEnabled,
      amount: Number(dto.defaultHomeDeliveryAmount ?? 0),
    },
    cod: {
      enabled: !!dto.codEnabled,
      percent: Number(dto.codPercent ?? 0),
      minFee: Number(dto.codMinFee ?? 0),
      tiers: parseCodTiers(dto.codTiersJson),
    },
    storage: {
      enabled: !!dto.storageEnabled,
      freeDays: Number(dto.storageFreeDays ?? 0),
      feePerDay: Number(dto.storageFeePerDay ?? 0),
    },
    insurance: {
      enabled: !!dto.insuranceEnabled,
      threshold: Number(dto.insuranceThreshold ?? 0),
      percentUnder: Number(dto.insurancePercentUnder ?? 0),
      percentOver: Number(dto.insurancePercentOver ?? 0),
    },
    refund: {
      enabled: !!dto.refundEnabled,
      percent: Number(dto.refundPercent ?? 0),
    },
    doorOverage: {
      pickup: {
        kgStep: Number(dto.doorOverKgStep ?? 0),
        kgFee: Number(dto.doorOverKgFee ?? 0),
        kmStep: Number(dto.doorOverKmStep ?? 0),
        kmFee: Number(dto.doorOverKmFee ?? 0),
      },
      delivery: {
        kgStep: Number(dto.doorDeliveryOverKgStep ?? dto.doorOverKgStep ?? 0),
        kgFee: Number(dto.doorDeliveryOverKgFee ?? dto.doorOverKgFee ?? 0),
        kmStep: Number(dto.doorDeliveryOverKmStep ?? dto.doorOverKmStep ?? 0),
        kmFee: Number(dto.doorDeliveryOverKmFee ?? dto.doorOverKmFee ?? 0),
      },
    },
    doorExtra: {
      pickup: {
        enabled: !!dto.doorPickupExtraEnabled,
        amount: Number(dto.doorPickupExtraAmount ?? 0),
      },
      delivery: {
        enabled: !!dto.doorDeliveryExtraEnabled,
        amount: Number(dto.doorDeliveryExtraAmount ?? 0),
      },
    },
    updatedAt: dto.updatedAt,
  };
}

export function surchargeToDto(cfg: SurchargeConfig): SurchargeDTO {
  return {
    homeDeliveryEnabled: cfg.homeDelivery.enabled,
    defaultHomeDeliveryAmount: cfg.homeDelivery.amount,
    codEnabled: cfg.cod.enabled,
    codPercent: cfg.cod.percent,
    codMinFee: cfg.cod.minFee,
    codTiersJson: JSON.stringify(cfg.cod.tiers ?? []),
    storageEnabled: cfg.storage.enabled,
    storageFreeDays: cfg.storage.freeDays,
    storageFeePerDay: cfg.storage.feePerDay,
    insuranceEnabled: cfg.insurance.enabled,
    insuranceThreshold: cfg.insurance.threshold,
    insurancePercentUnder: cfg.insurance.percentUnder,
    insurancePercentOver: cfg.insurance.percentOver,
    refundEnabled: cfg.refund.enabled,
    refundPercent: cfg.refund.percent,
    doorOverKgStep: cfg.doorOverage?.pickup?.kgStep ?? 0,
    doorOverKgFee: cfg.doorOverage?.pickup?.kgFee ?? 0,
    doorOverKmStep: cfg.doorOverage?.pickup?.kmStep ?? 0,
    doorOverKmFee: cfg.doorOverage?.pickup?.kmFee ?? 0,
    doorDeliveryOverKgStep: cfg.doorOverage?.delivery?.kgStep ?? 0,
    doorDeliveryOverKgFee: cfg.doorOverage?.delivery?.kgFee ?? 0,
    doorDeliveryOverKmStep: cfg.doorOverage?.delivery?.kmStep ?? 0,
    doorDeliveryOverKmFee: cfg.doorOverage?.delivery?.kmFee ?? 0,
    doorPickupExtraEnabled: !!cfg.doorExtra?.pickup?.enabled,
    doorPickupExtraAmount: Number(cfg.doorExtra?.pickup?.amount ?? 0),
    doorDeliveryExtraEnabled: !!cfg.doorExtra?.delivery?.enabled,
    doorDeliveryExtraAmount: Number(cfg.doorExtra?.delivery?.amount ?? 0),
  };
}

export async function fetchSurchargePolicy() {
  return mapSurcharge(
    await apiRequest<SurchargeDTO>("/api/surcharge-policy", { auth: false, timeoutMs: 15_000 }),
  );
}

export async function putSurchargePolicy(cfg: SurchargeConfig) {
  return mapSurcharge(
    await apiRequest<SurchargeDTO>("/api/surcharge-policy", {
      method: "PUT",
      body: surchargeToDto(cfg),
    }),
  );
}

type IntegrationDTO = {
  ahamoveApiKey?: string;
  ahamoveMobile?: string;
  ahamoveSenderMobile?: string;
  ahamoveTokenFetchedAt?: string;
  ahamoveWebhookToken?: string;
  ahamovePaymentMethod?: string;
  grabToken?: string;
  grabClientId?: string;
  grabClientSecret?: string;
  grabClientSecretConfigured?: boolean;
  grabPartnerId?: string;
  grabWebhookToken?: string;
  grabSandbox?: boolean;
  grabPaymentMethod?: string;
  gaponeClientId?: string;
  gaponeClientSecret?: string;
  gaponeClientSecretConfigured?: boolean;
  gaponeOaId?: string;
  gaponeTokenExpiresAt?: string;
  gaponeWebhookToken?: string;
  gaponeAutocallZnsEnabled?: boolean | null;
  gaponeAutocallZnsTemplateId?: string | null;
  gaponeAutocallZnsFieldMap?: string | null;
  gaponeLoginOtpEnabled?: boolean | null;
  gaponeLoginOtpTemplateId?: string | null;
  gaponeLoginOtpParam?: string | null;
  gaponeLoginOtpTestPhones?: string | null;
  gaponeLoginOtpTestCode?: string | null;
  xanhsmToken?: string;
  distanceApiToken?: string;
  goongMapTilesKey?: string;
  mapProvider?: string;
  telegramToken?: string;
  telegramChatId?: string;
  webhookUrl?: string;
  webhookSecret?: string;
  autocallEnabled?: boolean | null;
  autocallBaseUrl?: string;
  autocallApiKeyConfigured?: boolean;
  autocallApiKeyMode?: "SANDBOX" | "LIVE" | "UNKNOWN" | null;
  autocallApiKeySuffix?: string | null;
  autocallWebhookSecretConfigured?: boolean;
  autocallRetryEnabled?: boolean | null;
  autocallRetryIntervals?: string | null;
  autocallRetryDays?: number | null;
  autocallRetryNoAnswer?: boolean | null;
  autocallRetryCarrierError?: boolean | null;
  autocallRetrySendError?: boolean | null;
  autocallCallFrom?: string | null;
  autocallCallTo?: string | null;
  autocallProvider?: string | null;
  autocallVtechBaseUrl?: string | null;
  autocallVtechApiKeyConfigured?: boolean;
  autocallVtechApiKeySuffix?: string | null;
  autocallVtechWebhookToken?: string | null;
  autocallRateBig3PerMin?: number | null;
  autocallRateOtherFirstSec?: number | null;
  autocallRateOtherFirstFee?: number | null;
  autocallRateOtherPerSec?: number | null;
  minioEndpoint?: string | null;
  minioBucket?: string | null;
  minioRegion?: string | null;
  minioAccessKey?: string | null;
  minioSecretConfigured?: boolean;
  minioConfigured?: boolean;
  mediaRetentionAttendanceDays?: number | null;
  mediaRetentionVehicleDays?: number | null;
  mediaRetentionInventoryDays?: number | null;
  updatedAt?: string;
};

export function mapIntegrations(dto: IntegrationDTO | null | undefined): Integrations {
  if (!dto) return {};
  const provider = (dto.mapProvider ?? "OSM").toUpperCase();
  return {
    ahamoveApiKey: dto.ahamoveApiKey,
    ahamoveMobile: dto.ahamoveMobile,
    ahamoveSenderMobile: dto.ahamoveSenderMobile,
    ahamoveTokenFetchedAt: dto.ahamoveTokenFetchedAt,
    ahamoveWebhookToken: dto.ahamoveWebhookToken,
    ahamovePaymentMethod: dto.ahamovePaymentMethod === "CASH" ? "CASH" : "BALANCE",
    grabToken: dto.grabToken,
    grabClientId: dto.grabClientId,
    grabClientSecretConfigured: dto.grabClientSecretConfigured === true,
    grabPartnerId: dto.grabPartnerId,
    grabWebhookToken: dto.grabWebhookToken,
    grabSandbox: dto.grabSandbox === true,
    grabPaymentMethod: dto.grabPaymentMethod === "CASH" ? "CASH" : "BALANCE",
    gaponeClientId: dto.gaponeClientId,
    gaponeClientSecretConfigured: dto.gaponeClientSecretConfigured === true,
    gaponeOaId: dto.gaponeOaId,
    gaponeTokenExpiresAt: dto.gaponeTokenExpiresAt,
    gaponeWebhookToken: dto.gaponeWebhookToken,
    gaponeAutocallZnsEnabled: dto.gaponeAutocallZnsEnabled === true,
    gaponeAutocallZnsTemplateId: dto.gaponeAutocallZnsTemplateId ?? undefined,
    gaponeAutocallZnsFieldMap: dto.gaponeAutocallZnsFieldMap ?? undefined,
    gaponeLoginOtpEnabled: dto.gaponeLoginOtpEnabled === true,
    gaponeLoginOtpTemplateId: dto.gaponeLoginOtpTemplateId ?? undefined,
    gaponeLoginOtpParam: dto.gaponeLoginOtpParam ?? undefined,
    gaponeLoginOtpTestPhones: dto.gaponeLoginOtpTestPhones ?? undefined,
    gaponeLoginOtpTestCode: dto.gaponeLoginOtpTestCode ?? undefined,
    xanhsmToken: dto.xanhsmToken,
    goongToken: dto.distanceApiToken,
    goongMapTilesKey: dto.goongMapTilesKey,
    mapProvider: provider === "GOONG" ? "GOONG" : "OSM",
    telegramToken: dto.telegramToken,
    telegramChatId: dto.telegramChatId,
    webhookUrl: dto.webhookUrl,
    webhookSecret: dto.webhookSecret,
    autocallEnabled: dto.autocallEnabled === true,
    autocallBaseUrl: dto.autocallBaseUrl,
    autocallApiKeyConfigured: dto.autocallApiKeyConfigured === true,
    autocallApiKeyMode: dto.autocallApiKeyMode ?? undefined,
    autocallApiKeySuffix: dto.autocallApiKeySuffix ?? undefined,
    autocallWebhookSecretConfigured: dto.autocallWebhookSecretConfigured === true,
    autocallRetry: {
      enabled: dto.autocallRetryEnabled === true,
      intervals: (dto.autocallRetryIntervals ?? "60,120")
        .split(",")
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isFinite(n) && n > 0),
      days: dto.autocallRetryDays ?? 1,
      onNoAnswer: dto.autocallRetryNoAnswer !== false,
      onCarrierError: dto.autocallRetryCarrierError !== false,
      onSendError: dto.autocallRetrySendError !== false,
      callFrom: dto.autocallCallFrom || "08:00",
      callTo: dto.autocallCallTo || "20:00",
    },
    autocallProvider: dto.autocallProvider === "VTECH" ? "VTECH" : "HHVN",
    autocallVtechBaseUrl: dto.autocallVtechBaseUrl ?? undefined,
    autocallVtechApiKeyConfigured: dto.autocallVtechApiKeyConfigured === true,
    autocallVtechApiKeySuffix: dto.autocallVtechApiKeySuffix ?? undefined,
    autocallVtechWebhookToken: dto.autocallVtechWebhookToken ?? undefined,
    autocallRates: {
      big3PerMin: dto.autocallRateBig3PerMin ?? 420,
      otherFirstSec: dto.autocallRateOtherFirstSec ?? 6,
      otherFirstFee: dto.autocallRateOtherFirstFee ?? 102,
      otherPerSec: dto.autocallRateOtherPerSec ?? 17,
    },
    minioEndpoint: dto.minioEndpoint ?? undefined,
    minioBucket: dto.minioBucket ?? undefined,
    minioRegion: dto.minioRegion ?? undefined,
    minioAccessKey: dto.minioAccessKey ?? undefined,
    minioSecretConfigured: dto.minioSecretConfigured === true,
    minioConfigured: dto.minioConfigured === true,
    mediaRetentionAttendanceDays:
      dto.mediaRetentionAttendanceDays == null || dto.mediaRetentionAttendanceDays <= 0
        ? null
        : dto.mediaRetentionAttendanceDays,
    mediaRetentionVehicleDays:
      dto.mediaRetentionVehicleDays == null || dto.mediaRetentionVehicleDays <= 0
        ? null
        : dto.mediaRetentionVehicleDays,
    mediaRetentionInventoryDays:
      dto.mediaRetentionInventoryDays == null || dto.mediaRetentionInventoryDays <= 0
        ? null
        : dto.mediaRetentionInventoryDays,
    updatedAt: dto.updatedAt,
  };
}

function retentionDaysOrZero(v: number | null | undefined): number {
  return v != null && v > 0 ? Math.min(Math.floor(v), 3650) : 0;
}

export async function fetchIntegrationConfig() {
  return mapIntegrations(await apiRequest<IntegrationDTO>("/api/integration-config"));
}

export async function putIntegrationConfig(i: Integrations) {
  // Chỉ gửi field có giá trị — tránh "" xóa secret đã lưu trên BE.
  const body: Record<string, string | boolean | number> = {};
  if (i.ahamoveApiKey?.trim()) body.ahamoveApiKey = i.ahamoveApiKey.trim();
  if (i.ahamoveMobile?.trim()) body.ahamoveMobile = i.ahamoveMobile.trim();
  if (i.ahamoveSenderMobile !== undefined) body.ahamoveSenderMobile = i.ahamoveSenderMobile.trim();
  if (i.ahamovePaymentMethod) body.ahamovePaymentMethod = i.ahamovePaymentMethod;
  if (i.grabToken?.trim()) body.grabToken = i.grabToken.trim();
  if (i.grabClientId?.trim()) body.grabClientId = i.grabClientId.trim();
  if (i.grabClientSecret?.trim()) body.grabClientSecret = i.grabClientSecret.trim();
  if (i.grabPartnerId?.trim()) body.grabPartnerId = i.grabPartnerId.trim();
  if (typeof i.grabSandbox === "boolean") body.grabSandbox = i.grabSandbox;
  if (i.grabPaymentMethod) body.grabPaymentMethod = i.grabPaymentMethod;
  if (i.gaponeClientId?.trim()) body.gaponeClientId = i.gaponeClientId.trim();
  if (i.gaponeClientSecret?.trim()) body.gaponeClientSecret = i.gaponeClientSecret.trim();
  if (i.gaponeOaId !== undefined) body.gaponeOaId = i.gaponeOaId.trim();
  if (typeof i.gaponeAutocallZnsEnabled === "boolean") body.gaponeAutocallZnsEnabled = i.gaponeAutocallZnsEnabled;
  if (i.gaponeAutocallZnsTemplateId !== undefined) {
    body.gaponeAutocallZnsTemplateId = i.gaponeAutocallZnsTemplateId.trim();
  }
  if (i.gaponeAutocallZnsFieldMap !== undefined) {
    body.gaponeAutocallZnsFieldMap = i.gaponeAutocallZnsFieldMap;
  }
  if (typeof i.gaponeLoginOtpEnabled === "boolean") body.gaponeLoginOtpEnabled = i.gaponeLoginOtpEnabled;
  if (i.gaponeLoginOtpTemplateId !== undefined) body.gaponeLoginOtpTemplateId = i.gaponeLoginOtpTemplateId.trim();
  if (i.gaponeLoginOtpParam !== undefined) body.gaponeLoginOtpParam = i.gaponeLoginOtpParam.trim();
  if (i.gaponeLoginOtpTestPhones !== undefined) body.gaponeLoginOtpTestPhones = i.gaponeLoginOtpTestPhones.trim();
  if (i.gaponeLoginOtpTestCode !== undefined) body.gaponeLoginOtpTestCode = i.gaponeLoginOtpTestCode.trim();
  if (i.xanhsmToken?.trim()) body.xanhsmToken = i.xanhsmToken.trim();
  if (i.goongToken?.trim()) body.distanceApiToken = i.goongToken.trim();
  if (i.goongMapTilesKey?.trim()) body.goongMapTilesKey = i.goongMapTilesKey.trim();
  if (i.mapProvider === "GOONG" || i.mapProvider === "OSM") body.mapProvider = i.mapProvider;
  if (i.telegramToken?.trim()) body.telegramToken = i.telegramToken.trim();
  // Cho phép "" để tắt cảnh báo (xoá chat id) — BE coi chuỗi rỗng = null.
  if (i.telegramChatId !== undefined) body.telegramChatId = (i.telegramChatId ?? "").trim();
  if (i.webhookUrl?.trim()) body.webhookUrl = i.webhookUrl.trim();
  if (i.webhookSecret?.trim()) body.webhookSecret = i.webhookSecret.trim();
  if (typeof i.autocallEnabled === "boolean") body.autocallEnabled = i.autocallEnabled;
  if (i.autocallBaseUrl?.trim()) body.autocallBaseUrl = i.autocallBaseUrl.trim();
  if (i.autocallApiKey?.trim()) body.autocallApiKey = i.autocallApiKey.trim();
  if (i.autocallWebhookSecret?.trim()) body.autocallWebhookSecret = i.autocallWebhookSecret.trim();
  if (i.autocallProvider === "HHVN" || i.autocallProvider === "VTECH")
    body.autocallProvider = i.autocallProvider;
  if (i.autocallVtechBaseUrl?.trim()) body.autocallVtechBaseUrl = i.autocallVtechBaseUrl.trim();
  if (i.autocallVtechApiKey?.trim()) body.autocallVtechApiKey = i.autocallVtechApiKey.trim();
  if (i.minioEndpoint?.trim()) body.minioEndpoint = i.minioEndpoint.trim();
  if (i.minioBucket?.trim()) body.minioBucket = i.minioBucket.trim();
  if (i.minioRegion?.trim()) body.minioRegion = i.minioRegion.trim();
  if (i.minioAccessKey?.trim()) body.minioAccessKey = i.minioAccessKey.trim();
  if (i.minioSecretKey?.trim()) body.minioSecretKey = i.minioSecretKey.trim();
  if (
    "mediaRetentionAttendanceDays" in i ||
    "mediaRetentionVehicleDays" in i ||
    "mediaRetentionInventoryDays" in i
  ) {
    body.mediaRetentionAttendanceDays = retentionDaysOrZero(i.mediaRetentionAttendanceDays);
    body.mediaRetentionVehicleDays = retentionDaysOrZero(i.mediaRetentionVehicleDays);
    body.mediaRetentionInventoryDays = retentionDaysOrZero(i.mediaRetentionInventoryDays);
  }
  const rates = i.autocallRates;
  if (rates) {
    body.autocallRateBig3PerMin = rates.big3PerMin;
    body.autocallRateOtherFirstSec = rates.otherFirstSec;
    body.autocallRateOtherFirstFee = rates.otherFirstFee;
    body.autocallRateOtherPerSec = rates.otherPerSec;
  }
  const r = i.autocallRetry;
  if (r) {
    body.autocallRetryEnabled = r.enabled;
    body.autocallRetryIntervals = r.intervals.join(",");
    body.autocallRetryDays = r.days;
    body.autocallRetryNoAnswer = r.onNoAnswer;
    body.autocallRetryCarrierError = r.onCarrierError;
    body.autocallRetrySendError = r.onSendError;
    body.autocallCallFrom = r.callFrom;
    body.autocallCallTo = r.callTo;
  }
  return mapIntegrations(
    await apiRequest<IntegrationDTO>("/api/integration-config", {
      method: "PUT",
      body,
    }),
  );
}

/** Chính sách bắt buộc cập nhật app mobile — app đọc bản public, admin sửa ở màn Tích hợp. */
export type MobileAppVersionPolicy = {
  minimumVersion: string;
  minimumAndroidVersionCode?: number | null;
  mandatoryUpdateEnabled: boolean;
};

export async function fetchMobileAppVersion() {
  const dto = await apiRequest<Partial<MobileAppVersionPolicy>>("/api/mobile/app-version");
  return {
    minimumVersion: dto?.minimumVersion ?? "1.0.0",
    minimumAndroidVersionCode: dto?.minimumAndroidVersionCode ?? null,
    mandatoryUpdateEnabled: dto?.mandatoryUpdateEnabled !== false,
  } satisfies MobileAppVersionPolicy;
}

export async function putMobileAppVersion(p: MobileAppVersionPolicy) {
  return apiRequest<MobileAppVersionPolicy>("/api/admin/mobile-app-version", {
    method: "PUT",
    body: {
      minimumVersion: p.minimumVersion,
      minimumAndroidVersionCode: p.minimumAndroidVersionCode ?? null,
      mandatoryUpdateEnabled: p.mandatoryUpdateEnabled,
    },
  });
}

/** Chính sách bảo trì — public GET; admin PUT ở màn Bảo trì. */
export type MaintenancePolicy = {
  enabled: boolean;
  blockAll: boolean;
  blockAppStaff: boolean;
  blockAppCustomer: boolean;
  blockWebStaff: boolean;
  blockWebCustomer: boolean;
  title: string;
  message: string;
  imageUrl: string | null;
};

export type MaintenanceChannel = "APP_STAFF" | "APP_CUSTOMER" | "WEB_STAFF" | "WEB_CUSTOMER";

export function emptyMaintenancePolicy(): MaintenancePolicy {
  return {
    enabled: false,
    blockAll: false,
    blockAppStaff: false,
    blockAppCustomer: false,
    blockWebStaff: false,
    blockWebCustomer: false,
    title: "Hệ thống đang bảo trì",
    message: "Vui lòng quay lại sau. Xin cảm ơn.",
    imageUrl: null,
  };
}

export function mapMaintenancePolicy(dto?: Partial<MaintenancePolicy> | null): MaintenancePolicy {
  const base = emptyMaintenancePolicy();
  if (!dto) return base;
  return {
    enabled: dto.enabled === true,
    blockAll: dto.blockAll === true,
    blockAppStaff: dto.blockAppStaff === true,
    blockAppCustomer: dto.blockAppCustomer === true,
    blockWebStaff: dto.blockWebStaff === true,
    blockWebCustomer: dto.blockWebCustomer === true,
    title: (dto.title ?? base.title).trim() || base.title,
    message: (dto.message ?? base.message).trim() || base.message,
    imageUrl: dto.imageUrl?.trim() ? dto.imageUrl.trim() : null,
  };
}

/** Kênh có bị chặn không (enabled + all hoặc flag kênh). */
export function isMaintenanceChannelBlocked(
  policy: MaintenancePolicy | null | undefined,
  channel: MaintenanceChannel,
): boolean {
  if (!policy?.enabled) return false;
  if (policy.blockAll) return true;
  switch (channel) {
    case "APP_STAFF":
      return policy.blockAppStaff;
    case "APP_CUSTOMER":
      return policy.blockAppCustomer;
    case "WEB_STAFF":
      return policy.blockWebStaff;
    case "WEB_CUSTOMER":
      return policy.blockWebCustomer;
    default:
      return false;
  }
}

export type SessionPolicy = {
  enabled: boolean;
  logoutTime: string;
  timeZone?: string;
};

export type TrackLookupPolicy = {
  enabled: boolean;
  dailyLimit: number;
  qrAutoRefresh: boolean;
  qrRefreshSeconds: number;
  qrQuietEnabled: boolean;
  qrQuietFrom: string;
  qrQuietTo: string;
};

export type OfficeScreenLink = {
  officeCode: string;
  officeName: string;
  displayKey: string;
  showing: boolean;
};

export async function fetchOfficeScreens() {
  return apiRequest<OfficeScreenLink[]>("/api/admin/office-screens");
}

export async function rotateOfficeScreen(officeCode: string) {
  return apiRequest<OfficeScreenLink>(`/api/admin/office-screens/${encodeURIComponent(officeCode)}/rotate`, {
    method: "POST",
  });
}

export async function fetchTrackLookupPolicy() {
  const dto = await apiRequest<Partial<TrackLookupPolicy>>("/api/admin/track-lookup-policy");
  const refresh = Number(dto.qrRefreshSeconds);
  return {
    enabled: dto.enabled !== false,
    dailyLimit: Number.isFinite(Number(dto.dailyLimit)) ? Number(dto.dailyLimit) : 30,
    qrAutoRefresh: dto.qrAutoRefresh !== false,
    qrRefreshSeconds: Number.isFinite(refresh) && refresh >= 15 && refresh <= 36000 ? refresh : 60,
    qrQuietEnabled: dto.qrQuietEnabled !== false,
    qrQuietFrom: /^\d{2}:\d{2}$/.test(dto.qrQuietFrom ?? "") ? dto.qrQuietFrom! : "21:00",
    qrQuietTo: /^\d{2}:\d{2}$/.test(dto.qrQuietTo ?? "") ? dto.qrQuietTo! : "07:00",
  };
}

export async function putTrackLookupPolicy(p: TrackLookupPolicy) {
  const dto = await apiRequest<Partial<TrackLookupPolicy>>("/api/admin/track-lookup-policy", {
    method: "PUT",
    body: {
      enabled: p.enabled,
      dailyLimit: p.dailyLimit,
      qrAutoRefresh: p.qrAutoRefresh,
      qrRefreshSeconds: p.qrRefreshSeconds,
      qrQuietEnabled: p.qrQuietEnabled,
      qrQuietFrom: p.qrQuietFrom,
      qrQuietTo: p.qrQuietTo,
    },
  });
  const refresh = Number(dto.qrRefreshSeconds);
  return {
    enabled: dto.enabled !== false,
    dailyLimit: Number.isFinite(Number(dto.dailyLimit)) ? Number(dto.dailyLimit) : 30,
    qrAutoRefresh: dto.qrAutoRefresh !== false,
    qrRefreshSeconds: Number.isFinite(refresh) && refresh >= 15 && refresh <= 36000 ? refresh : 60,
    qrQuietEnabled: dto.qrQuietEnabled !== false,
    qrQuietFrom: /^\d{2}:\d{2}$/.test(dto.qrQuietFrom ?? "") ? dto.qrQuietFrom! : "21:00",
    qrQuietTo: /^\d{2}:\d{2}$/.test(dto.qrQuietTo ?? "") ? dto.qrQuietTo! : "07:00",
  };
}

export async function fetchSessionPolicy() {
  const dto = await apiRequest<Partial<SessionPolicy>>("/api/session-policy", { auth: false });
  return {
    enabled: dto.enabled !== false,
    logoutTime: dto.logoutTime?.trim() || "21:00",
    timeZone: dto.timeZone || "Asia/Ho_Chi_Minh",
  };
}

export async function putSessionPolicy(p: SessionPolicy) {
  const dto = await apiRequest<Partial<SessionPolicy>>("/api/admin/session-policy", {
    method: "PUT",
    body: { enabled: p.enabled, logoutTime: p.logoutTime },
  });
  return {
    enabled: dto.enabled !== false,
    logoutTime: dto.logoutTime?.trim() || "21:00",
    timeZone: dto.timeZone || "Asia/Ho_Chi_Minh",
  };
}

/** Công tắc tự xuất HĐĐT sau 3 tiếng; since = lúc bật gần nhất (đơn trước mốc này không tự xuất). */
export type InvoiceAutoIssuePolicy = { enabled: boolean; since?: string | null };

export function fetchInvoiceAutoIssue() {
  return apiRequest<InvoiceAutoIssuePolicy>("/api/admin/invoice-auto-issue");
}

export function putInvoiceAutoIssue(enabled: boolean) {
  return apiRequest<InvoiceAutoIssuePolicy>("/api/admin/invoice-auto-issue", {
    method: "PUT",
    body: { enabled },
  });
}

/** Thuế suất HĐĐT theo ngày xuất: trước changeDate dùng rateBefore, từ changeDate dùng rateAfter. */
export type InvoiceVatPolicy = {
  rateBefore: number;
  rateAfter: number;
  /** yyyy-MM-dd */
  changeDate: string;
  /** Thuế suất đang áp dụng hôm nay (BE tính theo giờ VN). */
  currentRate: number;
};

export function fetchInvoiceVat() {
  return apiRequest<InvoiceVatPolicy>("/api/admin/invoice-vat");
}

export function putInvoiceVat(policy: Pick<InvoiceVatPolicy, "rateBefore" | "rateAfter" | "changeDate">) {
  return apiRequest<InvoiceVatPolicy>("/api/admin/invoice-vat", {
    method: "PUT",
    body: policy,
  });
}

/** Tài khoản nhận tiền NV nộp trên app (VietQR): BIN ngân hàng + STK + chủ TK + mẫu nội dung chuyển khoản. */
export type DepositAccount = {
  bankBin?: string | null;
  bankName?: string | null;
  accountNo?: string | null;
  accountName?: string | null;
  contentTemplate?: string | null;
};

export function fetchDepositAccount() {
  return apiRequest<DepositAccount>("/api/admin/deposit-account");
}

export function putDepositAccount(body: DepositAccount) {
  return apiRequest<DepositAccount>("/api/admin/deposit-account", { method: "PUT", body });
}

export async function fetchMaintenancePolicy() {
  const dto = await apiRequest<Partial<MaintenancePolicy>>("/api/maintenance", { auth: false });
  return mapMaintenancePolicy(dto);
}

export async function putMaintenancePolicy(p: MaintenancePolicy) {
  return mapMaintenancePolicy(
    await apiRequest<Partial<MaintenancePolicy>>("/api/admin/maintenance", {
      method: "PUT",
      body: {
        enabled: p.enabled,
        blockAll: p.blockAll,
        blockAppStaff: p.blockAppStaff,
        blockAppCustomer: p.blockAppCustomer,
        blockWebStaff: p.blockWebStaff,
        blockWebCustomer: p.blockWebCustomer,
        title: p.title,
        message: p.message,
        imageUrl: p.imageUrl,
      },
    }),
  );
}

export function mapPricingRuleDto(r: any, i = 0): PricingRule {
  return {
    id: String(r.id ?? `PR-${i}`),
    route:
      r.branch?.name ||
      r.branch?.code ||
      r.route?.code ||
      r.route?.name ||
      r.routeCode ||
      r.routeName ||
      r.route ||
      "",
    tier: r.tierLabel || `${r.minKg ?? 0}-${r.maxKg ?? 0}kg`,
    minKg: Number(r.minKg ?? 0),
    maxKg: Number(r.maxKg ?? 0),
    unit: Number(r.unitPrice ?? r.unit ?? 0),
    surcharge: Number(r.surchargeAmount ?? r.surcharge ?? 0),
    dimDivisor: 5000,
    effectiveFrom: r.effectiveFrom || new Date().toISOString(),
    effectiveTo: r.effectiveTo,
    kmMin: r.kmMin != null ? Number(r.kmMin) : undefined,
    kmRate: r.kmRate != null ? Number(r.kmRate) : undefined,
    stepG: r.stepGram != null ? Number(r.stepGram) : 0,
    addFee: r.addFeeAmount != null ? Number(r.addFeeAmount) : 0,
    basis: String(r.ruleBasis ?? "").toUpperCase() === "SIZE" ? "SIZE" : "KG",
    lengthCm: r.sizeLengthCm != null ? Number(r.sizeLengthCm) : undefined,
    widthCm: r.sizeWidthCm != null ? Number(r.sizeWidthCm) : undefined,
    heightCm: r.sizeHeightCm != null ? Number(r.sizeHeightCm) : undefined,
  };
}

export async function fetchPricingRules() {
  const data = await apiRequest<any>("/api/pricing-rules?size=500", { auth: false, timeoutMs: 20_000 });
  const rows = Array.isArray(data) ? data : (data?.content ?? []);
  return rows.map((r: any, i: number) => mapPricingRuleDto(r, i));
}

/** Avoid re-fetching branches on every pricing save (was making create feel slow). */
let branchesCache: { at: number; rows: Array<{ id: number; code: string; name: string }> } | null =
  null;

async function getBranchesCached(): Promise<Array<{ id: number; code: string; name: string }>> {
  if (branchesCache && Date.now() - branchesCache.at < 60_000) {
    return branchesCache.rows;
  }
  const rows = asArray(await fetchBranches(false)) as Array<{
    id: number;
    code: string;
    name: string;
  }>;
  branchesCache = { at: Date.now(), rows };
  return rows;
}

export function invalidatePricingBranchesCache() {
  branchesCache = null;
}

export async function fetchDashboardReport(officeCode?: string, date?: string) {
  const q = new URLSearchParams();
  if (officeCode) q.set("officeCode", officeCode);
  if (date) q.set("date", date);
  const qs = q.toString();
  return apiRequest<Record<string, number>>(`/api/reports/dashboard${qs ? `?${qs}` : ""}`);
}

export type BusinessTotals = {
  receiptRevenue: number;
  backlogRevenue: number;
  totalRevenue: number;
  deliveredCount: number;
  backlogCount: number;
  totalOrders: number;
};

export type BusinessHourBucket = {
  label: string;
  slot: number;
  count: number;
  sent?: number;
  received?: number;
  /** Mã VP gửi → số đơn. */
  perOffice: Record<string, number>;
};

export type BusinessReport = {
  from: string;
  to: string;
  officeCode: string | null;
  current: BusinessTotals;
  previousFrom: string;
  previousTo: string;
  previous: BusinessTotals;
  offices: { officeCode: string; officeName: string; delivered: number; backlog: number }[];
  days?: { date: string; sent: number; received: number; revenue: number }[];
  /** Đơn gửi theo khung 2 giờ (giờ VN) — cùng quy tắc cột Đơn gửi. */
  hours?: BusinessHourBucket[];
  /** Doanh thu theo loại xe, cùng tập đơn với KPI Tổng quan. */
  vehicles?: VehicleRevenueSplit;
};

export type VehicleRevenueBucket = {
  revenue: number;
  orders: number;
  trips: number;
  weightKg: number;
};

export type VehicleRevenueSplit = {
  limo: VehicleRevenueBucket;
  truck: VehicleRevenueBucket;
  unassigned: VehicleRevenueBucket;
  totalRevenue: number;
};

/** Báo cáo kinh doanh màn Tổng quan (KPI + số đơn theo VP, kỳ so sánh lùi 1 tháng). */
export async function fetchBusinessReport(from: string, to: string, officeCode?: string, summaryOnly = false) {
  const q = new URLSearchParams({ from, to });
  if (officeCode) q.set("officeCode", officeCode);
  if (summaryOnly) q.set("summaryOnly", "true");
  return apiRequest<BusinessReport>(`/api/reports/business?${q}`);
}

export async function fetchBusinessDetails(from: string, to: string, officeCode?: string) {
  const q = new URLSearchParams({ from, to });
  if (officeCode) q.set("officeCode", officeCode);
  return apiRequest<Pick<BusinessReport, "days" | "vehicles">>(`/api/reports/business-details?${q}`);
}

export async function fetchBusinessHours(date: string, officeCode?: string) {
  const q = new URLSearchParams({ date });
  if (officeCode) q.set("officeCode", officeCode);
  return apiRequest<BusinessHourBucket[]>(`/api/reports/business-hours?${q}`);
}

export type RouteRevenueCell = {
  bills: number;
  shipFee: number;
  paid: number;
  unpaid: number;
  revenue: number;
};

export type RouteRevenueDay = {
  date: string;
  byRoute: Record<string, RouteRevenueCell>;
  total: RouteRevenueCell;
};

export type RouteRevenueReport = {
  from: string;
  to: string;
  officeCode?: string | null;
  routes: string[];
  days: RouteRevenueDay[];
  grandTotal: RouteRevenueCell;
};

/** Doanh thu theo tuyến (điểm nhận): ma trận ngày × tuyến. */
export async function fetchRouteRevenueReport(from: string, to: string, officeCode?: string) {
  const q = new URLSearchParams({ from, to });
  if (officeCode) q.set("officeCode", officeCode);
  return apiRequest<RouteRevenueReport>(`/api/reports/revenue-by-route?${q}`);
}

export type VolumeReport = {
  from: string;
  to: string;
  autoCall: {
    total: number;
    answered: number;
    failed: number;
    durationSec: number;
    totalCost: number;
    vtechTotalCost: number;
    hhvn: number;
    vtech: number;
  };
  collection: {
    totalCount: number;
    totalAmount: number;
    onepayCount: number;
    onepayAmount: number;
    bidvCount: number;
    bidvAmount: number;
  };
  zns: {
    total: number;
    ok: number;
    error: number;
    pending: number;
  };
  ahamove: {
    total: number;
    completed: number;
    cancelled: number;
    totalFee: number;
  };
  daily: Array<{
    date: string;
    autoCallTotal: number;
    autoCallAnswered: number;
    autoCallCost: number;
    autoCallVtechCost: number;
    collectionCount: number;
    collectionAmount: number;
    znsTotal: number;
    znsOk: number;
    ahamoveTotal: number;
    ahamoveCompleted: number;
    ahamoveFee: number;
  }>;
};

/** Báo cáo sản lượng: Auto Call, Thu hộ (OnePay/BIDV), Zalo ZNS, Đơn Ahamove. */
export async function fetchVolumeReport(from: string, to: string) {
  const q = new URLSearchParams({ from, to });
  return apiRequest<VolumeReport>(`/api/reports/volume?${q}`);
}

export type VolumeDetailType = "AUTOCALL" | "COLLECTION" | "ZNS" | "AHAMOVE";

export type VolumeDetailPage = {
  type: VolumeDetailType;
  page: number;
  size: number;
  total: number;
  items: Array<Record<string, any>>;
};

export async function fetchVolumeReportDetails(
  type: VolumeDetailType,
  from: string,
  to: string,
  page = 0,
  size = 50,
) {
  const q = new URLSearchParams({ type, from, to, page: String(page), size: String(size) });
  return apiRequest<VolumeDetailPage>(`/api/reports/volume/details?${q}`);
}

function persistedId(id: string | undefined): number | null {
  if (id && /^\d+$/.test(id)) return Number(id);
  return null;
}

function toInstant(v?: string) {
  if (!v) return new Date().toISOString();
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return `${v}T00:00:00.000Z`;
  return v;
}

export async function savePricingRule(
  rule: PricingRule,
  opts?: { branches?: Array<{ id: number; code: string; name: string }> },
): Promise<PricingRule> {
  const branches = opts?.branches ?? (await getBranchesCached());
  const branch = branches.find((b) => b.name === rule.route || b.code === rule.route);
  if (!branch?.id) {
    throw new Error(`Không tìm thấy tuyến «${rule.route}» trên server. Không lưu được bảng giá.`);
  }
  const id = persistedId(rule.id);
  const body: Record<string, unknown> = {
    ruleCode:
      id != null
        ? `PR${id}`.slice(0, 40)
        : `PR${Date.now()}${Math.random().toString(36).slice(2, 6)}`.slice(0, 40),
    tierLabel: (rule.tier || `${rule.minKg}-${rule.maxKg}kg`).slice(0, 50),
    minKg: rule.minKg,
    maxKg: rule.maxKg,
    unitPrice: rule.unit,
    surchargeAmount: rule.surcharge ?? 0,
    dimDivisor: 5000,
    kmMin: rule.kmMin ?? 2,
    kmRate: rule.kmRate ?? 5000,
    stepGram: rule.stepG ?? 0,
    addFeeAmount: rule.addFee ?? 0,
    effectiveFrom: toInstant(rule.effectiveFrom),
    effectiveTo: rule.effectiveTo ? toInstant(rule.effectiveTo) : undefined,
    active: true,
    ruleBasis: rule.basis === "SIZE" ? "SIZE" : "KG",
    sizeLengthCm: rule.basis === "SIZE" ? (rule.lengthCm ?? null) : null,
    sizeWidthCm: rule.basis === "SIZE" ? (rule.widthCm ?? null) : null,
    sizeHeightCm: rule.basis === "SIZE" ? (rule.heightCm ?? null) : null,
    branch: { id: branch.id },
  };
  const res =
    id != null
      ? await apiRequest(`/api/pricing-rules/${id}`, { method: "PUT", body: { ...body, id } })
      : await apiRequest("/api/pricing-rules", { method: "POST", body });
  const mapped = mapPricingRuleDto(res);
  // API may omit branch name on write response — keep UI route label
  if (!mapped.route) mapped.route = rule.route;
  // Server chưa có rule_basis sẽ lưu mức cm thành mức cân — xoá ngay để không làm sai giá theo cân.
  if (rule.basis === "SIZE" && mapped.basis !== "SIZE") {
    if (id == null) await deletePricingRule(mapped.id).catch(() => undefined);
    throw new Error("Server chưa hỗ trợ bảng giá theo kích thước. Vui lòng cập nhật BE.");
  }
  return mapped;
}

export async function deletePricingRule(id: string) {
  const num = persistedId(id);
  if (num == null) return;
  await apiRequest(`/api/pricing-rules/${num}`, { method: "DELETE" });
}

/**
 * Copy all weight bands from one branch (tuyến) onto other branches.
 * Runs deletes (optional) then creates in parallel; one final list refresh is caller's job or return here.
 */
export async function copyPricingToRoutes(opts: {
  sourceRoute: string;
  targetRoutes: string[];
  rules: PricingRule[];
  replaceExisting: boolean;
}): Promise<{ copiedTo: string[]; skipped: string[] }> {
  const sourceRules = opts.rules
    .filter((r) => r.route === opts.sourceRoute && r.basis !== "SIZE")
    .slice()
    .sort(
      (a, b) => (a.basis === "SIZE" ? 1 : 0) - (b.basis === "SIZE" ? 1 : 0) || a.minKg - b.minKg,
    );
  if (!sourceRules.length) {
    throw new Error(`Tuyến «${opts.sourceRoute}» chưa có mức cước để copy`);
  }
  const targets = [...new Set(opts.targetRoutes.map((t) => t.trim()).filter(Boolean))].filter(
    (t) => t !== opts.sourceRoute,
  );
  if (!targets.length) {
    throw new Error("Chọn ít nhất một tuyến đích");
  }

  const branches = await getBranchesCached();
  const copiedTo: string[] = [];
  const skipped: string[] = [];

  await Promise.all(
    targets.map(async (target) => {
      const branch = branches.find((b) => b.name === target || b.code === target);
      if (!branch?.id) {
        skipped.push(target);
        return;
      }
      const existing = opts.rules.filter((r) => r.route === target);
      if (existing.length && !opts.replaceExisting) {
        skipped.push(target);
        return;
      }
      if (existing.length && opts.replaceExisting) {
        await Promise.all(existing.map((r) => deletePricingRule(r.id)));
      }
      // Sequential within route so ruleCode timestamps stay unique; parallel across routes above
      for (const src of sourceRules) {
        await savePricingRule(
          {
            ...src,
            id: `PR-COPY-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            route: target,
            effectiveFrom: new Date().toISOString(),
            effectiveTo: undefined,
          },
          { branches },
        );
      }
      copiedTo.push(target);
    }),
  );

  return { copiedTo, skipped };
}

export async function fetchDoorFeeRules() {
  const data = await apiRequest<any>("/api/door-fee-rules?size=200", { auth: false, timeoutMs: 15_000 });
  const rows = Array.isArray(data) ? data : (data?.content ?? []);
  return rows.map((r: any) => ({
    id: String(r.id),
    kind: (r.kind === "DELIVERY" ? "DELIVERY" : "PICKUP") as "PICKUP" | "DELIVERY",
    minKg: Number(r.minKg ?? 0),
    maxKg: Number(r.maxKg ?? 0),
    minKm: Number(r.minKm ?? 0),
    maxKm: Number(r.maxKm ?? 0),
    fee: Number(r.feeAmount ?? r.fee ?? 0),
  }));
}

export async function saveDoorFeeRule(rule: {
  id: string;
  kind: "PICKUP" | "DELIVERY";
  minKg: number;
  maxKg: number;
  minKm: number;
  maxKm: number;
  fee: number;
}) {
  const body = {
    kind: rule.kind,
    minKg: rule.minKg,
    maxKg: rule.maxKg,
    minKm: rule.minKm,
    maxKm: rule.maxKm,
    feeAmount: rule.fee,
    active: true,
  };
  const id = persistedId(rule.id);
  if (id != null) {
    return apiRequest(`/api/door-fee-rules/${id}`, { method: "PUT", body: { ...body, id } });
  }
  return apiRequest("/api/door-fee-rules", { method: "POST", body });
}

export async function persistDoorFeeRules(rows: DoorFeeRule[], previous: DoorFeeRule[]) {
  const removed = previous.filter((p) => !rows.some((r) => r.id === p.id));
  for (const r of removed) await deleteDoorFeeRule(r.id);
  for (const r of rows) await saveDoorFeeRule(r);
  return fetchDoorFeeRules();
}

export async function deleteDoorFeeRule(id: string) {
  const num = persistedId(id);
  if (num == null) return;
  await apiRequest(`/api/door-fee-rules/${num}`, { method: "DELETE" });
}

function parseGoodsGroups(raw: unknown): string[] {
  const parts = String(raw ?? "")
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length ? [...new Set(parts)] : ["Khác"];
}

function mapFareDiscountRule(r: any): FareDiscountRule {
  const type = String(r.discountType ?? "FIXED").toUpperCase() === "PERCENT" ? "PERCENT" : "FIXED";
  return {
    id: String(r.id),
    name: String(r.name ?? ""),
    minFare: Number(r.minFare ?? 0),
    maxFare: r.maxFare != null && Number(r.maxFare) > 0 ? Number(r.maxFare) : undefined,
    discountAmount: Number(r.discountAmount ?? 0),
    discountType: type,
    maxDiscount: r.maxDiscount != null && Number(r.maxDiscount) > 0 ? Number(r.maxDiscount) : undefined,
    effectiveFrom: r.effectiveFrom ? String(r.effectiveFrom).slice(0, 10) : undefined,
    effectiveTo: r.effectiveTo ? String(r.effectiveTo).slice(0, 10) : undefined,
    active: r.active !== false,
    applyCpn: r.applyCpn !== false,
    applyPartner: r.applyPartner === true,
    goodsGroups: parseGoodsGroups(r.goodsGroups),
  };
}

export async function fetchFareDiscountRules() {
  const data = await apiRequest<any>("/api/fare-discount-rules", { auth: false, timeoutMs: 15_000 });
  const rows = Array.isArray(data) ? data : (data?.content ?? []);
  return rows.map(mapFareDiscountRule);
}

export async function saveFareDiscountRule(rule: FareDiscountRule) {
  const goodsGroups = (rule.goodsGroups?.length ? rule.goodsGroups : ["Khác"])
    .map((g) => g.trim())
    .filter(Boolean);
  const body = {
    name: rule.name.trim(),
    minFare: rule.minFare,
    maxFare: rule.maxFare && rule.maxFare > 0 ? rule.maxFare : null,
    discountAmount: rule.discountAmount,
    discountType: rule.discountType === "PERCENT" ? "PERCENT" : "FIXED",
    maxDiscount: rule.discountType === "PERCENT" && rule.maxDiscount && rule.maxDiscount > 0 ? rule.maxDiscount : null,
    effectiveFrom: rule.effectiveFrom || null,
    effectiveTo: rule.effectiveTo || null,
    active: rule.active !== false,
    applyCpn: rule.applyCpn !== false,
    applyPartner: rule.applyPartner === true,
    goodsGroups: (goodsGroups.length ? goodsGroups : ["Khác"]).join("|"),
  };
  const id = persistedId(rule.id);
  if (id != null) {
    return mapFareDiscountRule(await apiRequest(`/api/fare-discount-rules/${id}`, { method: "PUT", body: { ...body, id } }));
  }
  return mapFareDiscountRule(await apiRequest("/api/fare-discount-rules", { method: "POST", body }));
}

export async function persistFareDiscountRules(rows: FareDiscountRule[], previous: FareDiscountRule[]) {
  const removed = previous.filter((p) => !rows.some((r) => r.id === p.id));
  for (const r of removed) await deleteFareDiscountRule(r.id);
  for (const r of rows) await saveFareDiscountRule(r);
  return fetchFareDiscountRules();
}

export async function deleteFareDiscountRule(id: string) {
  const num = persistedId(id);
  if (num == null) return;
  await apiRequest(`/api/fare-discount-rules/${num}`, { method: "DELETE" });
}

function mapFareDiscountCode(r: any): FareDiscountCode {
  const type = String(r.discountType ?? "FIXED").toUpperCase() === "PERCENT" ? "PERCENT" : "FIXED";
  return {
    id: String(r.id),
    code: String(r.code ?? "").toUpperCase(),
    name: String(r.name ?? ""),
    discountAmount: Number(r.discountAmount ?? 0),
    discountType: type,
    maxDiscount: r.maxDiscount != null && Number(r.maxDiscount) > 0 ? Number(r.maxDiscount) : undefined,
    minFare: r.minFare != null ? Number(r.minFare) : undefined,
    effectiveFrom: r.effectiveFrom ? String(r.effectiveFrom).slice(0, 10) : undefined,
    effectiveTo: r.effectiveTo ? String(r.effectiveTo).slice(0, 10) : undefined,
    active: r.active !== false,
    createdBy: r.createdBy ? String(r.createdBy) : undefined,
    createdAt: r.createdAt ? String(r.createdAt).slice(0, 10) : undefined,
  };
}

export async function fetchFareDiscountCodes() {
  const data = await apiRequest<any>("/api/fare-discount-codes", { auth: false, timeoutMs: 15_000 });
  const rows = Array.isArray(data) ? data : (data?.content ?? []);
  return rows.map(mapFareDiscountCode);
}

export async function saveFareDiscountCode(row: FareDiscountCode) {
  const code = String(row.code ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  const body = {
    code,
    name: (row.name || code).trim() || code,
    discountAmount: row.discountAmount,
    discountType: row.discountType === "PERCENT" ? "PERCENT" : "FIXED",
    maxDiscount: row.discountType === "PERCENT" && row.maxDiscount && row.maxDiscount > 0 ? row.maxDiscount : null,
    minFare: row.minFare && row.minFare > 0 ? row.minFare : null,
    effectiveFrom: row.effectiveFrom || null,
    effectiveTo: row.effectiveTo || null,
    active: row.active !== false,
    createdBy: row.createdBy || null,
    createdAt: row.createdAt || null,
  };
  const id = persistedId(row.id);
  if (id != null) {
    return mapFareDiscountCode(await apiRequest(`/api/fare-discount-codes/${id}`, { method: "PUT", body: { ...body, id } }));
  }
  return mapFareDiscountCode(await apiRequest("/api/fare-discount-codes", { method: "POST", body }));
}

export async function persistFareDiscountCodes(rows: FareDiscountCode[], previous: FareDiscountCode[]) {
  const removed = previous.filter((p) => !rows.some((r) => r.id === p.id));
  for (const r of removed) await deleteFareDiscountCode(r.id);
  for (const r of rows) await saveFareDiscountCode(r);
  return fetchFareDiscountCodes();
}

export async function deleteFareDiscountCode(id: string) {
  const num = persistedId(id);
  if (num == null) return;
  await apiRequest(`/api/fare-discount-codes/${num}`, { method: "DELETE" });
}

/** Voucher Ahamove do đối tác cấp — lúc book tự chọn mã giảm phí nhiều nhất. */
export type AhamovePromoCode = {
  id: string;
  code: string;
  name: string;
  effectiveFrom?: string;
  effectiveTo?: string;
  active: boolean;
};

function mapAhamovePromoCode(r: any): AhamovePromoCode {
  return {
    id: String(r.id),
    code: String(r.code ?? "").toUpperCase(),
    name: String(r.name ?? ""),
    effectiveFrom: r.effectiveFrom ? String(r.effectiveFrom).slice(0, 10) : undefined,
    effectiveTo: r.effectiveTo ? String(r.effectiveTo).slice(0, 10) : undefined,
    active: r.active !== false,
  };
}

export async function fetchAhamovePromoCodes() {
  const data = await apiRequest<any>("/api/ahamove-promo-codes", { timeoutMs: 15_000 });
  const rows = Array.isArray(data) ? data : (data?.content ?? []);
  return rows.map(mapAhamovePromoCode);
}

export async function saveAhamovePromoCode(row: AhamovePromoCode) {
  const body = {
    code: String(row.code ?? "").trim().toUpperCase().replace(/\s+/g, ""),
    name: row.name.trim(),
    effectiveFrom: row.effectiveFrom || null,
    effectiveTo: row.effectiveTo || null,
    active: row.active !== false,
  };
  const id = persistedId(row.id);
  if (id != null) {
    return mapAhamovePromoCode(await apiRequest(`/api/ahamove-promo-codes/${id}`, { method: "PUT", body: { ...body, id } }));
  }
  return mapAhamovePromoCode(await apiRequest("/api/ahamove-promo-codes", { method: "POST", body }));
}

export async function persistAhamovePromoCodes(rows: AhamovePromoCode[], previous: AhamovePromoCode[]) {
  const removed = previous.filter((p) => !rows.some((r) => r.id === p.id));
  for (const r of removed) await deleteAhamovePromoCode(r.id);
  for (const r of rows) await saveAhamovePromoCode(r);
  return fetchAhamovePromoCodes();
}

export async function deleteAhamovePromoCode(id: string) {
  const num = persistedId(id);
  if (num == null) return;
  await apiRequest(`/api/ahamove-promo-codes/${num}`, { method: "DELETE" });
}

export async function fetchProductPriceRules() {
  const data = await apiRequest<any>("/api/product-price-rules?size=200", { auth: false, timeoutMs: 15_000 });
  const rows = Array.isArray(data) ? data : (data?.content ?? []);
  return rows.map((r: any) => ({
    id: String(r.id),
    group: r.groupName ?? r.group ?? "",
    name: r.productName ?? r.name ?? "",
    currentPrice: Number(r.currentPrice ?? 0),
    price: Number(r.appliedPrice ?? r.price ?? 0),
    note: r.note,
  }));
}

export async function saveProductPriceRule(rule: {
  id: string;
  group: string;
  name: string;
  currentPrice: number;
  price: number;
  note?: string;
}) {
  const body = {
    groupName: (rule.group || "").trim().slice(0, 100),
    productName: (rule.name || "Hàng").slice(0, 150),
    currentPrice: rule.currentPrice ?? 0,
    appliedPrice: rule.price ?? 0,
    note: rule.note,
    active: true,
  };
  const id = persistedId(rule.id);
  if (id != null) {
    return apiRequest(`/api/product-price-rules/${id}`, { method: "PUT", body: { ...body, id } });
  }
  return apiRequest("/api/product-price-rules", { method: "POST", body });
}

export async function deleteProductPriceRule(id: string) {
  const num = persistedId(id);
  if (num == null) return;
  await apiRequest(`/api/product-price-rules/${num}`, { method: "DELETE" });
}

export async function testIntegrationConfig() {
  return apiRequest<Record<string, unknown>>("/api/integration-config/test", {
    method: "POST",
    body: {},
  });
}

/** Thử đổi API key + SĐT → Bearer token Ahamove. */
export async function testMinio(body: {
  minioEndpoint?: string;
  minioBucket?: string;
  minioRegion?: string;
  minioAccessKey?: string;
  minioSecretKey?: string;
}) {
  return apiRequest<{ ok?: boolean; message?: string }>("/api/integration-config/test-minio", {
    method: "POST",
    body,
  });
}

export async function migrateMinioBlobs() {
  return apiRequest<{ ok?: boolean; moved?: number; hasMore?: boolean; message?: string }>(
    "/api/integration-config/minio/migrate",
    { method: "POST", body: {} },
  );
}

export async function testAhamoveApiKey(body?: { ahamoveApiKey?: string; ahamoveMobile?: string }) {
  return apiRequest<{
    ok?: boolean;
    ahamoveTokenOk?: boolean;
    ahamoveError?: string;
    ahamoveTokenFetchedAt?: string;
    message?: string;
  }>("/api/integration-config/test-ahamove", {
    method: "POST",
    body: body ?? {},
  });
}

export async function testGrabApi() {
  return apiRequest<{ ok?: boolean; grabTokenOk?: boolean; grabError?: string }>("/api/integration-config/test-grab", {
    method: "POST",
    body: {},
  });
}

export async function testGaponeApi() {
  return apiRequest<{
    ok?: boolean;
    gaponeTokenOk?: boolean;
    gaponeError?: string;
    message?: string;
    oaCount?: number;
    oas?: { oaId: string; oaName: string }[];
  }>("/api/integration-config/test-gapone", {
    method: "POST",
    body: {},
  });
}

export async function testGaponeSend(body: {
  phone: string;
  templateId: string;
  oaId?: string;
  templateData?: Record<string, unknown>;
}) {
  return apiRequest<{
    ok?: boolean;
    gaponeError?: string;
    message?: string;
    requestId?: string;
    messageId?: string;
    oaId?: string;
    to?: string;
    templateId?: string;
  }>("/api/integration-config/test-gapone-send", {
    method: "POST",
    body,
  });
}

export type GaponeZnsTemplate = {
  templateId: string;
  name: string;
  params?: string;
  status?: string;
};

export async function fetchGaponeTemplates(oaId?: string) {
  const q = oaId?.trim() ? `?oaId=${encodeURIComponent(oaId.trim())}` : "";
  return apiRequest<{
    ok?: boolean;
    gaponeError?: string;
    message?: string;
    oaId?: string;
    templateCount?: number;
    templates?: GaponeZnsTemplate[];
  }>(`/api/integration-config/gapone/templates${q}`);
}

export type GaponeZnsLog = {
  id: number;
  createdAt?: string;
  kind: "SEND" | "CALLBACK" | string;
  result: "OK" | "ERROR" | "PENDING" | string;
  requestId?: string;
  messageId?: string;
  phone?: string;
  oaId?: string;
  templateId?: string;
  deliveryChannel?: string;
  deliveryStatus?: number | null;
  deliveryDescription?: string;
  errorMessage?: string;
  source?: string;
  orderCode?: string;
};

export type GaponeZnsLogListResult = {
  ok?: boolean;
  from?: string;
  to?: string;
  count?: number;
  items?: GaponeZnsLog[];
  pagination?: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  message?: string;
};

export async function fetchGaponeLogs(p: {
  from?: string;
  to?: string;
  kind?: string;
  result?: string;
  phone?: string;
  templateId?: string;
  page?: number;
  limit?: number;
}) {
  const q = new URLSearchParams();
  Object.entries(p).forEach(([k, v]) => {
    if (v !== undefined && v !== "") q.set(k, String(v));
  });
  return apiRequest<GaponeZnsLogListResult>(`/api/integration-config/gapone/logs?${q}`);
}

export type AutoCallType = "giao" | "hoan";

export type AutoCallAudio = {
  type: AutoCallType;
  source: "custom" | "default";
  duration: number | null;
  originalName: string | null;
  updatedAt: string | null;
};

/** BE bọc lỗi HHVN vào body (HTTP 200) — không bao giờ chuyển 401 của đối tác thành 401 phiên. */
export type AutoCallResult = {
  ok: boolean;
  httpStatus?: number;
  code?: string;
  message?: string;
  mode?: "SANDBOX" | "LIVE" | "UNKNOWN";
  baseUrl?: string;
  audios?: AutoCallAudio[];
  audio?: AutoCallAudio;
  serverOutboundIp?: string | null;
  testedAt?: string;
};

export async function testAutoCall(body?: {
  autocallProvider?: "HHVN" | "VTECH";
  autocallApiKey?: string;
  autocallBaseUrl?: string;
  autocallVtechApiKey?: string;
  autocallVtechBaseUrl?: string;
}) {
  return apiRequest<AutoCallResult>("/api/integration-config/test-autocall", {
    method: "POST",
    body: body ?? {},
  });
}

export async function fetchAutoCallAudios() {
  return apiRequest<AutoCallResult>("/api/integration-config/autocall/audios");
}

export async function deleteAutoCallAudio(type: AutoCallType) {
  return apiRequest<AutoCallResult>(`/api/integration-config/autocall/audios/${type}`, {
    method: "DELETE",
  });
}

/** apiRequest chỉ gửi JSON — upload/download audio dùng fetch trực tiếp. */
async function autoCallFetch(path: string, init: RequestInit): Promise<Response> {
  const base = getApiBase();
  if (!base) throw new ApiError("API base URL not configured", 0);
  const token = getToken();
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init.headers ?? {}) },
  });
  if (!res.ok) {
    const text = await res.text();
    let msg = `HTTP ${res.status}`;
    try {
      const d = JSON.parse(text) as { detail?: string; title?: string };
      msg = d.detail || d.title || msg;
    } catch {
      if (text && text.length < 300) msg = text;
    }
    throw new ApiError(msg, res.status);
  }
  return res;
}

export async function uploadAutoCallAudio(type: AutoCallType, file: File) {
  const form = new FormData();
  form.append("file", file);
  const res = await autoCallFetch(`/api/integration-config/autocall/audios/${type}`, {
    method: "PUT",
    body: form,
  });
  return (await res.json()) as AutoCallResult;
}

export async function fetchAutoCallAudioBlob(type: AutoCallType) {
  const res = await autoCallFetch(`/api/integration-config/autocall/audios/${type}/file`, {
    method: "GET",
  });
  return res.blob();
}

export type HhvnCallStatus =
  "queued" | "calling" | "retrying" | "completed" | "failed" | "cancelled";

export type HhvnCallAttempt = {
  attempt: number;
  callerId?: string | null;
  startTime?: string | null;
  answeredAt?: string | null;
  endTime?: string | null;
  duration?: number | null;
  result?: string | null;
};

/** Call object HHVN (§4) — BE gắn thêm orderCode nếu là cuộc gọi của vận đơn. */
export type HhvnCall = {
  callId: string;
  refId: string;
  requestId?: string;
  type: AutoCallType;
  phone: string;
  /** Nhà mạng gốc theo đầu số (VIETTEL / VINAPHONE / …). */
  carrier?: string;
  carrierLabel?: string;
  status: HhvnCallStatus;
  result?: string | null;
  attemptCount?: number | null;
  maxAttempts?: number | null;
  firstCallAt?: string | null;
  answeredAt?: string | null;
  finishedAt?: string | null;
  duration?: number | null;
  recordingUrl?: string | null;
  attempts?: HhvnCallAttempt[];
  metadata?: Record<string, unknown> | null;
  createdAt?: string | null;
  orderCode?: string;
  /** Chỉ có khi đọc từ auto_call phía CPN (Vtech). */
  errorMessage?: string | null;
  provider?: "HHVN" | "VTECH";
};

type HhvnResult = { ok: boolean; httpStatus?: number; code?: string; message?: string };

export type AutoCallListResult = HhvnResult & {
  from?: string;
  to?: string;
  data?: HhvnCall[];
  pagination?: { page: number; limit: number; total: number; totalPages: number };
  /** HHVN: đã cắt vì vượt số trang fetch tối đa phía BE. */
  truncated?: boolean;
};

export async function fetchAutoCallCalls(p: {
  from?: string;
  to?: string;
  type?: string;
  status?: string;
  result?: string;
  phone?: string;
  page?: number;
  limit?: number;
}) {
  const q = new URLSearchParams();
  Object.entries(p).forEach(([k, v]) => {
    if (v !== undefined && v !== "") q.set(k, String(v));
  });
  return apiRequest<AutoCallListResult>(`/api/integration-config/autocall/calls?${q}`);
}

export async function lookupAutoCall(idOrRef: string) {
  return apiRequest<HhvnResult & { call?: HhvnCall }>(
    `/api/integration-config/autocall/calls/lookup?q=${encodeURIComponent(idOrRef.trim())}`,
  );
}

export async function cancelAutoCall(callId: string) {
  return apiRequest<HhvnResult & { call?: HhvnCall }>(
    `/api/integration-config/autocall/calls/${encodeURIComponent(callId)}/cancel`,
    { method: "POST", body: {} },
  );
}

export type AutoCallTestResult = HhvnResult & {
  sandbox?: boolean;
  refId?: string;
  phone?: string;
  type?: AutoCallType;
  callId?: string;
  status?: string;
};

export async function sendAutoCallTest(body: {
  phone: string;
  type: AutoCallType;
  confirmLive?: boolean;
}) {
  return apiRequest<AutoCallTestResult>("/api/integration-config/autocall/test-call", {
    method: "POST",
    body,
  });
}

export async function fetchCollectionsReport(officeCode?: string, date?: string) {
  const q = new URLSearchParams();
  if (officeCode) q.set("officeCode", officeCode);
  if (date) q.set("date", date);
  return apiRequest<Record<string, unknown>>(`/api/reports/collections?${q}`);
}

/** Một giao dịch tiền về từ bên thu hộ (OnePay / BIDV) — đối soát KT. */
export type CollectionTransactionRow = {
  id: number;
  provider: string;
  providerLabel: string;
  transId: string;
  transDate?: string | null;
  amount: number;
  targetType: string;
  targetTypeLabel: string;
  targetId?: number | null;
  refCode?: string | null;
  purpose?: string | null;
  /** Nội dung CK gửi OnePay khi tạo VA. */
  description?: string | null;
  /**
   * Mã NV (phiếu thu) hoặc SĐT khách (thu cước đơn).
   */
  payerRef?: string | null;
  /** Văn phòng nộp: VP phiếu hoặc VP gửi (doanh thu). */
  payOffice?: string | null;
  /** Note COD: `mãVP phíCOD tiềnCOD mãĐơn` (nhiều đơn cách nhau bằng dấu phẩy). */
  note?: string | null;
  payerName?: string | null;
  accountNumber?: string | null;
  bankName?: string | null;
  invoiceReference?: string | null;
  invoiceState?: string | null;
  customerId?: string | null;
  billId?: string | null;
  createdAt: string;
  paidAt?: string | null;
};

export type CollectionTransactionPage = {
  content: CollectionTransactionRow[];
  page: number;
  size: number;
  totalElements: number;
  totalAmount: number;
};

export async function listCollectionTransactions(params: {
  page?: number;
  size?: number;
  provider?: string;
  targetType?: string;
  q?: string;
  from?: string;
  to?: string;
}) {
  const q = new URLSearchParams();
  if (params.page != null) q.set("page", String(params.page));
  if (params.size != null) q.set("size", String(params.size));
  if (params.provider?.trim()) q.set("provider", params.provider.trim());
  if (params.targetType?.trim()) q.set("targetType", params.targetType.trim());
  if (params.q?.trim()) q.set("q", params.q.trim());
  if (params.from?.trim()) q.set("from", params.from.trim());
  if (params.to?.trim()) q.set("to", params.to.trim());
  return apiRequest<CollectionTransactionPage>(`/api/finance/collection-transactions?${q}`);
}

/** Dòng hạch toán nhập MISA: voucher TIEN_GUI (phiếu thu tiền gửi) / TIEN_MAT (phiếu thu tiền mặt). */
export type MisaLine = {
  voucher: "TIEN_GUI" | "TIEN_MAT";
  /** yyyy-MM-dd — ngày tiền về. */
  date: string;
  objectName?: string | null;
  bankAccount?: string | null;
  bankName?: string | null;
  reason?: string | null;
  memo?: string | null;
  debitAccount: string;
  creditAccount: string;
  amount: number;
  /** ONEPAY_RECEIPT / ONEPAY_ORDER / CK / TIEN_MAT */
  source: string;
  refCode?: string | null;
  transId?: string | null;
  officeCode?: string | null;
};

export async function listMisaLines(from: string, to: string) {
  const q = new URLSearchParams({ from, to });
  return apiRequest<MisaLine[]>(`/api/finance/collection-transactions/misa?${q}`);
}
