import { useEffect, useMemo, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { M3ConfirmActions, M3Sheet, M3SheetClose, M3SheetTitle } from "@/components/m3/M3Sheet";
import { M3Confirm } from "@/components/m3/M3Confirm";
import { AddressPicker } from "@/components/AddressPicker";
import { TransitHubNotice } from "@/components/TransitHubNotice";
import { HomeDeliveryMap } from "@/components/HomeDeliveryMap";
import {
  AHA_BIKE_MAX_KG,
  filterAhaVehicleChoices,
  listAhaGroupServices,
  packagesFitAhaBike,
} from "@/lib/api/ahamove-api";
import { toast } from "sonner";
import { useStore, type OrderX } from "@/lib/store";

/** Ô chọn địa chỉ (tỉnh/phường/số nhà) khi LTN/GTN — link GPS không lưu nên shipper cần địa chỉ này. */
const SHOW_ORDER_ADDRESSES = true;

/** Đơn mới gửi cho store.addOrder — giữ lại để gửi lại y nguyên sau khi nhân viên xác nhận. */
type NewOrderPayload = OrderX;
import {
  OTHER_GOODS,
  goodsGroupSelectOptions,
  isOtherGoodsGroup,
  officeSelectOption,
  officeSelectLabel,
  officeOptionValue,
  findOfficeByToken,
  allOfficeSelectOptions,
  formatVND,
  provinceHintFromItinerarySide,
  provinceHintFromOffice,
  canonicalOfficeCode,
  resolveItineraryFromOffices,
  type Order,
} from "@/lib/mock-data";
import {
  genOrderCode,
  calcDeclaredValueFee,
  calcCodFee,
  calcOrderDiscount,
  calcOrderDiscountDetail,
  validateDiscountCodeInput,
  normalizeDiscountCode,
  computeGoodsLineFare,
  isValidVNPhone,
  calcHomeDoorFees,
  sumPackageChargeKg,
  hasRoutePricing,
} from "@/lib/pricing";
import {
  DEFAULT_TRANSIT_POLICY,
  loadTransitHubPolicy,
  resolveTransitPlan,
  type TransitHubPolicy,
} from "@/lib/transit-hub";
import {
  fetchLinehaulItems,
  fetchLinehaulProvinceWards,
  fetchLinehaulProvinces,
  quoteLinehaul,
  type LinehaulItem,
  type LinehaulProvince,
  type LinehaulWard,
} from "@/lib/api/linehaul-api";
import { LinehaulPartnerTag } from "@/components/LinehaulPartnerTag";

const LINEHAUL_PREFIX = "lh:";
function linehaulOptionValue(id: number) {
  return `${LINEHAUL_PREFIX}${id}`;
}
function parseLinehaulProvinceId(value: string): number | null {
  if (!value.startsWith(LINEHAUL_PREFIX)) return null;
  const n = Number(value.slice(LINEHAUL_PREFIX.length));
  return Number.isFinite(n) ? n : null;
}
import { MoneyInput } from "@/components/MoneyInput";
import { NameInput } from "@/components/NameInput";
import { PhoneInput } from "@/components/PhoneInput";
import { NumberInput } from "@/components/NumberInput";
import { toUpperName } from "@/lib/vn-name";
import { isValidVietnamTaxCode, normalizeTaxCode } from "@/lib/vn-tax-code";
import { TaxCodeInput } from "@/components/TaxCodeInput";
import {
  invoiceBuyerProfiles,
  listOrdersPage,
  resolveBuyerCompany,
  type InvoiceBuyerProfile,
} from "@/lib/api/domain-api";
import { BuyerProfileChips } from "@/components/BuyerProfileChips";
import { isApiEnabled } from "@/lib/api/client";
import { PrintLabelDialog } from "@/components/PrintLabelDialog";
import { OrderTransferQrDialog } from "@/components/OrderTransferQrDialog";
import type { GuestCollect } from "@/lib/api/domain-api";
import {
  embedCreateInfo,
  embedPackageDims,
  embedPackageFares,
  embedPackageGoods,
  embedPackageItemQtys,
  embedPackageValues,
  embedPackageWeightsKg,
  embedWarehouseInSeqs,
  parseOrderNoteMeta,
  splitMoney,
  warehouseInSeqs,
} from "@/lib/package-label";
import { cn } from "@/lib/utils";
import { useBranchItineraryMaster } from "@/lib/use-branch-itinerary";
import { useAuth } from "@/lib/auth";
import { assignedOfficeCode, hasAllOfficeScope } from "@/lib/office-scope";
import { canAlwaysEditSender, canEditReceiverOffice } from "@/lib/order-edit-policy";

type Item = {
  id: string;
  sl: number;
  /** Nhóm hàng — từ Bảng giá → Giá theo sản phẩm (cột nhóm hàng). */
  group: string;
  /** Tên hàng hóa trong nhóm, hoặc "Khác". */
  kind: string;
  /** Tên hàng tự nhập — chỉ dùng khi nhóm/loại là "Khác". */
  name: string;
  weight: number;
  dai: number;
  rong: number;
  cao: number;
  value: number;
  note: string;
  fare: number;
};

const onlyDigits = (s: string) => s.replace(/[^\d]/g, "");

/** Nhóm hàng đơn đối tác tính theo khung cân (không có mặt hàng riêng). */
const LINEHAUL_BOX_GROUP = "Thùng hàng";

/** Hình thức thanh toán */
const PAY_METHODS = ["Người gửi thanh toán", "Người nhận thanh toán", "Công nợ", "Thu cước 1 phần"];

const BANK_OPTIONS = [
  "Vietcombank",
  "VietinBank",
  "BIDV",
  "Agribank",
  "Techcombank",
  "MB Bank",
  "ACB",
  "VPBank",
  "TPBank",
  "Sacombank",
  "SHB",
  "HDBank",
  "VIB",
  "MSB",
  "OCB",
].map((b) => ({ value: b, label: b }));

/** Giảm giá hệ thống trên tổng cước hàng (chưa gồm phụ phí). */
function systemDiscount(goodsFare: number, code?: string, goodsGroups?: string[]) {
  return calcOrderDiscount(goodsFare, code, undefined, false, goodsGroups);
}

/** Tên người: chữ hoa, giữ dấu tiếng Việt — xem lib/vn-name. */

/** Đơn gần nhất có SĐT khớp (người gửi hoặc người nhận). */
function latestOrderByPhone(
  orders: Order[],
  phone: string,
  role: "sender" | "receiver",
): Order | null {
  const p = onlyDigits(phone);
  if (p.length < 9) return null;
  let best: Order | null = null;
  let bestAt = 0;
  for (const o of orders) {
    const match =
      role === "sender"
        ? onlyDigits(o.senderPhone ?? "") === p
        : onlyDigits(o.receiverPhone ?? "") === p;
    if (!match) continue;
    const at = new Date(o.updatedAt ?? o.createdAt).getTime();
    if (at >= bestAt) {
      bestAt = at;
      best = o;
    }
  }
  return best;
}

const RECENT_RECEIVER_LIMIT = 5;
const PHONE_SUFFIX_LEN = 5;
const PHONE_SUGGEST_LIMIT = 8;

type PhoneSuggest = {
  key: string;
  phone: string;
  name: string;
  order: Order;
  matchedRole: "sender" | "receiver";
};

/** Khách có SĐT bắt đầu hoặc kết thúc bằng đúng 5 số. Ưu tiên vai trùng ô đang nhập, rồi đơn mới hơn. */
function phoneSuggestions(orders: Order[], affix: string, field: "sender" | "receiver"): PhoneSuggest[] {
  if (affix.length !== PHONE_SUFFIX_LEN) return [];
  const best = new Map<
    string,
    { at: number; order: Order; matchedRole: "sender" | "receiver"; phone: string; name: string; prefer: boolean }
  >();
  const take = (order: Order, role: "sender" | "receiver") => {
    const raw = role === "sender" ? order.senderPhone : order.receiverPhone;
    const name = role === "sender" ? order.senderName : order.receiverName;
    const digits = onlyDigits(raw ?? "");
    if (digits.length < 9 || (!digits.startsWith(affix) && !digits.endsWith(affix))) return;
    const at = new Date(order.updatedAt ?? order.createdAt).getTime() || 0;
    const prefer = role === field;
    const prev = best.get(digits);
    if (prev && ((prev.prefer && !prefer) || (prev.prefer === prefer && prev.at >= at))) return;
    best.set(digits, {
      at,
      order,
      matchedRole: role,
      phone: (raw ?? digits).trim() || digits,
      name: (name ?? "").trim(),
      prefer,
    });
  };
  for (const o of orders) {
    take(o, "sender");
    take(o, "receiver");
  }
  return [...best.values()]
    .sort((a, b) => Number(b.prefer) - Number(a.prefer) || b.at - a.at)
    .slice(0, PHONE_SUGGEST_LIMIT)
    .map((x) => ({
      key: onlyDigits(x.phone),
      phone: x.phone,
      name: x.name,
      order: x.order,
      matchedRole: x.matchedRole,
    }));
}

/** Người nhận khác nhau (theo SĐT) của các đơn có SĐT gửi này, mới nhất trước. */
function recentReceiversOf(orders: Order[], senderPhone: string): Order[] {
  const p = onlyDigits(senderPhone);
  const seen = new Set<string>();
  const out: Order[] = [];
  const sorted = orders
    .filter((o) => onlyDigits(o.senderPhone ?? "") === p && onlyDigits(o.receiverPhone ?? "").length >= 9)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  for (const o of sorted) {
    const rp = onlyDigits(o.receiverPhone);
    if (seen.has(rp)) continue;
    seen.add(rp);
    out.push(o);
    if (out.length >= RECENT_RECEIVER_LIMIT) break;
  }
  return out;
}

/** So chip «người nhận gần đây» — tránh setState khi sync đơn làm nhảy UI. */
function sameRecentReceivers(a: Order[], b: Order[]) {
  if (a.length !== b.length) return false;
  return a.every((o, i) => {
    const x = b[i];
    return (
      onlyDigits(o.receiverPhone) === onlyDigits(x.receiverPhone) &&
      toUpperName(o.receiverName ?? "") === toUpperName(x.receiverName ?? "") &&
      (o.finalToOffice || o.toOffice) === (x.finalToOffice || x.toOffice)
    );
  });
}

/**
 * Cước từng kiện = cước dòng (1 dòng = 1 kiện), tổng = cước hàng của đơn.
 * Chỉ chia cước hàng — phí thu hộ COD / tận nơi / khai giá là phí của cả đơn, không rải vào kiện.
 */
function faresPerPackage(items: Item[], goodsFare: number): number[] {
  const n = items.length || 1;
  const goods = items.map((i) => Math.round(Number(i.fare) || 0));
  const goodsSum = goods.reduce((s, v) => s + v, 0);
  const rest = Math.max(0, Math.round(Number(goodsFare) || 0) - goodsSum);
  const restParts = splitMoney(rest, n);
  return goods.map((g, i) => g + (restParts[i] ?? 0));
}

function orderNoteWithPackages(
  body: string | undefined,
  items: Item[],
  goodsFare: number,
  info: Parameters<typeof embedCreateInfo>[1],
) {
  const qtys = items.map((i) => Math.max(1, Number(i.sl) || 1));
  const weights = items.map((i) => Math.max(0, Number(i.weight) || 0));
  const { goodsKinds, goodsNames } = packagesFromItems(items);
  let note = embedPackageGoods(body, goodsKinds, goodsNames);
  note = embedPackageFares(note, faresPerPackage(items, goodsFare));
  note = embedPackageItemQtys(note, qtys);
  note = embedPackageWeightsKg(note, weights);
  note = embedPackageDims(
    note,
    items.map((i) => ({ d: Number(i.dai) || 0, r: Number(i.rong) || 0, c: Number(i.cao) || 0 })),
  );
  note = embedPackageValues(
    note,
    items.map((i) => Math.max(0, Math.round(Number(i.value) || 0))),
  );
  return embedCreateInfo(note, info);
}

/** Mỗi dòng hàng = 1 kiện; SL = số lượng SP trong kiện (khai báo). */
function packagesFromItems(items: Item[]) {
  const packageCount = Math.max(1, items.length);
  const goodsKinds = items.map((i) => (i.kind ?? "").trim() || "Hàng hoá");
  const goodsNames = items.map((i) =>
    (i.kind ?? "").trim() === OTHER_GOODS ? (i.name ?? "").trim() : "",
  );
  return { packageCount, goodsKinds, goodsNames, goodsLabel: goodsKinds.join(", ") };
}

const newItem = (): Item => ({
  id: Math.random().toString(36).slice(2, 9),
  sl: 1,
  group: "",
  kind: "",
  name: "",
  weight: 1,
  dai: 10,
  rong: 10,
  cao: 10,
  value: 0,

  note: "",
  fare: 0,
});

export type TaoDonInitial = {
  code?: string;
  route?: string;
  itinerary?: string;
  senderPhone?: string;
  senderName?: string;
  fromOffice?: string;
  homePickup?: boolean;
  pickupAddr?: string;
  pickupFee?: number;
  receiverPhone?: string;
  receiverName?: string;
  toOffice?: string;
  /** VP trung chuyển đã lưu (đơn tỉnh–tỉnh). */
  hubOffice?: string;
  idNumber?: string;
  homeDeliver?: boolean;
  deliverAddr?: string;
  deliverDate?: string;
  deliverFee?: number;
  items?: Item[];
  orderNote?: string;
  codAmount?: number;
  surchargeExtra?: number;
  /** Phí khai giá đã lưu trên đơn — dùng khi sửa đơn vì giá trị khai báo từng kiện không được lưu lại. */
  declaredFee?: number;
  payMethod?: string;
  prepaid?: number;
  ckSender?: boolean;
  bankName?: string;
  bankAccountNo?: string;
  bankAccountName?: string;
  invoiceRequested?: boolean;
  invoiceTaxCode?: string;
  invoiceCompanyName?: string;
  invoiceEmail?: string;
  invoiceCompanyAddress?: string;
  invoiceBuyerName?: string;
  invoiceBuyerIdNumber?: string;
  invoiceBuyerPhone?: string;
};

function PhoneSuggestMenu({
  items,
  loading,
  onPick,
}: {
  items: PhoneSuggest[];
  loading: boolean;
  onPick: (item: PhoneSuggest) => void;
}) {
  if (!loading && items.length === 0) {
    return (
      <p className="mt-1 text-xs text-muted-foreground">Không thấy SĐT nào kết thúc bằng các số này.</p>
    );
  }
  return (
    <div className="mt-1 max-h-52 overflow-auto rounded-md border bg-popover p-1 shadow-md">
      {loading ? <p className="px-2 py-1.5 text-xs text-muted-foreground">Đang tìm SĐT…</p> : null}
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          className="flex w-full flex-col rounded px-2 py-1.5 text-left hover:bg-muted"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(item)}
        >
          <span className="text-sm font-medium">{toUpperName(item.name) || "Không tên"}</span>
          <span className="text-xs text-muted-foreground">{onlyDigits(item.phone)}</span>
        </button>
      ))}
    </div>
  );
}

export function TaoDonDialog({
  open,
  onOpenChange,
  mode = "create",
  initial,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  mode?: "create" | "edit";
  initial?: TaoDonInitial;
}) {
  const { session } = useAuth();
  const { branchCodeOf, findItinerary, itineraries } = useBranchItineraryMaster();
  const offices = useStore((s) => s.offices);
  const productPricing = useStore((s) => s.productPricing);
  const doorFees = useStore((s) => s.doorFees);
  const homeDeliveryDefault = useStore((s) => s.surcharges.homeDelivery.amount);
  /** Tổng đài (DH) + Admin: được chọn áp giá Aha thay bảng phụ phí LTN/GTN. */
  const canAhaDoorPrice = session?.role === "AD" || session?.role === "DH";

  /**
   * VP gắn tài khoản (điều phối / NV). Admin / scope ALL không khóa.
   * Khớp master bằng token + mã chuẩn — tránh miss khi session lưu ND vs VP_ND.
   */
  const staffOfficeCode = useMemo(() => {
    if (!session || hasAllOfficeScope(session)) return "";
    return assignedOfficeCode(session.office);
  }, [session]);

  const staffOffice = useMemo(() => {
    if (!staffOfficeCode) return undefined;
    const byToken = findOfficeByToken(staffOfficeCode, offices);
    if (byToken) return byToken;
    const canon = canonicalOfficeCode(staffOfficeCode);
    return offices.find(
      (o) =>
        canonicalOfficeCode(o.code) === canon ||
        o.code === staffOfficeCode ||
        o.name === staffOfficeCode,
    );
  }, [staffOfficeCode, offices]);

  /** NV bó VP: luôn khóa VP gửi (kể cả lúc master VP chưa khớp xong). */
  const lockFromOffice = Boolean(staffOfficeCode);

  const lockedFromOfficeValue = useMemo(() => {
    if (!lockFromOffice) return "";
    if (staffOffice) return officeOptionValue(staffOffice);
    return staffOfficeCode;
  }, [lockFromOffice, staffOffice, staffOfficeCode]);

  /** Sửa đơn: người nhận chỉ xem. Admin / Điều phối vẫn sửa được thông tin người gửi. */
  const partyLocked = mode === "edit";
  const senderLocked = partyLocked && !canAlwaysEditSender(session?.role);
  const lockedInputClass = partyLocked ? "bg-muted text-muted-foreground" : undefined;
  const senderLockedClass = senderLocked ? "bg-muted text-muted-foreground" : undefined;
  const editOrder = useStore((s) =>
    mode === "edit" && initial?.code ? s.orders.find((o) => o.code === initial.code) : undefined,
  );
  /** AD được sửa VP nhận chỉ khi đơn đang nhập kho gửi. */
  const canEditToOffice = canEditReceiverOffice(editOrder, session?.role);
  const toOfficeLocked = partyLocked && !canEditToOffice;

  /** Nhóm hàng từ Bảng giá → Giá theo sản phẩm; "Khác" để tự nhập tên. */
  const goodsGroupOptions = useMemo(
    () => goodsGroupSelectOptions(productPricing),
    [productPricing],
  );

  const productNameOptions = (group: string) => {
    if (!group || isOtherGoodsGroup(group)) return [];
    const names = [
      ...new Set(
        productPricing
          .filter((p) => p.group.trim() === group)
          .map((p) => p.name.trim())
          .filter(Boolean),
      ),
    ].sort((a, b) => a.localeCompare(b, "vi"));
    return names.map((n) => ({ value: n, label: n }));
  };

  /** Suy nhóm từ tên SP khi sửa đơn cũ chưa có group. */
  const resolveGroup = (it: Item) => {
    const group = (it.group ?? "").trim();
    if (group) return group;
    const kind = (it.kind ?? "").trim();
    if (isOtherGoodsGroup(kind)) return OTHER_GOODS;
    const hit = productPricing.find((p) => p.name.trim().toLowerCase() === kind.toLowerCase());
    return hit?.group.trim() ?? "";
  };
  const defaultBranch = initial?.route ?? "";
  const [route, setRoute] = useState<string>(defaultBranch);
  const [itinerary, setItinerary] = useState<string>(initial?.itinerary ?? "");
  // Sender
  const [senderPhone, setSenderPhone] = useState(initial?.senderPhone ?? "");
  const [senderName, setSenderName] = useState(toUpperName(initial?.senderName ?? ""));
  const [fromOffice, setFromOffice] = useState(initial?.fromOffice ?? "");
  const [homePickup, setHomePickup] = useState(initial?.homePickup ?? false);
  const [pickupAddr, setPickupAddr] = useState(initial?.pickupAddr ?? "");
  const [pickupFee, setPickupFee] = useState(initial?.pickupFee ?? 0);
  const [pickupKm, setPickupKm] = useState<number | null>(null);
  const [pickupPin, setPickupPin] = useState<{ lat: number; lng: number } | null>(null);
  const [useAhaPickupPrice, setUseAhaPickupPrice] = useState(false);
  const [ahaPickupFee, setAhaPickupFee] = useState<number | null>(null);
  /** Loại xe Aha khi Áp giá Aha — tách LTN/GTN (dịch vụ theo GPS VP gửi/nhận). Rỗng = tự chọn. */
  const [ahaPickupGroupService, setAhaPickupGroupService] = useState("");
  const [ahaDeliveryGroupService, setAhaDeliveryGroupService] = useState("");
  /** group_service Aha có tại VP — null = chưa load. */
  const [ahaPickupGroups, setAhaPickupGroups] = useState<string[] | null>(null);
  const [ahaDeliveryGroups, setAhaDeliveryGroups] = useState<string[] | null>(null);
  // Receiver
  const [receiverPhone, setReceiverPhone] = useState(initial?.receiverPhone ?? "");
  const [receiverName, setReceiverName] = useState(toUpperName(initial?.receiverName ?? ""));
  const [toOffice, setToOffice] = useState(initial?.toOffice ?? "");
  const [linehaulProvinces, setLinehaulProvinces] = useState<LinehaulProvince[]>([]);
  const [linehaulWards, setLinehaulWards] = useState<LinehaulWard[]>([]);
  const [linehaulItems, setLinehaulItems] = useState<LinehaulItem[]>([]);
  const [linehaulWardCode, setLinehaulWardCode] = useState("");
  const [linehaulStreet, setLinehaulStreet] = useState("");
  const [linehaulZoneId, setLinehaulZoneId] = useState<number | null>(null);
  const [idNumber, setIdNumber] = useState(initial?.idNumber ?? "");
  const [homeDeliver, setHomeDeliver] = useState(initial?.homeDeliver ?? false);
  const [deliverAddr, setDeliverAddr] = useState(initial?.deliverAddr ?? "");
  const [deliverDate, setDeliverDate] = useState(initial?.deliverDate ?? "");
  const [deliverFee, setDeliverFee] = useState(initial?.deliverFee ?? 0);
  const [deliverKm, setDeliverKm] = useState<number | null>(null);
  const [deliverPin, setDeliverPin] = useState<{ lat: number; lng: number } | null>(null);
  const [useAhaDeliveryPrice, setUseAhaDeliveryPrice] = useState(false);
  const [ahaDeliveryFee, setAhaDeliveryFee] = useState<number | null>(null);
  // Items
  const [items, setItems] = useState<Item[]>(() =>
    (initial?.items?.length ? initial.items : [newItem()]).map((it) => ({
      ...newItem(),
      ...it,
      group: it.group ?? "",
      kind: it.kind ?? "",
      name: it.name ?? "",
    })),
  );
  /** Kiện gửi estimate Aha — xét từng kiện (max 80kg / 90×70×90). */
  const ahaEstimatePackages = useMemo(
    () =>
      items.map((it) => ({
        weightKg: Number(it.weight) || 0,
        lengthCm: Number(it.dai) || 0,
        widthCm: Number(it.rong) || 0,
        heightCm: Number(it.cao) || 0,
      })),
    [items],
  );
  const ahaBikeOk = useMemo(() => packagesFitAhaBike(ahaEstimatePackages), [ahaEstimatePackages]);
  // Payment
  const [orderNote, setOrderNote] = useState(initial?.orderNote ?? "");
  const [codAmount, setCodAmount] = useState(initial?.codAmount ?? 0);
  const [ckSender, setCkSender] = useState(initial?.ckSender ?? false);
  const [bankName, setBankName] = useState(initial?.bankName ?? "");
  const [bankAccountNo, setBankAccountNo] = useState(initial?.bankAccountNo ?? "");
  const [bankAccountName, setBankAccountName] = useState(initial?.bankAccountName ?? "");
  const [invoiceRequested, setInvoiceRequested] = useState(initial?.invoiceRequested ?? false);
  const [invoiceTaxCode, setInvoiceTaxCode] = useState(initial?.invoiceTaxCode ?? "");
  const [invoiceCompanyName, setInvoiceCompanyName] = useState(initial?.invoiceCompanyName ?? "");
  const [invoiceEmail, setInvoiceEmail] = useState(initial?.invoiceEmail ?? "");
  const [invoiceCompanyAddress, setInvoiceCompanyAddress] = useState(
    initial?.invoiceCompanyAddress ?? "",
  );
  const [invoiceBuyerName, setInvoiceBuyerName] = useState(toUpperName(initial?.invoiceBuyerName ?? ""));
  const invoiceBuyerTouched = useRef(Boolean(toUpperName(initial?.invoiceBuyerName ?? "")));
  const [invoiceBuyerIdNumber, setInvoiceBuyerIdNumber] = useState(initial?.invoiceBuyerIdNumber ?? "");
  const [invoiceBuyerPhone, setInvoiceBuyerPhone] = useState(initial?.invoiceBuyerPhone ?? "");
  /** Lưu MST vào CRM: SENDER / RECEIVER / NONE (không lưu). */
  const [invoiceTaxLinkParty, setInvoiceTaxLinkParty] = useState<"SENDER" | "RECEIVER" | "NONE">(
    initial?.invoiceTaxLinkParty ?? "NONE",
  );
  const [surchargeExtra, setSurchargeExtra] = useState(initial?.surchargeExtra ?? 0);
  const [prepaid, setPrepaid] = useState(initial?.prepaid ?? 0);
  const [promoCode, setPromoCode] = useState(initial?.discountCode ?? "");
  const [payMethod, setPayMethod] = useState(initial?.payMethod ?? PAY_METHODS[0]);
  /** Chỉ hiện khi «Người gửi thanh toán» — khách muốn CK OnePay thay vì thu TM ngay. */
  const [requestSenderTransfer, setRequestSenderTransfer] = useState(false);
  const [transferQr, setTransferQr] = useState<{
    code: string;
    collect: GuestCollect | null;
  } | null>(null);

  const senderAutofillPhone = useRef("");
  const receiverAutofillPhone = useRef("");
  /** Đã gọi API người nhận gần đây cho SĐT này (tránh spam khi store.orders đổi do SSE). */
  const recentReceiversFetchedPhone = useRef("");

  // When reopening in edit mode with different initial, resync fields.
  useEffect(() => {
    if (!open || !initial) return;
    setRoute(initial.route ?? "");
    setItinerary(initial.itinerary ?? "");
    setSenderPhone(initial.senderPhone ?? "");
    setSenderName(toUpperName(initial.senderName ?? ""));
    const fromRec = findOfficeByToken(initial.fromOffice, offices);
    const toRec = findOfficeByToken(initial.toOffice, offices);
    setFromOffice(fromRec ? officeOptionValue(fromRec) : (initial.fromOffice ?? ""));
    setHomePickup(initial.homePickup ?? false);
    setPickupAddr(initial.pickupAddr ?? "");
    setPickupPin(null);
    setPickupFee(initial.pickupFee ?? 0);
    setUseAhaPickupPrice(false);
    setAhaPickupFee(null);
    setAhaPickupGroupService("");
    setAhaDeliveryGroupService("");
    setReceiverPhone(initial.receiverPhone ?? "");
    setReceiverName(toUpperName(initial.receiverName ?? ""));
    setToOffice(toRec ? officeOptionValue(toRec) : (initial.toOffice ?? ""));
    setIdNumber(initial.idNumber ?? "");
    setHomeDeliver(initial.homeDeliver ?? false);
    setDeliverAddr(initial.deliverAddr ?? "");
    setDeliverPin(null);
    setDeliverDate(initial.deliverDate ?? "");
    setDeliverFee(initial.deliverFee ?? 0);
    setUseAhaDeliveryPrice(false);
    setAhaDeliveryFee(null);
    setItems(
      (initial.items?.length ? initial.items : [newItem()]).map((it) => ({
        ...newItem(),
        ...it,
        group: it.group ?? "",
        kind: it.kind ?? "",
        name: it.name ?? "",
      })),
    );
    setOrderNote(initial.orderNote ?? "");
    setCodAmount(initial.codAmount ?? 0);
    setCkSender(initial.ckSender ?? false);
    setBankName(initial.bankName ?? "");
    setBankAccountNo(initial.bankAccountNo ?? "");
    setBankAccountName(initial.bankAccountName ?? "");
    setInvoiceRequested(initial.invoiceRequested ?? false);
    setInvoiceTaxCode(initial.invoiceTaxCode ?? "");
    setInvoiceCompanyName(initial.invoiceCompanyName ?? "");
    setInvoiceEmail(initial.invoiceEmail ?? "");
    setInvoiceCompanyAddress(initial.invoiceCompanyAddress ?? "");
    const savedBuyer = toUpperName(initial.invoiceBuyerName ?? "");
    invoiceBuyerTouched.current = savedBuyer.length > 0;
    setInvoiceBuyerName(savedBuyer);
    setInvoiceBuyerIdNumber(initial.invoiceBuyerIdNumber ?? "");
    setInvoiceBuyerPhone(initial.invoiceBuyerPhone ?? "");
    setSurchargeExtra(initial.surchargeExtra ?? 0);
    setPrepaid(initial.prepaid ?? 0);
    setPayMethod(initial.payMethod ?? PAY_METHODS[0]);
    setRequestSenderTransfer(false);
    senderAutofillPhone.current = "";
    receiverAutofillPhone.current = "";
    recentReceiversFetchedPhone.current = "";
  }, [open, initial, offices]);

  useEffect(() => {
    if (!open) {
      senderAutofillPhone.current = "";
      receiverAutofillPhone.current = "";
      recentReceiversFetchedPhone.current = "";
    }
  }, [open]);

  const resetForm = () => {
    setRoute("");
    setItinerary("");
    setSenderPhone("");
    setSenderName("");
    setFromOffice(lockedFromOfficeValue);
    setHomePickup(false);
    setPickupAddr("");
    setPickupFee(0);
    setPickupKm(null);
    setPickupPin(null);
    setUseAhaPickupPrice(false);
    setAhaPickupFee(null);
    setAhaPickupGroupService("");
    setAhaDeliveryGroupService("");
    setReceiverPhone("");
    setReceiverName("");
    setToOffice("");
    setIdNumber("");
    setHomeDeliver(false);
    setDeliverAddr("");
    setDeliverDate("");
    setDeliverFee(0);
    setDeliverKm(null);
    setDeliverPin(null);
    setUseAhaDeliveryPrice(false);
    setAhaDeliveryFee(null);
    setItems([newItem()]);
    setOrderNote("");
    setCodAmount(0);
    setCkSender(false);
    setBankName("");
    setBankAccountNo("");
    setBankAccountName("");
    setInvoiceRequested(false);
    setInvoiceTaxCode("");
    setInvoiceCompanyName("");
    setInvoiceEmail("");
    setInvoiceCompanyAddress("");
    setInvoiceBuyerName("");
    invoiceBuyerTouched.current = false;
    setInvoiceBuyerIdNumber("");
    setInvoiceBuyerPhone("");
    setInvoiceTaxLinkParty("NONE");
    setSurchargeExtra(0);
    setPrepaid(0);
    setPayMethod(PAY_METHODS[0]);
    setRequestSenderTransfer(false);
    setOptDlg(null);
    senderAutofillPhone.current = "";
    receiverAutofillPhone.current = "";
    recentReceiversFetchedPhone.current = "";
    invoiceProfilePhone.current = "";
    invoiceAutoTax.current = "";
  };

  // Autofill tên + địa chỉ từ đơn gần nhất khi nhập lại SĐT khách.
  // Không phụ thuộc store.orders — SSE/poll đổi orders sẽ không gọi lại API.
  useEffect(() => {
    if (!open || mode === "edit") return;
    const phone = onlyDigits(senderPhone);
    if (phone.length < 9) {
      senderAutofillPhone.current = "";
      return;
    }
    if (senderAutofillPhone.current === phone) return;

    const apply = (prev: Order) => {
      senderAutofillPhone.current = phone;
      if (prev.senderName) setSenderName(toUpperName(prev.senderName));
      if (prev.pickupAddress) {
        setPickupAddr(prev.pickupAddress);
        setPickupPin(null);
        if (prev.homePickup) setHomePickup(true);
      }
    };

    const local = latestOrderByPhone(useStore.getState().orders, phone, "sender");
    if (local?.senderName) {
      apply(local);
      return;
    }
    if (local?.pickupAddress) {
      setPickupAddr(local.pickupAddress);
      setPickupPin(null);
      if (local.homePickup) setHomePickup(true);
    }
    if (!isApiEnabled()) {
      senderAutofillPhone.current = phone;
      return;
    }

    senderAutofillPhone.current = phone;
    let cancelled = false;
    const t = window.setTimeout(() => {
      listOrdersPage({ keyword: phone, size: 40, searchAllOffices: true, sort: "updatedAt,desc" })
        .then(({ rows }) => {
          if (cancelled || onlyDigits(senderPhone) !== phone) return;
          const prev = latestOrderByPhone(rows, phone, "sender");
          if (!prev) return;
          if (prev.senderName) setSenderName(toUpperName(prev.senderName));
          if (prev.pickupAddress) {
            setPickupAddr(prev.pickupAddress);
            setPickupPin(null);
            if (prev.homePickup) setHomePickup(true);
          }
        })
        .catch(() => undefined);
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [senderPhone, open, mode]);

  // MST chỉ lấy của người trả cước, theo hình thức thanh toán. COD không đổi người trả cước.
  const payerIsReceiver = payMethod === "Người nhận thanh toán" || payMethod === "Thu cước 1 phần";
  const invoicePayerPhone = onlyDigits(payerIsReceiver ? receiverPhone : senderPhone);
  const invoicePayerName = toUpperName(payerIsReceiver ? receiverName : senderName);
  useEffect(() => {
    if (invoiceBuyerTouched.current) return;
    setInvoiceBuyerName(invoicePayerName);
  }, [invoicePayerName]);
  const invoiceProfilePhone = useRef("");
  const invoiceAutoTax = useRef("");
  const [invoiceProfiles, setInvoiceProfiles] = useState<InvoiceBuyerProfile[]>([]);
  const clearAutoInvoice = () => {
    const autoTax = invoiceAutoTax.current;
    if (!autoTax || normalizeTaxCode(invoiceTaxCode) !== autoTax) return;
    invoiceAutoTax.current = "";
    setInvoiceRequested(false);
    setInvoiceTaxCode("");
    setInvoiceCompanyName("");
    setInvoiceCompanyAddress("");
    setInvoiceEmail("");
    setInvoiceTaxLinkParty("NONE");
  };
  const applyBuyerProfile = async (p: InvoiceBuyerProfile) => {
    invoiceAutoTax.current = normalizeTaxCode(p.taxCode ?? "");
    setInvoiceRequested(true);
    setInvoiceTaxCode(p.taxCode ?? "");
    if (p.email) setInvoiceEmail(p.email);
    const company = await resolveBuyerCompany(p);
    setInvoiceCompanyName(company.companyName);
    setInvoiceCompanyAddress(company.address);
    // MST lấy từ SĐT người trả → mặc định liên kết CRM đúng bên đó.
    setInvoiceTaxLinkParty(payerIsReceiver ? "RECEIVER" : "SENDER");
  };
  useEffect(() => {
    if (!open || mode === "edit" || !isApiEnabled()) return;
    if (invoicePayerPhone.length < 9) {
      if (invoiceProfilePhone.current === "") return;
      invoiceProfilePhone.current = "";
      setInvoiceProfiles([]);
      clearAutoInvoice();
      return;
    }
    if (invoiceProfilePhone.current === invoicePayerPhone) return;
    invoiceProfilePhone.current = invoicePayerPhone;
    let cancelled = false;
    (async () => {
      const list = await invoiceBuyerProfiles(invoicePayerPhone).catch(() => []);
      if (cancelled) return;
      setInvoiceProfiles(list);
      const autoTax = invoiceAutoTax.current;
      if (!list.length) {
        if (autoTax && normalizeTaxCode(invoiceTaxCode) === autoTax) clearAutoInvoice();
        return;
      }
      const replaceAuto = !!autoTax && normalizeTaxCode(invoiceTaxCode) === autoTax;
      if (invoiceTaxCode.trim() && !replaceAuto) {
        setInvoiceRequested(true);
        return;
      }
      await applyBuyerProfile(list[0]);
      if (cancelled) return;
      toast.message(
        list.length > 1
          ? `Người trả tiền từng xuất HĐ công ty (${list.length} MST) — đã điền MST gần nhất và tra lại; chọn MST khác hoặc bỏ tích nếu khách không lấy HĐ`
          : `Người trả tiền từng xuất HĐ công ty — đã tích Xuất hoá đơn và tra lại MST; bỏ tích nếu khách không lấy HĐ`,
      );
    })();
    return () => {
      cancelled = true;
      if (invoiceProfilePhone.current === invoicePayerPhone) invoiceProfilePhone.current = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, invoicePayerPhone]);

  const [recentReceivers, setRecentReceivers] = useState<Order[]>([]);
  useEffect(() => {
    const phone = onlyDigits(senderPhone);
    if (!open || mode === "edit" || phone.length < 9) {
      recentReceiversFetchedPhone.current = "";
      setRecentReceivers((cur) => (cur.length ? [] : cur));
      return;
    }
    const localRows = useStore.getState().orders;
    const fromLocal = recentReceiversOf(localRows, phone);
    setRecentReceivers((cur) => (sameRecentReceivers(cur, fromLocal) ? cur : fromLocal));
    if (!isApiEnabled()) return;
    // Đã lấy API cho SĐT này rồi — bỏ qua khi sync đơn làm re-render.
    if (recentReceiversFetchedPhone.current === phone) return;
    let cancelled = false;
    const t = window.setTimeout(() => {
      listOrdersPage({ keyword: phone, size: 60, searchAllOffices: true })
        .then(({ rows }) => {
          if (cancelled || onlyDigits(senderPhone) !== phone) return;
          recentReceiversFetchedPhone.current = phone;
          const next = recentReceiversOf([...rows, ...useStore.getState().orders], phone);
          setRecentReceivers((cur) => (sameRecentReceivers(cur, next) ? cur : next));
        })
        .catch(() => undefined);
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [senderPhone, open, mode]);

  const pickRecentReceiver = (o: Order) => {
    receiverAutofillPhone.current = onlyDigits(o.receiverPhone);
    setReceiverPhone(o.receiverPhone);
    setReceiverName(toUpperName(o.receiverName ?? ""));
    setDeliverAddr(o.address ?? "");
    setDeliverPin(null);
    setHomeDeliver(Boolean(o.homeDelivery));
    const toRec = findOfficeByToken(o.finalToOffice || o.toOffice, offices);
    if (toRec && !toOfficeLocked) setToOffice(officeOptionValue(toRec));
  };

  const [senderSuggestRows, setSenderSuggestRows] = useState<Order[]>([]);
  const [receiverSuggestRows, setReceiverSuggestRows] = useState<Order[]>([]);
  const [senderSuggestOn, setSenderSuggestOn] = useState(false);
  const [receiverSuggestOn, setReceiverSuggestOn] = useState(false);
  const [phoneSuggesting, setPhoneSuggesting] = useState<"sender" | "receiver" | null>(null);
  const senderSuffix = onlyDigits(senderPhone);
  const receiverSuffix = onlyDigits(receiverPhone);
  const suggestEnabled = open && mode !== "edit" && !partyLocked;

  useEffect(() => {
    if (!suggestEnabled || senderSuffix.length !== PHONE_SUFFIX_LEN) {
      setSenderSuggestRows([]);
      setPhoneSuggesting((cur) => (cur === "sender" ? null : cur));
      return;
    }
    const local = useStore.getState().orders;
    setSenderSuggestRows(local);
    if (!isApiEnabled()) return;
    let cancelled = false;
    setPhoneSuggesting("sender");
    const t = window.setTimeout(() => {
      listOrdersPage({
        phoneEndsWith: senderSuffix,
        size: 40,
        searchAllOffices: true,
        sort: "updatedAt,desc",
        cancelRequests: "include",
      })
        .then(({ rows }) => {
          if (!cancelled) setSenderSuggestRows([...rows, ...useStore.getState().orders]);
        })
        .catch(() => undefined)
        .finally(() => {
          if (!cancelled) setPhoneSuggesting((cur) => (cur === "sender" ? null : cur));
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [suggestEnabled, senderSuffix]);

  useEffect(() => {
    if (!suggestEnabled || receiverSuffix.length !== PHONE_SUFFIX_LEN) {
      setReceiverSuggestRows([]);
      setPhoneSuggesting((cur) => (cur === "receiver" ? null : cur));
      return;
    }
    const local = useStore.getState().orders;
    setReceiverSuggestRows(local);
    if (!isApiEnabled()) return;
    let cancelled = false;
    setPhoneSuggesting("receiver");
    const t = window.setTimeout(() => {
      listOrdersPage({
        phoneEndsWith: receiverSuffix,
        size: 40,
        searchAllOffices: true,
        sort: "updatedAt,desc",
        cancelRequests: "include",
      })
        .then(({ rows }) => {
          if (!cancelled) setReceiverSuggestRows([...rows, ...useStore.getState().orders]);
        })
        .catch(() => undefined)
        .finally(() => {
          if (!cancelled) setPhoneSuggesting((cur) => (cur === "receiver" ? null : cur));
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [suggestEnabled, receiverSuffix]);

  const senderSuggests = senderSuggestOn ? phoneSuggestions(senderSuggestRows, senderSuffix, "sender") : [];
  const receiverSuggests = receiverSuggestOn ? phoneSuggestions(receiverSuggestRows, receiverSuffix, "receiver") : [];

  const pickSenderSuggest = (s: PhoneSuggest) => {
    const phone = onlyDigits(s.phone);
    senderAutofillPhone.current = phone;
    setSenderPhone(phone);
    if (s.name) setSenderName(toUpperName(s.name));
    if (s.matchedRole === "sender" && s.order.pickupAddress) {
      setPickupAddr(s.order.pickupAddress);
      setPickupPin(null);
      if (s.order.homePickup) setHomePickup(true);
    }
    setSenderSuggestOn(false);
  };

  const pickReceiverSuggest = (s: PhoneSuggest) => {
    if (s.matchedRole === "receiver") {
      pickRecentReceiver(s.order);
    } else {
      const phone = onlyDigits(s.phone);
      receiverAutofillPhone.current = phone;
      setReceiverPhone(phone);
      if (s.name) setReceiverName(toUpperName(s.name));
    }
    setReceiverSuggestOn(false);
  };

  useEffect(() => {
    if (!open || mode === "edit") return;
    const phone = onlyDigits(receiverPhone);
    if (phone.length < 9) {
      receiverAutofillPhone.current = "";
      return;
    }
    if (receiverAutofillPhone.current === phone) return;

    const apply = (prev: Order) => {
      receiverAutofillPhone.current = phone;
      if (prev.receiverName) setReceiverName(toUpperName(prev.receiverName));
      if (prev.address) {
        setDeliverAddr(prev.address);
        setDeliverPin(null);
        if (prev.homeDelivery) setHomeDeliver(true);
      }
    };

    const local = latestOrderByPhone(useStore.getState().orders, phone, "receiver");
    if (local?.receiverName) {
      apply(local);
      return;
    }
    if (local?.address) {
      setDeliverAddr(local.address);
      setDeliverPin(null);
      if (local.homeDelivery) setHomeDeliver(true);
    }
    if (!isApiEnabled()) {
      receiverAutofillPhone.current = phone;
      return;
    }

    receiverAutofillPhone.current = phone;
    let cancelled = false;
    const t = window.setTimeout(() => {
      listOrdersPage({ keyword: phone, size: 40, searchAllOffices: true, sort: "updatedAt,desc" })
        .then(({ rows }) => {
          if (cancelled || onlyDigits(receiverPhone) !== phone) return;
          const prev = latestOrderByPhone(rows, phone, "receiver");
          if (!prev) return;
          if (prev.receiverName) setReceiverName(toUpperName(prev.receiverName));
          if (prev.address) {
            setDeliverAddr(prev.address);
            setDeliverPin(null);
            if (prev.homeDelivery) setHomeDeliver(true);
          }
        })
        .catch(() => undefined);
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [receiverPhone, open, mode]);

  // Create: luôn gắn VP gửi = VP tài khoản điều phối/NV (trừ admin).
  useEffect(() => {
    if (!open || initial || !lockFromOffice || !lockedFromOfficeValue) return;
    setFromOffice(lockedFromOfficeValue);
  }, [open, initial, lockFromOffice, lockedFromOfficeValue]);

  const [transitPolicy, setTransitPolicy] = useState<TransitHubPolicy>(DEFAULT_TRANSIT_POLICY);
  useEffect(() => {
    if (open) void loadTransitHubPolicy().then(setTransitPolicy);
  }, [open]);

  /**
   * Đơn tỉnh–tỉnh đi 2 chặng qua VP trung chuyển: cước = tổng 2 tuyến.
   * Đơn cũ (chưa có VP trung chuyển) sửa mà không đổi VP gửi/nhận thì giữ 1 tuyến như trước.
   */
  const transitPlan = useMemo(() => {
    const fromRec = findOfficeByToken(fromOffice, offices);
    const toRec = findOfficeByToken(toOffice, offices);
    const plan = resolveTransitPlan(fromRec, toRec, offices, transitPolicy, itineraries);
    if (!plan || mode !== "edit" || initial?.hubOffice) return plan;
    const sameEnds =
      fromRec?.code === findOfficeByToken(initial?.fromOffice, offices)?.code &&
      toRec?.code === findOfficeByToken(initial?.toOffice, offices)?.code;
    return sameEnds ? null : plan;
  }, [fromOffice, toOffice, offices, transitPolicy, itineraries, mode, initial]);

  // Suy tuyến + lộ trình từ VP gửi / VP nhận.
  useEffect(() => {
    if (!open) return;
    const fromRec = findOfficeByToken(fromOffice, offices);
    const toRec = findOfficeByToken(toOffice, offices);
    if (!fromRec || !toRec) {
      if (!initial) {
        setRoute("");
        setItinerary("");
      }
      return;
    }
    if (transitPlan) {
      setRoute(transitPlan.legs[0].route);
      setItinerary(transitPlan.legs[0].itineraryName);
      return;
    }
    const hit = resolveItineraryFromOffices(fromRec, toRec, itineraries);
    if (hit) {
      setRoute(hit.branchName);
      setItinerary(hit.itineraryName);
      return;
    }
    if (!initial) {
      setRoute("");
      setItinerary("");
    }
  }, [open, fromOffice, toOffice, offices, itineraries, initial, transitPlan]);

  const selectedItinerary = useMemo(
    () =>
      findItinerary(route, itinerary) ??
      resolveItineraryFromOffices(
        findOfficeByToken(fromOffice, offices),
        findOfficeByToken(toOffice, offices),
        itineraries,
      )?.itinerary,
    [findItinerary, route, itinerary, fromOffice, toOffice, offices, itineraries],
  );

  const pickupProvinceHint = useMemo(() => {
    const fromHint = provinceHintFromOffice(findOfficeByToken(fromOffice, offices));
    if (fromHint) return fromHint;
    return provinceHintFromItinerarySide(selectedItinerary, "from", offices);
  }, [fromOffice, selectedItinerary, offices]);

  /** Tỉnh nhận: ưu tiên VP nhận đã chọn, không thì điểm đến lộ trình. */
  const deliverProvinceHint = useMemo(() => {
    const fromToOffice = provinceHintFromOffice(findOfficeByToken(toOffice, offices));
    if (fromToOffice) return fromToOffice;
    return provinceHintFromItinerarySide(selectedItinerary, "to", offices);
  }, [toOffice, selectedItinerary, offices]);

  const fromOfficeRec = useMemo(() => findOfficeByToken(fromOffice, offices), [fromOffice, offices]);
  const toOfficeRec = useMemo(() => findOfficeByToken(toOffice, offices), [toOffice, offices]);

  useEffect(() => {
    const lat = fromOfficeRec?.latitude;
    const lng = fromOfficeRec?.longitude;
    if (lat == null || lng == null || (Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6)) {
      setAhaPickupGroups(null);
      return;
    }
    let cancelled = false;
    void listAhaGroupServices(lat, lng)
      .then((g) => {
        if (!cancelled) setAhaPickupGroups(g);
      })
      .catch(() => {
        if (!cancelled) setAhaPickupGroups(null);
      });
    return () => {
      cancelled = true;
    };
  }, [fromOfficeRec?.latitude, fromOfficeRec?.longitude]);

  useEffect(() => {
    const lat = toOfficeRec?.latitude;
    const lng = toOfficeRec?.longitude;
    if (lat == null || lng == null || (Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6)) {
      setAhaDeliveryGroups(null);
      return;
    }
    let cancelled = false;
    void listAhaGroupServices(lat, lng)
      .then((g) => {
        if (!cancelled) setAhaDeliveryGroups(g);
      })
      .catch(() => {
        if (!cancelled) setAhaDeliveryGroups(null);
      });
    return () => {
      cancelled = true;
    };
  }, [toOfficeRec?.latitude, toOfficeRec?.longitude]);

  useEffect(() => {
    if (
      ahaPickupGroups &&
      ahaPickupGroupService &&
      !ahaPickupGroups.includes(ahaPickupGroupService)
    ) {
      setAhaPickupGroupService("");
    }
  }, [ahaPickupGroups, ahaPickupGroupService]);

  useEffect(() => {
    if (
      ahaDeliveryGroups &&
      ahaDeliveryGroupService &&
      !ahaDeliveryGroups.includes(ahaDeliveryGroupService)
    ) {
      setAhaDeliveryGroupService("");
    }
  }, [ahaDeliveryGroups, ahaDeliveryGroupService]);

  const ahaPickupVehicleChoices = useMemo(
    () => filterAhaVehicleChoices(ahaPickupGroups),
    [ahaPickupGroups],
  );
  const ahaDeliveryVehicleChoices = useMemo(
    () => filterAhaVehicleChoices(ahaDeliveryGroups),
    [ahaDeliveryGroups],
  );

  const fromOfficeOptions = useMemo(() => {
    if (lockFromOffice) {
      if (staffOffice) return [officeSelectOption(staffOffice)];
      if (staffOfficeCode) {
        return [{ value: staffOfficeCode, label: staffOfficeCode, keywords: staffOfficeCode }];
      }
    }
    return allOfficeSelectOptions(offices);
  }, [lockFromOffice, staffOffice, staffOfficeCode, offices]);

  const linehaulProvinceId = parseLinehaulProvinceId(toOffice);
  const selectedLinehaul = useMemo(
    () => (linehaulProvinceId != null ? linehaulProvinces.find((p) => p.id === linehaulProvinceId) : undefined),
    [linehaulProvinceId, linehaulProvinces],
  );
  const isLinehaulDest = !!selectedLinehaul;
  /** Design: khu vực riêng → "TP Vinh, Nghệ An"; cả tỉnh → "Hà Tĩnh". */
  const linehaulProvinceLockLabel = (() => {
    if (!selectedLinehaul) return "—";
    const area = (selectedLinehaul.areaName || "").trim();
    const prov = (selectedLinehaul.provinceName || "").trim();
    const display = (selectedLinehaul.displayName || "").trim();
    if (area && prov && area !== prov) return `${area}, ${prov}`;
    if (display && prov && display !== prov && selectedLinehaul.scope === "KHU_VUC") {
      return `${display}, ${prov}`;
    }
    return display || prov || "—";
  })();

  useEffect(() => {
    if (!open) return;
    void fetchLinehaulProvinces(true)
      .then((rows) => setLinehaulProvinces(rows.filter((p) => p.canCreateOrder)))
      .catch(() => setLinehaulProvinces([]));
  }, [open]);

  useEffect(() => {
    if (!isLinehaulDest || linehaulProvinceId == null) {
      setLinehaulWards([]);
      setLinehaulWardCode("");
      setLinehaulZoneId(null);
      return;
    }
    setHomeDeliver(true);
    void fetchLinehaulProvinceWards(linehaulProvinceId)
      .then((wards) => setLinehaulWards(wards))
      .catch(() => setLinehaulWards([]));
  }, [isLinehaulDest, linehaulProvinceId]);

  const linehaulPartnerCode = selectedLinehaul?.partnerCode ?? "";
  useEffect(() => {
    if (!linehaulPartnerCode) {
      setLinehaulItems([]);
      return;
    }
    let cancelled = false;
    void fetchLinehaulItems(linehaulPartnerCode)
      .then((p) => {
        if (!cancelled) setLinehaulItems((p.items ?? []).filter((i) => i.active !== false));
      })
      .catch(() => {
        if (!cancelled) setLinehaulItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [linehaulPartnerCode]);

  /** Đơn đối tác: chỉ nhóm hàng trong bảng giá đối tác, kèm «Thùng hàng» (theo khung cân). */
  const formGroupOptions = useMemo(() => {
    if (!isLinehaulDest) return goodsGroupOptions;
    const groups = [...new Set(linehaulItems.map((i) => i.groupName.trim()).filter(Boolean))].filter(
      (g) => g !== LINEHAUL_BOX_GROUP,
    );
    return [LINEHAUL_BOX_GROUP, ...groups].map((g) => ({ value: g, label: g }));
  }, [isLinehaulDest, linehaulItems, goodsGroupOptions]);

  const prevLinehaulDestRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (!open) {
      prevLinehaulDestRef.current = null;
      return;
    }
    if (linehaulProvinces.length === 0) return;
    const prev = prevLinehaulDestRef.current;
    prevLinehaulDestRef.current = isLinehaulDest;
    if (prev == null || prev === isLinehaulDest) return;
    setItems((p) => p.map((it) => ({ ...it, group: "", kind: "", name: "" })));
  }, [open, isLinehaulDest, linehaulProvinces.length]);

  const formProductOptions = (group: string) => {
    if (!isLinehaulDest) return productNameOptions(group);
    return linehaulItems
      .filter((i) => i.groupName.trim() === group)
      .map((i) => ({ value: i.itemName.trim(), label: i.unit ? `${i.itemName} (${i.unit})` : i.itemName }));
  };

  const findLinehaulItem = (group: string, kind: string) => {
    const g = group.trim().toLocaleLowerCase("vi");
    const k = kind.trim().toLocaleLowerCase("vi");
    if (!g || !k) return undefined;
    return linehaulItems.find(
      (i) => i.groupName.trim().toLocaleLowerCase("vi") === g && i.itemName.trim().toLocaleLowerCase("vi") === k,
    );
  };

  useEffect(() => {
    if (!isLinehaulDest) return;
    const ward = linehaulWards.find((w) => w.wardCode === linehaulWardCode);
    setLinehaulZoneId(ward?.zoneId ?? null);
    const street = linehaulStreet.trim();
    const wardName = ward?.wardName?.trim() ?? "";
    const label = [street, wardName, selectedLinehaul?.provinceName].filter(Boolean).join(", ");
    setDeliverAddr(label);
  }, [isLinehaulDest, linehaulWardCode, linehaulStreet, linehaulWards, selectedLinehaul]);

  const toOfficeOptions = useMemo(() => {
    const officeOpts = allOfficeSelectOptions(offices);
    const partnerOpts = linehaulProvinces.map((p) => ({
      value: linehaulOptionValue(p.id),
      label: p.createOrderLabel,
      keywords: `${p.displayName} ${p.provinceName} đối tác ${p.partnerCode}`,
      partner: true,
      partnerLabel: `Giao qua ${p.partnerCode}`,
    }));
    return [...officeOpts, ...partnerOpts];
  }, [offices, linehaulProvinces]);

  const goodsFare = items.reduce((s, i) => s + (Number(i.fare) || 0), 0);
  const totalWeight = items.reduce((s, i) => s + (Number(i.weight) || 0), 0);
  /** Cân tra phí tận nơi: từng kiện max(thật, DxRxC/5000) rồi cộng. */
  const doorChargeKg = sumPackageChargeKg(items, totalWeight);
  const codFee = codAmount > 0 ? Number(surchargeExtra || 0) : 0;

  // Phí tận nơi = bảng /phu-phi khi có KM; chưa có KM thì chưa tính phí và không cho tạo đơn.
  // Tích «Áp giá Aha» (DH/AD): bỏ phụ phí, lấy total_price Ahamove ước tính — áp dụng cả tạo và sửa đơn.
  // Đơn đối tác: giá đã gồm GTN → deliveryFee = 0.
  const calculatedDoorFees = useMemo(() => {
    const validKm = (km: number | null) => km != null && Number.isFinite(km) && km > 0;
    const pickupReady = homePickup && validKm(pickupKm);
    const deliveryReady = homeDeliver && !isLinehaulDest && validKm(deliverKm);
    const fees = calcHomeDoorFees({
      chargeKg: doorChargeKg || 1,
      homePickup: pickupReady,
      homeDelivery: deliveryReady,
      pickupKm: pickupReady ? pickupKm : null,
      deliveryKm: deliveryReady ? deliverKm : null,
    });
    const ahaPickupOn = canAhaDoorPrice && useAhaPickupPrice && homePickup;
    const ahaDeliveryOn = canAhaDoorPrice && useAhaDeliveryPrice && homeDeliver && !isLinehaulDest;
    return {
      pickup: !pickupReady
        ? 0
        : ahaPickupOn
          ? ahaPickupFee != null && ahaPickupFee > 0
            ? ahaPickupFee
            : 0
          : fees.pickupFee,
      delivery: !deliveryReady
        ? 0
        : ahaDeliveryOn
          ? ahaDeliveryFee != null && ahaDeliveryFee > 0
            ? ahaDeliveryFee
            : 0
          : fees.deliveryFee,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    homePickup,
    homeDeliver,
    pickupKm,
    deliverKm,
    doorChargeKg,
    doorFees,
    homeDeliveryDefault,
    isLinehaulDest,
    canAhaDoorPrice,
    useAhaPickupPrice,
    useAhaDeliveryPrice,
    ahaPickupFee,
    ahaDeliveryFee,
  ]);

  const missingDoorFee = (label: "lấy" | "giao", km: number | null) =>
    km != null && Number.isFinite(km) && km > 0
      ? `Chưa tính được cước ${label} tận nơi — vui lòng kiểm tra lại địa chỉ ${label} hàng.`
      : `Chưa tính được khoảng cách ${label} tận nơi — vui lòng nhập đúng địa chỉ ${label} hàng hoặc ghim vị trí trên bản đồ.`;

  const pickupDoorError =
    homePickup && !(calculatedDoorFees.pickup > 0) ? missingDoorFee("lấy", pickupKm) : null;
  const deliveryDoorError =
    homeDeliver && !isLinehaulDest && !(calculatedDoorFees.delivery > 0)
      ? missingDoorFee("giao", deliverKm)
      : null;

  useEffect(() => {
    const ahaPickupOn = canAhaDoorPrice && useAhaPickupPrice && homePickup;
    const ahaDeliveryOn = canAhaDoorPrice && useAhaDeliveryPrice && homeDeliver && !isLinehaulDest;
    // Sửa đơn (partyLocked): chỉ cho phép đổi phí khi đang áp giá Aha.
    if (partyLocked && !ahaPickupOn && !ahaDeliveryOn) return;

    if (isLinehaulDest) {
      setDeliverFee(0);
      if (partyLocked && !(calculatedDoorFees.pickup > 0)) return;
      setPickupFee(calculatedDoorFees.pickup);
      return;
    }

    if (!partyLocked || calculatedDoorFees.pickup > 0) setPickupFee(calculatedDoorFees.pickup);
    if (!partyLocked || calculatedDoorFees.delivery > 0) setDeliverFee(calculatedDoorFees.delivery);
  }, [
    calculatedDoorFees,
    partyLocked,
    homePickup,
    homeDeliver,
    pickupKm,
    deliverKm,
    pickupAddr,
    deliverAddr,
    doorChargeKg,
    doorFees,
    homeDeliveryDefault,
    isLinehaulDest,
    canAhaDoorPrice,
    useAhaPickupPrice,
    useAhaDeliveryPrice,
    ahaPickupFee,
    ahaDeliveryFee,
  ]);

  useEffect(() => {
    if (!homePickup || !pickupAddr.trim()) setPickupKm(null);
  }, [homePickup, pickupAddr]);
  useEffect(() => {
    if (!homeDeliver || !deliverAddr.trim()) setDeliverKm(null);
  }, [homeDeliver, deliverAddr]);

  const pickupFeeVal = homePickup
    ? Number((mode === "edit" ? pickupFee : calculatedDoorFees.pickup) || 0)
    : 0;
  const deliverFeeVal = homeDeliver
    ? Number((mode === "edit" ? deliverFee : calculatedDoorFees.delivery) || 0)
    : 0;
  const declaredValue = items.reduce((s, i) => s + (Number(i.value) || 0), 0);
  // Sửa đơn không nạp lại được giá trị khai báo từng kiện, nên giữ phí khai giá đã lưu để không mất tiền.
  const declaredFee =
    declaredValue > 0 ? calcDeclaredValueFee(declaredValue) : (initial?.declaredFee ?? 0);
  const subtotal = goodsFare + pickupFeeVal + deliverFeeVal + codFee + declaredFee;
  // Giảm trên tổng cước hàng (chưa gồm phụ phí) — lấy mức lớn hơn giữa bậc và mã.
  const orderGoodsGroups = items.map(resolveGroup).filter(Boolean);
  const discountDetail = calcOrderDiscountDetail(goodsFare, promoCode, undefined, false, orderGoodsGroups);
  const discountVND = discountDetail.amount;
  const totalFare = Math.max(0, subtotal - discountVND);
  // Người gửi thanh toán: không ghi thu TM lúc tạo — còn nợ để tác vụ «Tạo QR CK» luôn dùng được
  // (checkbox chỉ bật VA + popup ngay sau lưu). Thu TM: nhập kho gửi / thu tay sau.
  const paidNow =
    payMethod === "Người gửi thanh toán"
      ? 0
      : payMethod === "Thu cước 1 phần"
        ? Math.min(totalFare, Number(prepaid) || 0)
        : 0;
  const unpaid = Math.max(0, totalFare - paidNow);
  useEffect(() => {
    if (!codAmount) {
      setSurchargeExtra(0);
      return;
    }
    const cfg = useStore.getState().surcharges?.cod;
    setSurchargeExtra(calcCodFee(codAmount, cfg));
  }, [codAmount]);

  const pricingRules = useStore((s) => s.pricingRules);
  useEffect(() => {
    if (isLinehaulDest) return;
    setItems((prev) => {
      let changed = false;
      const routes = transitPlan ? transitPlan.legs.map((l) => l.route) : [route];
      const next = prev.map((it) => {
        const line = routes.reduce(
          (sum, r) =>
            sum +
            computeGoodsLineFare({
              group: it.group,
              kind: it.kind,
              name: it.name,
              sl: it.sl,
              weight: it.weight,
              route: r,
              d: it.dai,
              r: it.rong,
              c: it.cao,
            }),
          0,
        );
        if (it.fare === line) return it;
        changed = true;
        return { ...it, fare: line };
      });
      return changed ? next : prev;
    });
  }, [route, items, pricingRules, productPricing, transitPlan, isLinehaulDest]);

  useEffect(() => {
    if (!isLinehaulDest || linehaulProvinceId == null || !linehaulWardCode) return;
    let cancelled = false;
    void (async () => {
      const settled = await Promise.allSettled(
        items.map(async (it) => {
          const item = findLinehaulItem(resolveGroup(it), it.kind ?? "");
          const q = await quoteLinehaul({
            provinceId: linehaulProvinceId,
            wardCode: linehaulWardCode,
            weightKg: Number(it.weight) || 0,
            itemId: item?.id ?? null,
          });
          // Mặt hàng: giá một đơn vị × số lượng món; thùng hàng: giá khung cân của cả kiện.
          const unit = Number(q.amount) || 0;
          const fare = item ? unit * Math.max(1, Number(it.sl) || 1) : unit;
          return { id: it.id, fare, zoneId: q.zoneId as number | null };
        }),
      );
      if (cancelled) return;
      // Kiện không báo giá được (vượt khung cân, thiếu giá vùng) về 0 — không giữ cước của cân nặng cũ.
      const quoted = settled.map((r, i) =>
        r.status === "fulfilled" ? r.value : { id: items[i]!.id, fare: 0, zoneId: null },
      );
      const failed = settled.find((r): r is PromiseRejectedResult => r.status === "rejected");
      if (failed) {
        const msg = failed.reason instanceof Error ? failed.reason.message : "Không báo giá được";
        toast.error(`Cước đối tác: ${msg}`, { id: "linehaul-quote" });
      }
      const zoneId = quoted.find((q) => q.zoneId != null)?.zoneId;
      if (zoneId != null) setLinehaulZoneId(zoneId);
      setDeliverFee(0);
      setItems((prev) => {
        let changed = false;
        const next = prev.map((it) => {
          const hit = quoted.find((q) => q.id === it.id);
          if (!hit || it.fare === hit.fare) return it;
          changed = true;
          return { ...it, fare: hit.fare };
        });
        return changed ? next : prev;
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [
    isLinehaulDest,
    linehaulProvinceId,
    linehaulWardCode,
    linehaulItems,
    items.map((i) => `${i.id}:${i.weight}:${i.sl}:${i.group}:${i.kind}`).join("|"),
  ]);

  const clear = () => {
    setSenderPhone("");
    setSenderName("");
    setReceiverPhone("");
    setReceiverName("");
    setHomePickup(false);
    setPickupAddr("");
    setPickupPin(null);
    setHomeDeliver(false);
    setDeliverAddr("");
    setDeliverPin(null);
    setDeliverDate("");
    setIdNumber("");
    setItems([newItem()]);
    setOrderNote("");
    setCodAmount(0);
    setCkSender(false);
    setBankName("");
    setBankAccountNo("");
    setBankAccountName("");
    setInvoiceRequested(false);
    setInvoiceTaxCode("");
    setInvoiceCompanyName("");
    setInvoiceEmail("");
    setInvoiceCompanyAddress("");
    setInvoiceBuyerName("");
    invoiceBuyerTouched.current = false;
    setInvoiceBuyerIdNumber("");
    setInvoiceBuyerPhone("");
    setSurchargeExtra(0);
    setPrepaid(0);
    invoiceAutoTax.current = "";

    setPickupFee(0);
    setDeliverFee(0);
  };

  /** Form có nhập liệu — khớp design-ref TaoDonHang (confirm trước khi thoát / xoá). */
  const isDirty = useMemo(() => {
    if (mode === "edit") {
      const initItems = initial?.items?.length ? initial.items : [];
      const itemsDirty =
        items.length !== Math.max(1, initItems.length) ||
        items.some((it, i) => {
          const base = initItems[i];
          if (!base) return true;
          return (
            (it.group ?? "") !== (base.group ?? "") ||
            (it.kind ?? "") !== (base.kind ?? "") ||
            (it.name ?? "") !== (base.name ?? "") ||
            Number(it.sl) !== Number(base.sl ?? 1) ||
            Number(it.weight) !== Number(base.weight ?? 0) ||
            Number(it.dai) !== Number(base.dai ?? 0) ||
            Number(it.rong) !== Number(base.rong ?? 0) ||
            Number(it.cao) !== Number(base.cao ?? 0) ||
            Number(it.value) !== Number(base.value ?? 0) ||
            (it.note ?? "") !== (base.note ?? "")
          );
        });
      return (
        senderPhone !== (initial?.senderPhone ?? "") ||
        toUpperName(senderName) !== toUpperName(initial?.senderName ?? "") ||
        receiverPhone !== (initial?.receiverPhone ?? "") ||
        toUpperName(receiverName) !== toUpperName(initial?.receiverName ?? "") ||
        idNumber !== (initial?.idNumber ?? "") ||
        homePickup !== Boolean(initial?.homePickup) ||
        homeDeliver !== Boolean(initial?.homeDeliver) ||
        pickupAddr !== (initial?.pickupAddr ?? "") ||
        deliverAddr !== (initial?.deliverAddr ?? "") ||
        deliverDate !== (initial?.deliverDate ?? "") ||
        orderNote !== (initial?.orderNote ?? "") ||
        Number(codAmount) !== Number(initial?.codAmount ?? 0) ||
        ckSender !== Boolean(initial?.ckSender) ||
        bankName !== (initial?.bankName ?? "") ||
        bankAccountNo !== (initial?.bankAccountNo ?? "") ||
        bankAccountName !== (initial?.bankAccountName ?? "") ||
        invoiceRequested !== Boolean(initial?.invoiceRequested) ||
        invoiceTaxCode !== (initial?.invoiceTaxCode ?? "") ||
        invoiceCompanyName !== (initial?.invoiceCompanyName ?? "") ||
        invoiceEmail !== (initial?.invoiceEmail ?? "") ||
        invoiceCompanyAddress !== (initial?.invoiceCompanyAddress ?? "") ||
        toUpperName(invoiceBuyerName) !== toUpperName(initial?.invoiceBuyerName ?? "") ||
        invoiceBuyerIdNumber !== (initial?.invoiceBuyerIdNumber ?? "") ||
        invoiceBuyerPhone !== (initial?.invoiceBuyerPhone ?? "") ||
        Number(surchargeExtra) !== Number(initial?.surchargeExtra ?? 0) ||
        Number(prepaid) !== Number(initial?.prepaid ?? 0) ||
        payMethod !== (initial?.payMethod ?? PAY_METHODS[0]) ||
        requestSenderTransfer ||
        itemsDirty
      );
    }
    return (
      !!senderPhone.trim() ||
      !!senderName.trim() ||
      !!receiverPhone.trim() ||
      !!receiverName.trim() ||
      !!toOffice.trim() ||
      (!lockFromOffice && !!fromOffice.trim()) ||
      homePickup ||
      homeDeliver ||
      !!pickupAddr.trim() ||
      !!deliverAddr.trim() ||
      !!deliverDate.trim() ||
      !!idNumber.trim() ||
      !!orderNote.trim() ||
      Number(codAmount) > 0 ||
      ckSender ||
      invoiceRequested ||
      requestSenderTransfer ||
      payMethod !== PAY_METHODS[0] ||
      Number(surchargeExtra) > 0 ||
      Number(prepaid) > 0 ||
      items.length > 1 ||
      items.some(
        (it) =>
          !!(it.group || it.kind || it.name || it.note) ||
          Number(it.sl) !== 1 ||
          Number(it.weight) !== 1 ||
          Number(it.dai) !== 10 ||
          Number(it.rong) !== 10 ||
          Number(it.cao) !== 10 ||
          Number(it.value) > 0,
      )
    );
  }, [
    mode,
    initial,
    senderPhone,
    senderName,
    receiverPhone,
    receiverName,
    fromOffice,
    toOffice,
    lockFromOffice,
    homePickup,
    homeDeliver,
    pickupAddr,
    deliverAddr,
    deliverDate,
    idNumber,
    orderNote,
    codAmount,
    ckSender,
    bankName,
    bankAccountNo,
    bankAccountName,
    invoiceRequested,
    invoiceTaxCode,
    invoiceCompanyName,
    invoiceEmail,
    invoiceCompanyAddress,
    invoiceBuyerName,
    invoiceBuyerIdNumber,
    invoiceBuyerPhone,
    surchargeExtra,
    prepaid,
    payMethod,
    requestSenderTransfer,
    items,
  ]);

  const addOrder = useStore((s) => s.addOrder);
  const updateOrder = useStore((s) => s.updateOrder);
  const [saving, setSaving] = useState(false);
  const [printCode, setPrintCode] = useState<string | null>(null);
  /** Sheet thành công khi tạo đơn đối tác (tag Giao qua …). */
  const [createDone, setCreateDone] = useState<null | {
    code: string;
    partnerCode: string;
    printed: boolean;
  }>(null);
  /** Đơn đang chờ nhân viên xác nhận vì VP đã vượt 1000 đơn trong ngày. */
  const [overflowAsk, setOverflowAsk] = useState<{
    payload: NewOrderPayload;
    action: "save" | "print";
    message: string;
  } | null>(null);
  /** null | exit (đóng sheet) | reset (nút Xoá) — design-ref TaoDonHang. */
  const [formAsk, setFormAsk] = useState<"exit" | "reset" | null>(null);
  /** Popup COD TK / xuất HĐ — design-ref dlgBank / dlgInv. */
  const [optDlg, setOptDlg] = useState<"bank" | "inv" | null>(null);
  const [draftBankName, setDraftBankName] = useState("");
  const [draftBankAccountNo, setDraftBankAccountNo] = useState("");
  const [draftBankAccountName, setDraftBankAccountName] = useState("");
  const [draftInvoiceTaxCode, setDraftInvoiceTaxCode] = useState("");
  const [draftInvoiceCompanyName, setDraftInvoiceCompanyName] = useState("");
  const [draftInvoiceEmail, setDraftInvoiceEmail] = useState("");
  const [draftInvoiceCompanyAddress, setDraftInvoiceCompanyAddress] = useState("");
  const [draftInvoiceBuyerName, setDraftInvoiceBuyerName] = useState("");
  const [draftInvoiceBuyerIdNumber, setDraftInvoiceBuyerIdNumber] = useState("");
  const [draftInvoiceBuyerPhone, setDraftInvoiceBuyerPhone] = useState("");
  const [draftInvoiceTaxLinkParty, setDraftInvoiceTaxLinkParty] = useState<"SENDER" | "RECEIVER" | "NONE">(
    "NONE",
  );
  const draftInvoiceBuyerTouched = useRef(false);

  const bankHas = ckSender && !!(bankName.trim() && bankAccountNo.trim() && bankAccountName.trim());
  const invHas =
    invoiceRequested &&
    !!(
      invoiceTaxCode.trim() &&
      invoiceCompanyName.trim() &&
      invoiceCompanyAddress.trim() &&
      invoiceEmail.trim() &&
      invoiceBuyerName.trim()
    );
  const bankDraftBad = !(draftBankName.trim() && draftBankAccountNo.trim() && draftBankAccountName.trim());
  const invDraftBad = ![
    draftInvoiceTaxCode,
    draftInvoiceCompanyName,
    draftInvoiceCompanyAddress,
    draftInvoiceEmail,
    draftInvoiceBuyerName,
  ].every((v) => v.trim());

  const openBankDlg = () => {
    setDraftBankName(bankName);
    setDraftBankAccountNo(bankAccountNo);
    setDraftBankAccountName(bankAccountName);
    setOptDlg("bank");
  };

  const openInvDlg = () => {
    draftInvoiceBuyerTouched.current = invoiceBuyerTouched.current;
    setDraftInvoiceTaxCode(invoiceTaxCode);
    setDraftInvoiceCompanyName(invoiceCompanyName);
    setDraftInvoiceEmail(invoiceEmail);
    setDraftInvoiceCompanyAddress(invoiceCompanyAddress);
    setDraftInvoiceBuyerName(invoiceBuyerName || invoicePayerName);
    setDraftInvoiceBuyerIdNumber(invoiceBuyerIdNumber);
    setDraftInvoiceBuyerPhone(invoiceBuyerPhone);
    setDraftInvoiceTaxLinkParty(
      invoiceTaxLinkParty !== "NONE" ? invoiceTaxLinkParty : payerIsReceiver ? "RECEIVER" : "SENDER",
    );
    setOptDlg("inv");
  };

  const toggleBankOpt = (on: boolean) => {
    if (!on) {
      setCkSender(false);
      setBankName("");
      setBankAccountNo("");
      setBankAccountName("");
      if (optDlg === "bank") setOptDlg(null);
      return;
    }
    openBankDlg();
  };

  const toggleInvOpt = (on: boolean) => {
    if (!on) {
      setInvoiceRequested(false);
      setInvoiceTaxCode("");
      setInvoiceCompanyName("");
      setInvoiceEmail("");
      setInvoiceCompanyAddress("");
      setInvoiceBuyerName("");
      invoiceBuyerTouched.current = false;
      setInvoiceBuyerIdNumber("");
      setInvoiceBuyerPhone("");
      setInvoiceTaxLinkParty("NONE");
      invoiceAutoTax.current = "";
      if (optDlg === "inv") setOptDlg(null);
      return;
    }
    openInvDlg();
  };

  const saveBankDlg = () => {
    if (bankDraftBad) return;
    setBankName(draftBankName.trim());
    setBankAccountNo(draftBankAccountNo.trim());
    setBankAccountName(draftBankAccountName.trim());
    setCkSender(true);
    setOptDlg(null);
  };

  const saveInvDlg = () => {
    if (invDraftBad) return;
    invoiceBuyerTouched.current = draftInvoiceBuyerTouched.current;
    setInvoiceTaxCode(normalizeTaxCode(draftInvoiceTaxCode));
    setInvoiceCompanyName(draftInvoiceCompanyName.trim());
    setInvoiceEmail(draftInvoiceEmail.trim());
    setInvoiceCompanyAddress(draftInvoiceCompanyAddress.trim());
    setInvoiceBuyerName(toUpperName(draftInvoiceBuyerName));
    setInvoiceBuyerIdNumber(onlyDigits(draftInvoiceBuyerIdNumber));
    setInvoiceBuyerPhone(onlyDigits(draftInvoiceBuyerPhone));
    setInvoiceTaxLinkParty(draftInvoiceTaxLinkParty);
    setInvoiceRequested(true);
    setOptDlg(null);
  };

  const applyBuyerProfileDraft = async (p: InvoiceBuyerProfile) => {
    invoiceAutoTax.current = normalizeTaxCode(p.taxCode ?? "");
    setDraftInvoiceTaxCode(p.taxCode ?? "");
    if (p.email) setDraftInvoiceEmail(p.email);
    const company = await resolveBuyerCompany(p);
    setDraftInvoiceCompanyName(company.companyName);
    setDraftInvoiceCompanyAddress(company.address);
    setDraftInvoiceTaxLinkParty(payerIsReceiver ? "RECEIVER" : "SENDER");
  };

  const requestDismiss = () => {
    if (isDirty) {
      setFormAsk("exit");
      return;
    }
    if (mode === "create") resetForm();
    onOpenChange(false);
  };

  const handleSheetOpenChange = (next: boolean) => {
    if (next) {
      onOpenChange(true);
      return;
    }
    requestDismiss();
  };

  const requestClear = () => {
    if (isDirty) {
      setFormAsk("reset");
      return;
    }
    clear();
  };

  const submit = async (action: "save" | "print") => {
    if (saving) return;
    if (!senderPhone || !receiverPhone) {
      toast.error("Vui lòng nhập SĐT người gửi và người nhận");
      return;
    }
    if (!isValidVNPhone(senderPhone) || !isValidVNPhone(receiverPhone)) {
      toast.error("SĐT không hợp lệ — cần 10 số, đầu 03/05/07/08/09");
      return;
    }
    if (SHOW_ORDER_ADDRESSES && homePickup && !pickupAddr.trim()) {
      toast.error("Vui lòng chọn địa chỉ lấy hàng tận nơi");
      return;
    }
    if (isLinehaulDest) {
      if (!linehaulWardCode) {
        toast.error("Chọn phường/xã đã phân vùng giá");
        return;
      }
      if (!linehaulStreet.trim()) {
        toast.error("Nhập số nhà / đường giao tận nhà");
        return;
      }
    } else if (SHOW_ORDER_ADDRESSES && homeDeliver && !deliverAddr.trim()) {
      toast.error("Vui lòng chọn địa chỉ giao hàng tận nơi");
      return;
    }
    if (!fromOffice || !toOffice) {
      toast.error("Vui lòng chọn VP gửi và VP nhận");
      return;
    }
    if (mode !== "edit") {
      const doorError = pickupDoorError ?? deliveryDoorError;
      if (doorError) {
        toast.error(doorError);
        return;
      }
    } else {
      if (canAhaDoorPrice && useAhaPickupPrice && pickupDoorError) {
        toast.error(pickupDoorError);
        return;
      }
      if (canAhaDoorPrice && useAhaDeliveryPrice && deliveryDoorError) {
        toast.error(deliveryDoorError);
        return;
      }
    }
    if (!isLinehaulDest && transitPlan?.missingLeg) {
      const l = transitPlan.missingLeg;
      toast.error(`Đơn trung chuyển: chưa có tuyến/lộ trình ${l.fromName} → ${l.toName}. Cấu hình lộ trình rồi tạo lại.`);
      return;
    }
    if (!isLinehaulDest && (!route || !itinerary)) {
      toast.error(
        "Không suy ra được tuyến/lộ trình từ VP gửi và VP nhận. Kiểm tra điểm lộ trình trên master văn phòng và danh mục lộ trình.",
      );
      return;
    }
    if (transitPlan) {
      const noPrice = transitPlan.legs.find((l) => !hasRoutePricing(l.route));
      if (noPrice && items.some((it) => isOtherGoodsGroup(resolveGroup(it)))) {
        toast.error(`Đơn trung chuyển: tuyến ${noPrice.route} (${noPrice.fromName} → ${noPrice.toName}) chưa có bảng giá.`);
        return;
      }
    }
    if (items.some((it) => !resolveGroup(it))) {
      toast.error("Vui lòng chọn nhóm hàng cho mỗi kiện");
      return;
    }
    if (items.some((it) => !isOtherGoodsGroup(resolveGroup(it)) && !(it.kind ?? "").trim())) {
      toast.error("Vui lòng chọn tên hàng hóa cho mỗi kiện");
      return;
    }
    if (items.some((it) => isOtherGoodsGroup(resolveGroup(it)) && !(it.name ?? "").trim())) {
      toast.error("Vui lòng nhập tên hàng hoá khi chọn nhóm Khác");
      return;
    }
    if (items.some((it) => !(Number(it.weight) >= 1))) {
      toast.error("Mỗi kiện phải có cân nặng tối thiểu 1 kg");
      return;
    }
    if (invoiceRequested) {
      if (!toUpperName(invoiceBuyerName)) {
        toast.error("Nhập tên người trên hóa đơn");
        return;
      }
      if (!invoiceTaxCode.trim() || !invoiceEmail.trim()) {
        toast.error("Vui lòng điền đủ thông tin xuất hoá đơn");
        return;
      }
      if (!invoiceCompanyName.trim() || !invoiceCompanyAddress.trim()) {
        toast.error("Chưa có tên / địa chỉ công ty — bấm Tra để lấy thông tin theo MST");
        return;
      }
      if (!isValidVietnamTaxCode(invoiceTaxCode)) {
        toast.error("Mã số thuế không hợp lệ — kiểm tra lại (MISA không nhận MST điền bừa)");
        return;
      }
      const idDigits = onlyDigits(invoiceBuyerIdNumber);
      if (idDigits && idDigits.length !== 9 && idDigits.length !== 12) {
        toast.error("CCCD/CMND phải gồm 9 hoặc 12 chữ số (hoặc để trống)");
        return;
      }
      const phoneDigits = onlyDigits(invoiceBuyerPhone);
      if (phoneDigits && (phoneDigits.length < 9 || phoneDigits.length > 11)) {
        toast.error("SĐT trên hóa đơn không hợp lệ (hoặc để trống)");
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(invoiceEmail.trim())) {
        toast.error("Email nhận hoá đơn không hợp lệ");
        return;
      }
    }
    if (mode !== "edit") {
      const codeErr = validateDiscountCodeInput(goodsFare, promoCode);
      if (codeErr) {
        toast.error(codeErr);
        return;
      }
    }
    if (mode !== "edit" && payMethod === "Thu cước 1 phần") {
      const part = Number(prepaid) || 0;
      if (part <= 0 || part >= totalFare) {
        toast.error("Thu cước 1 phần: nhập số tiền đã thu lớn hơn 0 và nhỏ hơn tổng cước");
        return;
      }
    }
    if (!offices.length) {
      toast.error("Danh sách văn phòng chưa tải xong — vui lòng đợi vài giây rồi thử lại");
      return;
    }
    const { resolveOfficeCodeStrict } = await import("@/lib/api/sync");
    const fromCode = resolveOfficeCodeStrict(fromOffice);
    const toCode = isLinehaulDest ? fromCode : resolveOfficeCodeStrict(toOffice);
    if (!fromCode) {
      toast.error(
        `Không xác định được VP gửi (“${fromOffice}”). Chọn VP trong danh sách (vd. VP Nam Định), không dùng tên tỉnh/tuyến.`,
      );
      return;
    }
    if (!toCode) {
      toast.error(
        `Không xác định được VP nhận (“${toOffice}”). Chọn VP trong danh sách hoặc tải lại trang.`,
      );
      return;
    }
    if (mode === "edit") {
      if (initial?.code) {
        const totalWeight = items.reduce((s, i) => s + (Number(i.weight) || 0), 0);
        const { packageCount } = packagesFromItems(items);
        const prev = useStore.getState().orders.find((o) => o.code === initial.code);
        const prevMeta = parseOrderNoteMeta(prev?.note);
        const nextSender = toUpperName(senderName);
        const nextReceiver = toUpperName(receiverName) || "—";
        const detailParts = [
          prev?.senderName !== nextSender
            ? `Người gửi ${prev?.senderName ?? "—"}→${nextSender}`
            : "",
          prev?.senderPhone !== senderPhone
            ? `SĐT gửi ${prev?.senderPhone ?? "—"}→${senderPhone}`
            : "",
          prev?.receiverName !== nextReceiver
            ? `Người nhận ${prev?.receiverName ?? "—"}→${nextReceiver}`
            : "",
          prev?.receiverPhone !== receiverPhone
            ? `SĐT nhận ${prev?.receiverPhone ?? "—"}→${receiverPhone}`
            : "",
          prev?.fromOffice !== fromCode || prev?.toOffice !== toCode
            ? `Tuyến ${prev?.fromOffice ?? "—"}→${prev?.toOffice ?? "—"} → ${fromCode}→${toCode}`
            : "",
          Math.abs((prev?.weightKg ?? 0) - totalWeight) > 1e-6
            ? `KL ${prev?.weightKg ?? 0}→${totalWeight}`
            : "",
          (prev?.quantity ?? 0) !== packageCount
            ? `Số kiện ${prev?.quantity ?? 0}→${packageCount}`
            : "",
          (prev?.fare ?? 0) !== totalFare ? `Cước ${prev?.fare ?? 0}→${totalFare}` : "",
          (prev?.codAmount ?? 0) !== codAmount ? `COD ${prev?.codAmount ?? 0}→${codAmount}` : "",
          !!prev?.homeDelivery !== homeDeliver
            ? `GTN ${prev?.homeDelivery ? "có" : "không"}→${homeDeliver ? "có" : "không"}`
            : "",
          !!prev?.homePickup !== homePickup
            ? `LTN ${prev?.homePickup ? "có" : "không"}→${homePickup ? "có" : "không"}`
            : "",
        ]
          .filter(Boolean)
          .join("; ")
          .slice(0, 240);
        const ok = await updateOrder(
          initial.code,
          {
            senderPhone,
            senderName: nextSender,
            receiverName: nextReceiver,
            receiverPhone,
            fromOffice: fromCode,
            toOffice: toCode,
            finalToOffice: toCode,
            note: embedWarehouseInSeqs(
              orderNoteWithPackages(orderNote, items, goodsFare, {
                packageGroups: items.map(resolveGroup),
                pickupKm: homePickup ? (pickupKm ?? prevMeta.pickupKm) : null,
                deliveryKm: homeDeliver ? (deliverKm ?? prevMeta.deliveryKm) : null,
                senderTransferRequested: prevMeta.senderTransferRequested,
              }),
              warehouseInSeqs(prev ?? { note: undefined }),
            ),
            senderIdNumber: idNumber.trim(),
            weightKg: totalWeight,
            quantity: packageCount,
            fare: totalFare,
            goodsFare,
            declaredFee,
            discountAmount: discountVND,
            discountCode: normalizeDiscountCode(promoCode) || undefined,
            codAmount: codAmount > 0 ? codAmount : 0,
            codFee: codAmount > 0 ? codFee : 0,
            pickupFee: homePickup ? Number(pickupFee) || 0 : 0,
            deliveryFee: homeDeliver ? Number(deliverFee) || 0 : 0,
            pickupAddress: homePickup ? pickupAddr || undefined : undefined,
            address: homeDeliver ? deliverAddr || undefined : undefined,
            deliveryLat: homeDeliver ? deliverPin?.lat : undefined,
            deliveryLng: homeDeliver ? deliverPin?.lng : undefined,
            homeDelivery: homeDeliver,
            homePickup,
            bankName: ckSender ? bankName || undefined : "",
            bankAccountNo: ckSender ? bankAccountNo || undefined : "",
            bankAccountName: ckSender ? bankAccountName || undefined : "",
            invoiceRequested,
            invoiceTaxCode: invoiceRequested ? normalizeTaxCode(invoiceTaxCode) : "",
            invoiceCompanyName: invoiceRequested ? invoiceCompanyName.trim() : "",
            invoiceEmail: invoiceRequested ? invoiceEmail.trim() : "",
            invoiceCompanyAddress: invoiceRequested ? invoiceCompanyAddress.trim() : "",
            invoiceBuyerName: invoiceRequested ? toUpperName(invoiceBuyerName) : "",
            invoiceBuyerIdNumber: invoiceRequested ? onlyDigits(invoiceBuyerIdNumber) || "" : "",
            invoiceBuyerPhone: invoiceRequested ? onlyDigits(invoiceBuyerPhone) || "" : "",
            invoiceTaxLinkParty:
              invoiceRequested && invoiceTaxLinkParty !== "NONE" ? invoiceTaxLinkParty : undefined,
          },
          {
            eventAction: "ORDER_EDIT",
            eventDetail: detailParts || "Sửa form tạo đơn",
          },
        );
        if (!ok) return;
      }
      toast.success(`Đã cập nhật đơn hàng${initial?.code ? ` ${initial.code}` : ""}`);
      onOpenChange(false);
      return;
    }

    const totalWeight = items.reduce((s, i) => s + (Number(i.weight) || 0), 0);
    const { packageCount, goodsLabel } = packagesFromItems(items);
    const code = genOrderCode(fromCode);
    const now = new Date().toISOString();

    await persist(
      {
        code,
        senderPhone,
        senderName: toUpperName(senderName),
        receiverName: toUpperName(receiverName) || "—",
        receiverPhone,
        fromOffice: fromCode,
        toOffice: toCode,
        finalToOffice: isLinehaulDest ? undefined : toCode,
        goodsType: goodsLabel,
        // Thu cước 1 phần: phần còn lại người nhận trả khi giao.
        // Đơn có COD vẫn giữ người trả cước; COD nhận biết qua codAmount.
        collectForm:
          payMethod === "Người nhận thanh toán" || payMethod === "Thu cước 1 phần" ? "NHAN_TRA" : "GUI_TRA",
        onCredit: payMethod === "Công nợ",
        weightKg: totalWeight,
        quantity: packageCount,
        fare: totalFare,
        goodsFare,
        declaredFee,
        discountAmount: discountVND,
        discountCode: normalizeDiscountCode(promoCode) || undefined,
        pickupFee: pickupFeeVal,
        deliveryFee: isLinehaulDest ? 0 : deliverFeeVal,
        pickupKm: homePickup && pickupKm != null ? pickupKm : undefined,
        deliveryKm: !isLinehaulDest && homeDeliver && deliverKm != null ? deliverKm : undefined,
        route: isLinehaulDest ? selectedLinehaul?.createOrderLabel || "Đối tác" : route,
        itinerary: isLinehaulDest
          ? selectedLinehaul?.partnerName || selectedLinehaul?.partnerCode || "Đối tác"
          : itinerary,
        branchCode: isLinehaulDest ? undefined : branchCodeOf(route),
        status: "CONFIRMED",
        createdAt: now,
        updatedAt: now,
        note: orderNoteWithPackages(orderNote, items, goodsFare, {
          packageGroups: items.map(resolveGroup),
          pickupKm: homePickup ? pickupKm : null,
          deliveryKm: homeDeliver ? deliverKm : null,
          senderTransferRequested: requestSenderTransfer && payMethod === "Người gửi thanh toán",
        }),
        senderIdNumber: idNumber.trim() || undefined,
        homeDelivery: isLinehaulDest ? true : homeDeliver,
        homePickup,
        // Thiếu mã (danh mục chưa tải) thì BE tự lấy theo tỉnh đối tác.
        linehaulPartnerCode: isLinehaulDest
          ? selectedLinehaul?.partnerCode?.trim().toUpperCase() || undefined
          : undefined,
        linehaulProvinceId: isLinehaulDest ? linehaulProvinceId ?? undefined : undefined,
        linehaulZoneId: isLinehaulDest ? linehaulZoneId ?? undefined : undefined,
        linehaulWardCode: isLinehaulDest ? linehaulWardCode || undefined : undefined,
        linehaulWardName: isLinehaulDest
          ? linehaulWards.find((w) => w.wardCode === linehaulWardCode)?.wardName
          : undefined,
        linehaulDestLabel: isLinehaulDest ? selectedLinehaul?.displayName : undefined,
        linehaulDestCode: isLinehaulDest
          ? (selectedLinehaul?.shortCode || "").trim().toUpperCase() || undefined
          : undefined,
        paidAmount: paidNow,
        pickupAddress: homePickup ? pickupAddr || undefined : undefined,
        address: homeDeliver ? deliverAddr || undefined : undefined,
        deliveryLat: homeDeliver ? deliverPin?.lat : undefined,
        deliveryLng: homeDeliver ? deliverPin?.lng : undefined,
        codAmount: codAmount > 0 ? codAmount : 0,
        codFee: codAmount > 0 ? codFee : 0,
        bankName: ckSender ? bankName || undefined : undefined,
        bankAccountNo: ckSender ? bankAccountNo || undefined : undefined,
        bankAccountName: ckSender ? bankAccountName || undefined : undefined,
        invoiceRequested,
        invoiceTaxCode: invoiceRequested ? normalizeTaxCode(invoiceTaxCode) : undefined,
        invoiceCompanyName: invoiceRequested ? invoiceCompanyName.trim() : undefined,
        invoiceEmail: invoiceRequested ? invoiceEmail.trim() : undefined,
        invoiceCompanyAddress: invoiceRequested ? invoiceCompanyAddress.trim() : undefined,
        invoiceBuyerName: invoiceRequested ? toUpperName(invoiceBuyerName) : undefined,
        invoiceBuyerIdNumber: invoiceRequested ? onlyDigits(invoiceBuyerIdNumber) || undefined : undefined,
        invoiceBuyerPhone: invoiceRequested ? onlyDigits(invoiceBuyerPhone) || undefined : undefined,
        invoiceTaxLinkParty:
          invoiceRequested && invoiceTaxLinkParty !== "NONE" ? invoiceTaxLinkParty : undefined,
      },
      action,
    );
  };

  /** Lưu đơn lên BE; VP vượt 1000 đơn/ngày thì hỏi lại rồi gọi chính hàm này với cờ xác nhận. */
  const persist = async (
    payload: NewOrderPayload,
    action: "save" | "print",
    confirmDailyOverflow?: boolean,
  ) => {
    setSaving(true);
    try {
      const wantTransfer = requestSenderTransfer && payMethod === "Người gửi thanh toán";
      const result = await addOrder(payload, {
        ...(confirmDailyOverflow ? { confirmDailyOverflow: true } : {}),
        ...(wantTransfer ? { requestSenderTransfer: true } : {}),
      });

      if (!result.ok) {
        if (result.needsDailyOverflowConfirm) {
          setOverflowAsk({ payload, action, message: result.error });
          return;
        }
        toast.error(result.error);
        return;
      }

      const savedCode = result.code;
      const partnerCode = (payload.linehaulPartnerCode || "").trim().toUpperCase();
      if (result.warning) {
        toast.warning(result.warning, { duration: 15000 });
      }
      if (action === "print") {
        setPrintCode(savedCode);
      }
      if (wantTransfer) {
        setTransferQr({ code: savedCode, collect: result.collect ?? null });
      }
      if (partnerCode) {
        setCreateDone({ code: savedCode, partnerCode, printed: action === "print" });
      } else if (action === "print") {
        toast.success(`Đã lưu đơn ${savedCode} — mở in tem`);
      } else {
        toast.success(`Đã lưu đơn ${savedCode}`);
      }
      resetForm();
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  const updateItem = (id: string, patch: Partial<Item>) =>
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));

  const duplicateItem = (id: string) =>
    setItems((prev) => {
      const idx = prev.findIndex((it) => it.id === id);
      if (idx < 0) return prev;
      const copy = { ...prev[idx], id: Math.random().toString(36).slice(2, 9) };
      return [...prev.slice(0, idx + 1), copy, ...prev.slice(idx + 1)];
    });

  const sheetTitle =
    mode === "edit"
      ? `Sửa đơn hàng${initial?.code ? ` · ${initial.code}` : ""}`
      : "Tạo đơn hàng";

  return (
    <>
      <M3Sheet open={open} onOpenChange={handleSheetOpenChange} variant="order-sheet" alignTop>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
          <M3SheetTitle
            className="page-title"
            id="o-title"
            style={{ fontSize: 24, lineHeight: "32px", margin: 0 }}
          >
            {sheetTitle}
          </M3SheetTitle>
          <M3SheetClose />
        </div>

          <div className="order-layout">
            <div className="stack" style={{ minWidth: 0 }}>
              {(route || itinerary) && (
                <p className="lab muted" style={{ margin: 0 }}>
                  Tuyến / lộ trình (tự suy từ VP):{" "}
                  <span style={{ fontWeight: 500, color: "var(--on-surface)" }}>
                    {[route, itinerary].filter(Boolean).join(" · ") || "—"}
                  </span>
                </p>
              )}

              <div className="party-grid">
              {/* Sender section */}
              <Section title="Người gửi" msIcon="person">
                {partyLocked && (
                  <p className="mb-3 text-xs text-muted-foreground">
                    {senderLocked
                      ? "Sửa đơn không đổi được thông tin người gửi / người nhận"
                      : "Admin / Điều phối sửa được tên, SĐT và địa chỉ người gửi ở mọi trạng thái. Người nhận không đổi ở form này"}
                    {canEditToOffice ? " — được sửa VP nhận khi đơn đang nhập kho gửi." : "."}
                  </p>
                )}
                <div className="stack">
                  <F label="SĐT người gửi *">
                    <div className="relative" style={{ width: "100%" }}>
                      <PhoneInput
                        placeholder="Nhập SĐT hoặc 5 số đầu/cuối"
                        value={senderPhone}
                        readOnly={senderLocked}
                        quietUntilComplete
                        className={senderLockedClass}
                        onChange={setSenderPhone}
                        onFocus={() => setSenderSuggestOn(true)}
                        onBlur={() => setSenderSuggestOn(false)}
                      />
                      {senderSuggestOn && senderSuffix.length === PHONE_SUFFIX_LEN ? (
                        <PhoneSuggestMenu
                          loading={phoneSuggesting === "sender" && senderSuggests.length === 0}
                          items={senderSuggests}
                          onPick={pickSenderSuggest}
                        />
                      ) : null}
                    </div>
                  </F>
                  <F label="Tên người gửi">
                    <NameInput
                      placeholder="Tên người gửi"
                      value={senderName}
                      readOnly={senderLocked}
                      className={senderLockedClass}
                      onChange={setSenderName}
                    />
                  </F>
                  <F label="VP gửi *" boxed={false}>
                    {lockFromOffice || partyLocked ? (
                      <div className="box input-box ro-box">
                        <span className="ms" aria-hidden="true" style={{ fontSize: 18, color: "var(--on-surface-variant)" }}>
                          lock
                        </span>
                        <span>
                          {fromOfficeOptions.find((o) => o.value === fromOffice)?.label ||
                            (() => {
                              const rec = findOfficeByToken(fromOffice, offices);
                              return rec ? officeSelectLabel(rec) : fromOffice || "—";
                            })()}
                        </span>
                      </div>
                    ) : (
                      <SearchableSelect
                        value={fromOffice}
                        onValueChange={(v) => {
                          if (lockFromOffice || partyLocked) return;
                          setFromOffice(v);
                        }}
                        placeholder="Chọn VP gửi"
                        emptyText="Không có văn phòng"
                        disabled={lockFromOffice || partyLocked}
                        options={fromOfficeOptions}
                      />
                    )}
                  </F>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
                  <label className="toggle">
                    <input
                      className="switch"
                      type="checkbox"
                      checked={homePickup}
                      disabled={partyLocked}
                      onChange={(e) => {
                        const on = e.target.checked;
                        setHomePickup(on);
                        if (!on) {
                          setUseAhaPickupPrice(false);
                          setAhaPickupFee(null);
                        }
                      }}
                    />
                    <span>Lấy tận nơi</span>
                  </label>
                  {canAhaDoorPrice && homePickup ? (
                    <label
                      className="toggle"
                      title={
                        !ahaBikeOk
                          ? `Kiện vượt xe máy (max ${AHA_BIKE_MAX_KG} kg) — Aha tự ước VAN/TRUCK`
                          : "Bỏ phụ phí LTN — dùng phí Ahamove ước tính (có cân/kiện + BULKY)"
                      }
                    >
                      <input
                        className="switch"
                        type="checkbox"
                        checked={useAhaPickupPrice}
                        onChange={(e) => setUseAhaPickupPrice(e.target.checked)}
                      />
                      <span>Áp giá Aha{!ahaBikeOk ? " (xe lớn)" : ""}</span>
                    </label>
                  ) : null}
                </div>
                {homePickup ? (
                  <div className="stack door-box">
                    {SHOW_ORDER_ADDRESSES ? (
                      <AddressPicker
                        label="Địa chỉ lấy hàng"
                        required
                        value={pickupAddr}
                        onChange={(value) => {
                          if (value.trim() !== pickupAddr.trim()) {
                            setPickupKm(null);
                            setAhaPickupFee(null);
                          }
                          setPickupAddr(value);
                        }}
                        onPinChange={setPickupPin}
                        allowMapLink
                        preferredProvince={pickupProvinceHint}
                        disabled={senderLocked}
                      />
                    ) : null}
                    {useAhaPickupPrice ? (
                      <div className="stack" style={{ gap: 6 }}>
                        <span className="lab muted" style={{ fontSize: 12 }}>
                          Loại xe Aha (ước tính)
                          {ahaPickupGroups != null && ahaPickupGroups.length === 0
                            ? " — khu vực chưa có dịch vụ Aha"
                            : ""}
                        </span>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                          {ahaPickupVehicleChoices.map((c) => (
                            <button
                              key={c.id || "auto"}
                              type="button"
                              className={`btn tonal${ahaPickupGroupService === c.id ? " on" : ""}`}
                              style={{ height: 32, fontSize: 12, padding: "0 10px" }}
                              title={c.size}
                              onClick={() => setAhaPickupGroupService(c.id)}
                            >
                              {c.title}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}
                    <HomeDeliveryMap
                      enabled
                      strict
                      address={pickupAddr}
                      fixedPin={pickupPin}
                      label="lấy tận nơi"
                      officeLat={fromOfficeRec?.latitude ?? null}
                      officeLng={fromOfficeRec?.longitude ?? null}
                      officeAddress={fromOfficeRec?.address}
                      onKmChange={setPickupKm}
                      onFeeChange={setAhaPickupFee}
                      showFee={useAhaPickupPrice}
                      packages={ahaEstimatePackages}
                      groupService={useAhaPickupPrice ? ahaPickupGroupService || undefined : undefined}
                    />
                  </div>
                ) : null}
              </Section>

              {/* Receiver section */}
              <Section
                title="Người nhận"
                msIcon="person_pin_circle"
                titleExtra={
                  isLinehaulDest ? (
                    <LinehaulPartnerTag
                      code={selectedLinehaul?.partnerCode}
                      title={selectedLinehaul?.partnerName || undefined}
                      className="ml-auto"
                    />
                  ) : null
                }
              >
                <div className="stack">
                  <F label="SĐT người nhận *">
                    <div className="relative" style={{ width: "100%" }}>
                      <PhoneInput
                        placeholder="Nhập SĐT"
                        value={receiverPhone}
                        readOnly={partyLocked}
                        quietUntilComplete
                        className={lockedInputClass}
                        onChange={setReceiverPhone}
                        onFocus={() => setReceiverSuggestOn(true)}
                        onBlur={() => setReceiverSuggestOn(false)}
                      />
                      {receiverSuggestOn && receiverSuffix.length === PHONE_SUFFIX_LEN ? (
                        <PhoneSuggestMenu
                          loading={phoneSuggesting === "receiver" && receiverSuggests.length === 0}
                          items={receiverSuggests}
                          onPick={pickReceiverSuggest}
                        />
                      ) : null}
                    </div>
                  </F>
                  <F label="Tên người nhận">
                    <NameInput
                      placeholder="Tên người nhận"
                      value={receiverName}
                      readOnly={partyLocked}
                      className={lockedInputClass}
                      onChange={setReceiverName}
                    />
                  </F>
                  <F label="VP / tỉnh nhận *" boxed={false}>
                    <SearchableSelect
                      value={toOffice}
                      onValueChange={(v) => {
                        setToOffice(v);
                        if (parseLinehaulProvinceId(v) != null) {
                          setHomeDeliver(true);
                          setLinehaulWardCode("");
                          setLinehaulStreet("");
                        }
                      }}
                      placeholder="Gõ tên VP hoặc tỉnh"
                      emptyText="Không tìm thấy VP hoặc tỉnh"
                      disabled={toOfficeLocked}
                      options={toOfficeOptions}
                    />
                  </F>
                  <F label="CMND/Passport">
                    <Input
                      placeholder="Nhập số giấy tờ"
                      value={idNumber}
                      readOnly={partyLocked}
                      className={lockedInputClass}
                      onChange={(e) => setIdNumber(e.target.value)}
                    />
                  </F>
                  {isLinehaulDest ? (
                    <>
                      <div className="field cfg-field">
                        <span className="l">Tỉnh/Thành</span>
                        <div className="box input-box ro-box">
                          <span
                            className="ms"
                            aria-hidden="true"
                            style={{ fontSize: 18, color: "var(--on-surface-variant)" }}
                          >
                            lock
                          </span>
                          <span>{linehaulProvinceLockLabel}</span>
                        </div>
                      </div>
                      <label className="field cfg-field">
                        <span className="l">Phường/Xã *</span>
                        <span className="box input-box sel-box">
                          <select
                            aria-label="Phường/Xã"
                            value={linehaulWardCode}
                            onChange={(e) => setLinehaulWardCode(e.target.value)}
                          >
                            <option value="">Chọn phường/xã</option>
                            {linehaulWards.map((w) => (
                              <option key={w.wardCode} value={w.wardCode}>
                                {w.wardName}
                              </option>
                            ))}
                          </select>
                          <span className="ms" aria-hidden="true">
                            expand_more
                          </span>
                        </span>
                      </label>
                      <F label="Số nhà, tên đường *">
                        <Input
                          placeholder="Ví dụ: Số 12 đường Lê Lợi"
                          value={linehaulStreet}
                          onChange={(e) => setLinehaulStreet(e.target.value)}
                        />
                      </F>
                    </>
                  ) : null}
                </div>
                {!partyLocked && recentReceivers.length > 0 ? (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                    <span className="lab muted">Người nhận gần đây:</span>
                    {recentReceivers.map((o) => {
                      const active = onlyDigits(o.receiverPhone) === onlyDigits(receiverPhone);
                      const toName = findOfficeByToken(o.finalToOffice || o.toOffice, offices)?.name;
                      return (
                        <button
                          key={onlyDigits(o.receiverPhone)}
                          type="button"
                          onClick={() => pickRecentReceiver(o)}
                          title={[o.address, toName].filter(Boolean).join(" · ") || undefined}
                          className={cn("pill sm", active && "on")}
                        >
                          {toUpperName(o.receiverName ?? "") || "Không tên"} · {o.receiverPhone}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
                {!isLinehaulDest ? (
                  <>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
                      <label className="toggle">
                        <input
                          className="switch"
                          type="checkbox"
                          checked={homeDeliver}
                          disabled={partyLocked}
                          onChange={(e) => {
                            const on = e.target.checked;
                            setHomeDeliver(on);
                            if (!on) {
                              setUseAhaDeliveryPrice(false);
                              setAhaDeliveryFee(null);
                            }
                          }}
                        />
                        <span>Giao tận nơi</span>
                      </label>
                      {canAhaDoorPrice && homeDeliver ? (
                        <label
                          className="toggle"
                          title={
                            !ahaBikeOk
                              ? `Kiện vượt xe máy (max ${AHA_BIKE_MAX_KG} kg) — Aha tự ước VAN/TRUCK`
                              : "Bỏ phụ phí GTN — dùng phí Ahamove ước tính (có cân/kiện + BULKY)"
                          }
                        >
                          <input
                            className="switch"
                            type="checkbox"
                            checked={useAhaDeliveryPrice}
                            onChange={(e) => setUseAhaDeliveryPrice(e.target.checked)}
                          />
                          <span>Áp giá Aha{!ahaBikeOk ? " (xe lớn)" : ""}</span>
                        </label>
                      ) : null}
                    </div>
                    {homeDeliver ? (
                      <div className="stack door-box">
                        {SHOW_ORDER_ADDRESSES ? (
                          <AddressPicker
                            label="Địa chỉ giao hàng"
                            required
                            value={deliverAddr}
                            onChange={(value) => {
                              if (value.trim() !== deliverAddr.trim()) {
                                setDeliverKm(null);
                                setAhaDeliveryFee(null);
                              }
                              setDeliverAddr(value);
                            }}
                            onPinChange={setDeliverPin}
                            allowMapLink
                            preferredProvince={deliverProvinceHint}
                            disabled={partyLocked}
                          />
                        ) : null}
                        {useAhaDeliveryPrice ? (
                          <div className="stack" style={{ gap: 6 }}>
                            <span className="lab muted" style={{ fontSize: 12 }}>
                              Loại xe Aha (ước tính)
                              {ahaDeliveryGroups != null && ahaDeliveryGroups.length === 0
                                ? " — khu vực chưa có dịch vụ Aha"
                                : ""}
                            </span>
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                              {ahaDeliveryVehicleChoices.map((c) => (
                                <button
                                  key={c.id || "auto"}
                                  type="button"
                                  className={`btn tonal${ahaDeliveryGroupService === c.id ? " on" : ""}`}
                                  style={{ height: 32, fontSize: 12, padding: "0 10px" }}
                                  title={c.size}
                                  onClick={() => setAhaDeliveryGroupService(c.id)}
                                >
                                  {c.title}
                                </button>
                              ))}
                            </div>
                          </div>
                        ) : null}
                        <HomeDeliveryMap
                          enabled
                          strict
                          address={deliverAddr}
                          fixedPin={deliverPin}
                          label="giao tận nơi"
                          officeLat={toOfficeRec?.latitude ?? null}
                          officeLng={toOfficeRec?.longitude ?? null}
                          officeAddress={toOfficeRec?.address}
                          onKmChange={setDeliverKm}
                          onFeeChange={setAhaDeliveryFee}
                          showFee={useAhaDeliveryPrice}
                          packages={ahaEstimatePackages}
                          groupService={
                            useAhaDeliveryPrice ? ahaDeliveryGroupService || undefined : undefined
                          }
                        />
                      </div>
                    ) : null}
                    <TransitHubNotice fromOffice={fromOffice} toOffice={toOffice} offices={offices} />
                  </>
                ) : null}
              </Section>
              </div>

              {/* Items — design `.pack` / `.pack-grid` */}
              <Section
                title={`Danh sách hàng hoá (${items.length} kiện)`}
                msIcon="inventory_2"
                action={
                  <button
                    type="button"
                    className="btn tonal"
                    style={{ height: 36 }}
                    onClick={() => setItems((p) => [...p, newItem()])}
                  >
                    <span className="ms" aria-hidden="true">
                      add
                    </span>
                    Thêm kiện
                  </button>
                }
              >
                <div className="stack">
                  {items.map((it, idx) => {
                    const group = resolveGroup(it);
                    const isOther = isOtherGoodsGroup(group);
                    const showProduct =
                      Boolean(group) && !isOther && !(isLinehaulDest && group === LINEHAUL_BOX_GROUP);
                    return (
                      <div key={it.id} className="pack">
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                          <div className="title-small" style={{ fontWeight: 600 }}>
                            Kiện {idx + 1}
                          </div>
                          <div className="act">
                            <button type="button" className="text-act" onClick={() => duplicateItem(it.id)}>
                              Nhân bản
                            </button>
                            <button
                              type="button"
                              className="no"
                              aria-label={`Xoá kiện ${idx + 1}`}
                              title="Xoá kiện"
                              disabled={items.length <= 1}
                              onClick={() => setItems((p) => p.filter((x) => x.id !== it.id))}
                            >
                              <span className="ms" aria-hidden="true">
                                delete
                              </span>
                            </button>
                          </div>
                        </div>
                        <div className="pack-grid">
                          <F label="Nhóm hàng *" boxed={false} labelClassName="pack-wide">
                            <SearchableSelect
                              value={group}
                              onValueChange={(v) =>
                                updateItem(it.id, {
                                  group: v,
                                  kind: isOtherGoodsGroup(v) ? OTHER_GOODS : "",
                                  name: "",
                                })
                              }
                              placeholder="Chọn nhóm hàng"
                              options={formGroupOptions}
                            />
                          </F>
                          {showProduct ? (
                            <F label="Tên hàng hoá" boxed={false} labelClassName="pack-wide">
                              <SearchableSelect
                                value={it.kind}
                                onValueChange={(v) => updateItem(it.id, { kind: v, name: "" })}
                                placeholder="Chọn tên hàng hóa"
                                options={formProductOptions(group)}
                              />
                            </F>
                          ) : null}
                          {isOther ? (
                            <F label="Nhập tên hàng hoá *" labelClassName="pack-wide">
                              <Input
                                placeholder="Nhập tên hàng hóa"
                                value={it.name}
                                onChange={(e) =>
                                  updateItem(it.id, { name: e.target.value, kind: OTHER_GOODS })
                                }
                                required
                              />
                            </F>
                          ) : null}
                          <F label="Cân nặng (kg) *">
                            <NumberInput
                              decimal
                              min={1}
                              placeholder="0"
                              value={it.weight}
                              onChange={(weight) => updateItem(it.id, { weight })}
                            />
                          </F>
                          <F label="Số lượng món">
                            <NumberInput value={it.sl} onChange={(sl) => updateItem(it.id, { sl })} />
                          </F>
                          <F label="Giá trị hàng (VNĐ)">
                            <MoneyInput value={it.value} onChange={(value) => updateItem(it.id, { value })} />
                          </F>
                          <F label="Cước hàng (VNĐ)" boxed={false}>
                            <div className="box input-box ro-box">
                              <span className={it.fare ? undefined : "muted"}>
                                {it.fare ? formatVND(it.fare) : "—"}
                              </span>
                            </div>
                          </F>
                          <F label="Dài (cm)">
                            <NumberInput
                              placeholder="10"
                              value={it.dai}
                              onChange={(dai) => updateItem(it.id, { dai })}
                            />
                          </F>
                          <F label="Rộng (cm)">
                            <NumberInput
                              placeholder="10"
                              value={it.rong}
                              onChange={(rong) => updateItem(it.id, { rong })}
                            />
                          </F>
                          <F label="Cao (cm)">
                            <NumberInput
                              placeholder="10"
                              value={it.cao}
                              onChange={(cao) => updateItem(it.id, { cao })}
                            />
                          </F>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Section>
            </div>

            <aside className="order-box stack order-side">
              {/* Payment section */}
              <Section title="Thanh toán và ghi chú" msIcon="payments" bare>
                <div className="stack">
                  {/* LEFT: Payment details */}
                  <div className="space-y-3">
                    <div className="stack">
                      <F label="Hình thức thanh toán" boxed={false}>
                        <SearchableSelect
                          value={payMethod}
                          onValueChange={(v) => {
                            setPayMethod(v);
                            if (v !== "Người gửi thanh toán") setRequestSenderTransfer(false);
                          }}
                          options={PAY_METHODS.map((m) => ({
                            value: m,
                            label: m,
                          }))}
                        />
                      </F>
                      {payMethod === "Thu cước 1 phần" && (
                        <F label="Người gửi trả trước">
                          <MoneyInput value={prepaid} onChange={setPrepaid} />
                        </F>
                      )}
                      <F label="Thu hộ (COD)">
                        <MoneyInput value={codAmount} onChange={setCodAmount} />
                      </F>
                      <F label="Mã giảm giá">
                        <Input
                          value={promoCode}
                          placeholder="Nhập mã (nếu có)"
                          className="font-mono uppercase"
                          disabled={mode === "edit"}
                          onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                        />
                      </F>
                      <div className="side-two">
                        <F label="Phí thu hộ COD">
                          <MoneyInput
                            value={surchargeExtra}
                            onChange={setSurchargeExtra}
                            disabled={!codAmount}
                            placeholder={!codAmount ? "Nhập Thu hộ COD trước" : ""}
                          />
                        </F>
                        <F label="Giảm giá (hệ thống)" boxed={false}>
                          <div
                            className="box input-box"
                            style={{ background: "var(--low)", borderColor: "transparent", paddingLeft: 0 }}
                          >
                            <span className="muted">
                              {discountVND
                                ? `−${formatVND(discountVND)}${
                                    discountDetail.label?.includes("%")
                                      ? ` (${discountDetail.label.replace(/^KM cước |^Mã \S+ /, "")})`
                                      : discountDetail.label
                                        ? ` · ${discountDetail.label}`
                                        : ""
                                  }`
                                : "—"}
                            </span>
                          </div>
                        </F>
                      </div>
                    </div>

                    <div className="opt-item">
                      <label className="lab opt-check">
                        <input
                          className="check"
                          type="checkbox"
                          checked={ckSender || optDlg === "bank"}
                          onChange={(e) => toggleBankOpt(e.target.checked)}
                        />
                        <span className="ms opt-ic" aria-hidden="true">
                          account_balance
                        </span>
                        Nhận tiền COD qua tài khoản
                      </label>
                      {bankHas ? (
                        <div className="opt-sum">
                          <div style={{ minWidth: 0 }}>
                            <div className="opt-sum-a">
                              {bankName} · {bankAccountNo}
                            </div>
                            <div className="opt-sum-b">{bankAccountName}</div>
                          </div>
                          <button type="button" className="text-act" onClick={openBankDlg}>
                            Sửa
                          </button>
                        </div>
                      ) : null}
                    </div>

                    <div className="opt-item">
                      <label className="lab opt-check">
                        <input
                          className="check"
                          type="checkbox"
                          checked={invoiceRequested || optDlg === "inv"}
                          onChange={(e) => toggleInvOpt(e.target.checked)}
                        />
                        <span className="ms opt-ic" aria-hidden="true">
                          receipt_long
                        </span>
                        Xuất hoá đơn
                      </label>
                      {invHas ? (
                        <div className="opt-sum">
                          <div style={{ minWidth: 0 }}>
                            <div className="opt-sum-a">{invoiceCompanyName}</div>
                            <div className="opt-sum-b">
                              MST {normalizeTaxCode(invoiceTaxCode)} · {invoiceEmail}
                              {invoiceTaxLinkParty === "SENDER"
                                ? " · CRM: người gửi"
                                : invoiceTaxLinkParty === "RECEIVER"
                                  ? " · CRM: người nhận"
                                  : " · không lưu CRM"}
                            </div>
                          </div>
                          <button type="button" className="text-act" onClick={openInvDlg}>
                            Sửa
                          </button>
                        </div>
                      ) : invoiceRequested ? (
                        <div className="opt-sum">
                          <div style={{ minWidth: 0 }}>
                            <div className="opt-sum-a">Thiếu thông tin hoá đơn</div>
                            <div className="opt-sum-b">Bấm Sửa để bổ sung trước khi tạo đơn</div>
                          </div>
                          <button type="button" className="text-act" onClick={openInvDlg}>
                            Sửa
                          </button>
                        </div>
                      ) : null}
                    </div>

                    <F label="Ghi chú đơn hàng" boxed={false}>
                      <span className="box input-box">
                        <input
                          placeholder="Nhập ghi chú"
                          value={orderNote}
                          onChange={(e) => setOrderNote(e.target.value)}
                        />
                      </span>
                    </F>
                  </div>

                  {/* design: .side-foot > .total-box + actions (không dùng Tailwind summary) */}
                  <div className="side-foot stack">
                    <div className="total-box num">
                      <div className="fee-lines lab">
                        <FeeLine label="Cước hàng" value={goodsFare} />
                        <FeeLine
                          label={
                            canAhaDoorPrice && useAhaPickupPrice && homePickup
                              ? "Cước lấy tận nơi (giá Aha)"
                              : "Cước lấy hàng tận nơi"
                          }
                          value={pickupFeeVal}
                        />
                        <FeeLine
                          label={
                            canAhaDoorPrice && useAhaDeliveryPrice && homeDeliver
                              ? "Cước giao tận nơi (giá Aha)"
                              : "Cước giao hàng tận nơi"
                          }
                          value={deliverFeeVal}
                        />
                        <FeeLine label="Phí thu hộ COD" value={codFee} />
                        <FeeLine label="Phí khai báo giá trị" value={declaredFee} />
                        {discountVND ? (
                          <FeeLine
                            label={discountDetail.label ? `Giảm giá · ${discountDetail.label}` : "Giảm giá"}
                            value={-discountVND}
                            always
                          />
                        ) : null}
                        <FeeLine label="Đã thu" value={paidNow} />
                      </div>
                      {mode !== "edit" && (pickupDoorError || deliveryDoorError) ? (
                        <div role="alert" className="lab text-destructive" style={{ marginTop: 8 }}>
                          {pickupDoorError ? <div>{pickupDoorError}</div> : null}
                          {deliveryDoorError ? <div>{deliveryDoorError}</div> : null}
                        </div>
                      ) : null}
                      <div className="fee-sep" aria-hidden="true" />
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                        <span className="lab">Tổng phải thu</span>
                        <span className="kpi-val" style={{ fontSize: 24 }}>
                          {formatVND(unpaid)}
                        </span>
                      </div>
                    </div>
                    {mode !== "edit" && payMethod === "Người gửi thanh toán" ? (
                      <label className="lab" style={{ display: "inline-flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                        <input
                          className="check"
                          type="checkbox"
                          checked={requestSenderTransfer}
                          onChange={(e) => setRequestSenderTransfer(e.target.checked)}
                        />
                        Khách có nhu cầu chuyển khoản
                      </label>
                    ) : null}
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "flex-end" }}>
                      {mode === "edit" ? (
                        <>
                          <button type="button" className="btn ghost" onClick={requestDismiss} disabled={saving}>
                            Hủy
                          </button>
                          <button type="button" className="btn" onClick={() => void submit("save")} disabled={saving}>
                            {saving ? "Đang lưu…" : "Lưu thay đổi"}
                          </button>
                        </>
                      ) : (
                        <>
                          <button type="button" className="btn ghost" onClick={requestClear} disabled={saving}>
                            Xoá
                          </button>
                          <button type="button" className="btn tonal" onClick={() => void submit("save")} disabled={saving || !!pickupDoorError || !!deliveryDoorError}>
                            {saving ? "Đang lưu…" : "Tạo đơn"}
                          </button>
                          <button type="button" className="btn" onClick={() => void submit("print")} disabled={saving || !!pickupDoorError || !!deliveryDoorError}>
                            {saving ? "Đang lưu…" : "Tạo và in"}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </Section>
            </aside>
          </div>
      </M3Sheet>

      <PrintLabelDialog
        code={printCode}
        batchPackages
        autoPrint
        open={!!printCode}
        onOpenChange={(v) => {
          if (!v) setPrintCode(null);
        }}
      />

      <OrderTransferQrDialog
        open={!!transferQr}
        orderCode={transferQr?.code ?? null}
        initial={transferQr?.collect}
        onOpenChange={(v) => {
          if (!v) setTransferQr(null);
        }}
      />

      <M3Sheet
        open={!!createDone}
        onOpenChange={(v) => {
          if (!v) setCreateDone(null);
        }}
        variant="confirm"
        className="done-sheet"
      >
        <div className="done-head">
          <span className="done-ic ms" aria-hidden="true">
            check_circle
          </span>
          <div>
            <M3SheetTitle>Tạo đơn thành công</M3SheetTitle>
            <div className="lab muted num">Mã đơn {createDone?.code}</div>
          </div>
        </div>
        {createDone?.printed ? (
          <p className="lab muted" style={{ margin: 0 }}>
            Đã mở hộp thoại in tem.
          </p>
        ) : null}
        {createDone?.partnerCode ? (
          <div className="sync-box ok" role="status">
            <span className="ms" aria-hidden="true">
              local_shipping
            </span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="sync-title" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <LinehaulPartnerTag code={createDone.partnerCode} />
              </div>
              <div className="small muted" style={{ marginTop: 4 }}>
                Sau khi nhập kho gửi, đơn tự gán lên xe đối tác. Lái xe đối tác quét đơn khi đến lấy, đơn chuyển sang
                Đang giao hàng.
              </div>
            </div>
          </div>
        ) : null}
        <M3ConfirmActions>
          <button type="button" className="btn ghost" onClick={() => setCreateDone(null)}>
            Đóng
          </button>
          {!createDone?.printed ? (
            <button
              type="button"
              className="btn tonal"
              onClick={() => {
                if (createDone?.code) setPrintCode(createDone.code);
                setCreateDone((d) => (d ? { ...d, printed: true } : d));
              }}
            >
              In tem
            </button>
          ) : null}
          <button
            type="button"
            className="btn"
            onClick={() => {
              setCreateDone(null);
              onOpenChange(true);
            }}
          >
            Tạo đơn mới
          </button>
        </M3ConfirmActions>
      </M3Sheet>

      <M3Confirm
        open={!!overflowAsk}
        onOpenChange={(o) => !o && setOverflowAsk(null)}
        title="Vượt 1000 đơn trong ngày"
        body={`${overflowAsk?.message ?? ""}. Vẫn tạo đơn này (đã vượt ngưỡng 1000 đơn/VP trong ngày)?`}
        cancelLabel="Hủy"
        confirmLabel="Vẫn tạo đơn"
        onConfirm={() => {
          const ask = overflowAsk;
          setOverflowAsk(null);
          if (ask) void persist(ask.payload, ask.action, true);
        }}
      />

      <M3Confirm
        open={formAsk === "exit"}
        onOpenChange={(o) => !o && setFormAsk(null)}
        title={mode === "edit" ? "Bỏ các thay đổi?" : "Thoát mà không tạo đơn?"}
        body={
          mode === "edit"
            ? "Những thông tin vừa sửa sẽ không được lưu."
            : "Thông tin đã nhập sẽ không được lưu."
        }
        cancelLabel="Đóng"
        confirmLabel={mode === "edit" ? "Bỏ thay đổi" : "Thoát không lưu"}
        confirmDanger
        onConfirm={() => {
          setFormAsk(null);
          if (mode === "create") resetForm();
          onOpenChange(false);
        }}
      />

      <M3Confirm
        open={formAsk === "reset"}
        onOpenChange={(o) => !o && setFormAsk(null)}
        title="Xoá dữ liệu đã nhập?"
        body="Toàn bộ thông tin trong form sẽ bị xoá."
        cancelLabel="Đóng"
        confirmLabel="Xoá dữ liệu"
        confirmDanger
        onConfirm={() => {
          setFormAsk(null);
          clear();
        }}
      />

      <M3Sheet
        open={optDlg === "bank"}
        onOpenChange={(v) => !v && setOptDlg(null)}
        variant="confirm"
      >
        <div className="dlg-head">
          <M3SheetTitle>Nhận tiền COD qua tài khoản</M3SheetTitle>
          <M3SheetClose />
        </div>
        <F label="Ngân hàng *" boxed={false}>
          <SearchableSelect
            value={draftBankName}
            onValueChange={setDraftBankName}
            placeholder="Chọn ngân hàng"
            options={BANK_OPTIONS}
          />
        </F>
        <F label="Số tài khoản *">
          <Input
            inputMode="numeric"
            placeholder="Nhập số tài khoản"
            value={draftBankAccountNo}
            onChange={(e) => setDraftBankAccountNo(e.target.value)}
          />
        </F>
        <F label="Tên tài khoản *">
          <Input
            placeholder="Chủ tài khoản"
            value={draftBankAccountName}
            onChange={(e) => setDraftBankAccountName(e.target.value)}
          />
        </F>
        <M3ConfirmActions>
          <button type="button" className="btn ghost" onClick={() => setOptDlg(null)}>
            Đóng
          </button>
          <button type="button" className="btn" disabled={bankDraftBad} onClick={saveBankDlg}>
            Lưu thông tin
          </button>
        </M3ConfirmActions>
      </M3Sheet>

      <M3Sheet open={optDlg === "inv"} onOpenChange={(v) => !v && setOptDlg(null)} variant="form-sheet">
        <div className="dlg-head">
          <M3SheetTitle>Thông tin xuất hoá đơn</M3SheetTitle>
          <M3SheetClose />
        </div>
        <p className="lab muted" style={{ margin: 0 }}>
          Lấy MST của người trả cước: {payerIsReceiver ? "người nhận" : "người gửi"}
          {invoicePayerPhone ? ` · ${invoicePayerPhone}` : ""}. Đổi hình thức thanh toán thì tra lại.
        </p>
        <BuyerProfileChips
          phone={invoicePayerPhone}
          profiles={invoiceProfiles}
          selectedTaxCode={draftInvoiceTaxCode}
          onPick={(p) => void applyBuyerProfileDraft(p)}
        />
        <div className="opt-grid">
          <F label="Mã số thuế *" labelClassName="opt-wide" boxed={false}>
            <TaxCodeInput
              value={draftInvoiceTaxCode}
              onChange={setDraftInvoiceTaxCode}
              onFound={(info) => {
                setDraftInvoiceCompanyName(info.companyName);
                setDraftInvoiceCompanyAddress(info.address);
              }}
            />
          </F>
          <F label="Tên công ty *" labelClassName="opt-wide">
            <Input
              placeholder="Tự điền theo MST"
              value={draftInvoiceCompanyName}
              readOnly
              tabIndex={-1}
            />
          </F>
          <F label="Địa chỉ công ty *" labelClassName="opt-wide">
            <Input
              placeholder="Tự điền theo MST"
              value={draftInvoiceCompanyAddress}
              readOnly
              tabIndex={-1}
            />
          </F>
          <F label="Email nhận hoá đơn *">
            <Input
              type="email"
              placeholder="example@company.com"
              value={draftInvoiceEmail}
              onChange={(e) => setDraftInvoiceEmail(e.target.value)}
            />
          </F>
          <F label="Tên người trên hoá đơn *">
            <NameInput
              placeholder="Mặc định tên người trả cước"
              value={draftInvoiceBuyerName}
              onChange={(v) => {
                draftInvoiceBuyerTouched.current = true;
                setDraftInvoiceBuyerName(v);
              }}
            />
          </F>
          <F label="CCCD / CMND">
            <Input
              inputMode="numeric"
              placeholder="Không bắt buộc"
              value={draftInvoiceBuyerIdNumber}
              maxLength={12}
              onChange={(e) => setDraftInvoiceBuyerIdNumber(e.target.value.replace(/\D/g, ""))}
            />
          </F>
          <F label="SĐT trên hoá đơn">
            <PhoneInput
              placeholder="Không bắt buộc"
              value={draftInvoiceBuyerPhone}
              onChange={setDraftInvoiceBuyerPhone}
            />
          </F>
          <F label="Lưu MST vào CRM cho *" labelClassName="opt-wide" boxed={false}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {(
                [
                  { id: "SENDER" as const, label: `Người gửi${senderPhone ? ` · ${onlyDigits(senderPhone)}` : ""}` },
                  {
                    id: "RECEIVER" as const,
                    label: `Người nhận${receiverPhone ? ` · ${onlyDigits(receiverPhone)}` : ""}`,
                  },
                  { id: "NONE" as const, label: "Không lưu CRM" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={draftInvoiceTaxLinkParty === opt.id ? "btn" : "btn ghost"}
                  style={{ fontSize: 13 }}
                  onClick={() => setDraftInvoiceTaxLinkParty(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="lab muted" style={{ margin: "8px 0 0" }}>
              Chọn rõ SĐT gắn MST doanh nghiệp trên CRM — lần sau chỉ gợi ý đúng bên đó, không lan sang
              đối phương.
            </p>
          </F>
        </div>
        <M3ConfirmActions>
          <button type="button" className="btn ghost" onClick={() => setOptDlg(null)}>
            Đóng
          </button>
          <button type="button" className="btn" disabled={invDraftBad} onClick={saveInvDlg}>
            Lưu thông tin
          </button>
        </M3ConfirmActions>
      </M3Sheet>
    </>
  );
}

function Section({
  title,
  children,
  msIcon,
  bare,
  action,
  titleExtra,
}: {
  title: string;
  children: React.ReactNode;
  msIcon: string;
  /** Không bọc `.order-box` (khi parent đã là order-box). */
  bare?: boolean;
  /** Nút cùng hàng với tiêu đề (căn phải). */
  action?: React.ReactNode;
  /** Tag / phụ đề trong hàng tiêu đề (vd. Giao qua đối tác). */
  titleExtra?: React.ReactNode;
}) {
  const h2 = (
    <h2 className="group-title sec-title" style={titleExtra ? { width: "100%" } : undefined}>
      <span className="sec-ic" aria-hidden="true">
        <span className="ms" aria-hidden="true">
          {msIcon}
        </span>
      </span>
      {title}
      {titleExtra}
    </h2>
  );
  const head = action ? (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
      {h2}
      {action}
    </div>
  ) : (
    h2
  );
  if (bare) {
    return (
      <>
        {head}
        {children}
      </>
    );
  }
  return (
    <section className="order-box stack">
      {head}
      {children}
    </section>
  );
}

/** Khoản phụ = 0 thì ẩn dòng; chỉ dòng `always` (cước hàng) luôn hiện. */
function FeeLine({ label, value, always }: { label: string; value: number; always?: boolean }) {
  if (!always && !value) return null;
  return (
    <div className="fee-line">
      <span>{label}</span>
      <span>{formatVND(value)}</span>
    </div>
  );
}

function F({
  label,
  children,
  labelClassName,
  /** false khi child đã tự mang `.box` (SearchableSelect). */
  boxed = true,
}: {
  label: React.ReactNode;
  children: React.ReactNode;
  labelClassName?: string;
  boxed?: boolean;
}) {
  return (
    <label className={cn("field cfg-field", labelClassName)}>
      <span className="l">{label}</span>
      {boxed ? <span className="box input-box">{children}</span> : children}
    </label>
  );
}
