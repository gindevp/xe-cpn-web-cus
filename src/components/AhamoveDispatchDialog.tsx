import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Bike, Check, MapPin, Pencil, Route } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AddressPicker } from "@/components/AddressPicker";
import { HomeDeliveryMap } from "@/components/HomeDeliveryMap";
import { ahamoveDispatch, ahamovePickupDispatch, grabDispatch, grabPickupDispatch } from "@/lib/api/domain-api";
import {
  filterAhaVehicleChoices,
  listAhaGroupServices,
  estimateGrab,
  estimatePickupKm,
  resolveAhamoveFeeParts,
  type AhamovePickupKmResult,
} from "@/lib/api/ahamove-api";
import { ahamoveBlockReason, ahamoveDue, ahamovePickupBlockReason } from "@/lib/ahamove";
import {
  addressFromGoogleMapsLink,
  isShortGoogleMapsLink,
  latLngFromGoogleMapsLink,
  resolveGoogleMapsLink,
} from "@/lib/google-maps-link";
import { findOfficeByToken, orderReceiverOffice } from "@/lib/mock-data";
import { cn } from "@/lib/utils";
import { useStore, type OrderX } from "@/lib/store";

function looksLikeMapsLink(raw: string) {
  const t = raw.trim().toLowerCase();
  return (
    t.includes("google.com/maps") ||
    t.includes("maps.app.goo.gl") ||
    t.includes("goo.gl/") ||
    t.includes("maps.google.")
  );
}

function extractMapsUrl(raw: string): string | null {
  if (!looksLikeMapsLink(raw)) return null;
  const m = raw
    .trim()
    .match(
      /(https?:\/\/(?:(?:www\.)?google\.[^\s/]+\/maps[^\s]*|maps\.app\.goo\.gl\/[^\s,]+|goo\.gl\/[^\s,]+|maps\.google\.[^\s]*))/i,
    );
  if (m?.[1]) return m[1].replace(/[.,;]+$/, "");
  const t = raw.trim();
  return !t.includes(" ") ? t : null;
}

/** Dán link vào ô địa chỉ → GPS + tên chỗ; không gửi URL sang Grab. */
async function resolveGrabDrop(
  address: string,
  pin: { lat: number; lng: number } | null,
  fallbackAddress?: string | null,
): Promise<{ address: string; lat?: number; lng?: number }> {
  const addr = address.trim();
  const mapsUrl = extractMapsUrl(addr);
  if (!mapsUrl) {
    return { address: addr, lat: pin?.lat, lng: pin?.lng };
  }
  try {
    const local = latLngFromGoogleMapsLink(mapsUrl);
    const localName = addressFromGoogleMapsLink(mapsUrl);
    const pinHit =
      local ??
      (isShortGoogleMapsLink(mapsUrl) || /google\.|maps\.app/i.test(mapsUrl)
        ? await resolveGoogleMapsLink(mapsUrl)
        : null);
    if (!pinHit) {
      if (pin?.lat != null && pin?.lng != null) {
        const fallback =
          (fallbackAddress && !looksLikeMapsLink(fallbackAddress) ? fallbackAddress.trim() : "") || "Điểm giao";
        return { address: fallback, lat: pin.lat, lng: pin.lng };
      }
      throw new Error("Không lấy được GPS từ link Google Maps");
    }
    const name =
      (pinHit.address ?? localName)?.trim() ||
      (fallbackAddress && !looksLikeMapsLink(fallbackAddress) ? fallbackAddress.trim() : "") ||
      "Điểm giao";
    return { address: name, lat: pinHit.lat, lng: pinHit.lng };
  } catch (e) {
    if (pin?.lat != null && pin?.lng != null) {
      const fallback =
        (fallbackAddress && !looksLikeMapsLink(fallbackAddress) ? fallbackAddress.trim() : "") || "Điểm giao";
      return { address: fallback, lat: pin.lat, lng: pin.lng };
    }
    throw e;
  }
}

const BULKY_CHOICES = [
  { id: "", title: "Tiêu chuẩn", label: "Miễn phí", size: "50 × 40 × 50 cm, đến 30 kg. Áp dụng cho xe máy.", amount: 0 },
  { id: "TIER_2", title: "Mức 1", label: "+10k", size: "60 × 50 × 60 cm, đến 40 kg. Áp dụng cho xe máy.", amount: 10000 },
  { id: "TIER_3", title: "Mức 2", label: "+20k", size: "70 × 60 × 70 cm, đến 60 kg. Áp dụng cho xe máy.", amount: 20000 },
  { id: "TIER_4", title: "Mức 3", label: "+40k", size: "90 × 70 × 90 cm, đến 80 kg. Áp dụng cho xe máy.", amount: 40000 },
] as const;

const GRAB_SIZE_HINT: Record<string, string> = {
  "": "Hàng nhỏ. Giá là báo giá Grab cho loại xe này.",
  TIER_2: "Hàng vừa. Giá là báo giá Grab cho loại xe này.",
  TIER_3: "Hàng cồng kềnh. Giá là báo giá Grab cho loại xe này.",
  TIER_4: "Hàng lớn. Giá là báo giá Grab cho loại xe này.",
};

const GRAB_VEHICLES = [
  { id: "", title: "Xe máy", size: "Hàng nhỏ" },
  { id: "TIER_2", title: "Ô tô", size: "Hàng vừa" },
  { id: "TIER_3", title: "Van", size: "Hàng cồng kềnh" },
  { id: "TIER_4", title: "Xe tải", size: "Hàng lớn" },
] as const;

const TIP_UNIT = 5000;
const TIP_CHOICES = [0, 1, 2, 3, 4, 5, 6] as const;

/** Nội dung gọi Ahamove giao tận nơi — dùng trong tab "Đối tác vận chuyển" của popup Gán Shipper. */
export function AhamovePartnerPanel({
  order,
  busy,
  setBusy,
  onDone,
  purpose = "delivery",
  partner = "AHAMOVE",
  onPartnerChange,
}: {
  order: OrderX;
  busy: boolean;
  setBusy: (v: boolean) => void;
  onDone: () => void;
  /** delivery = giao từ VP nhận; pickup = lấy tại địa chỉ người gửi về VP gửi. */
  purpose?: "delivery" | "pickup";
  partner?: "AHAMOVE" | "GRAB";
  onPartnerChange?: (partner: "AHAMOVE" | "GRAB") => void;
}) {
  const offices = useStore((s) => s.offices);
  const [address, setAddress] = useState("");
  const [remarks, setRemarks] = useState("");
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  const [linkPin, setLinkPin] = useState<{ lat: number; lng: number } | null>(null);
  const [useGps, setUseGps] = useState(false);
  const [bulkyTier, setBulkyTier] = useState("");
  const [groupService, setGroupService] = useState("");
  const [availableGroups, setAvailableGroups] = useState<string[] | null>(null);
  const [tipUnits, setTipUnits] = useState(0);
  const [addressOpen, setAddressOpen] = useState(false);
  const [mapKm, setMapKm] = useState<number | null>(null);
  const [mapFee, setMapFee] = useState<number | null>(null);
  const [mapPinning, setMapPinning] = useState(true);
  const [mapPinFailed, setMapPinFailed] = useState(false);
  const [otherEst, setOtherEst] = useState<{ fee: number | null; err: string | null; loading: boolean }>({
    fee: null,
    err: null,
    loading: false,
  });

  const pickupJob = purpose === "pickup";
  const grab = partner === "GRAB";
  const brand = grab ? "Grab" : "Ahamove";
  const orderCode = order.code;
  const orderAddress = pickupJob ? order.pickupAddress : order.address;
  useEffect(() => {
    setAddress(orderAddress ?? "");
    setRemarks("");
    setPin(null);
    // Chỉ Grab dùng GPS đã lưu trên đơn. Ahamove giữ như cũ: địa chỉ text (hoặc link Maps NV dán lại).
    // Không seed GPS từ ghim OSM — map chỉ để xem, toạ độ hay sai.
    const savedForGrab =
      grab &&
      !pickupJob &&
      order.deliveryLat != null &&
      order.deliveryLng != null &&
      (Math.abs(order.deliveryLat) > 0.0001 || Math.abs(order.deliveryLng) > 0.0001)
        ? { lat: order.deliveryLat, lng: order.deliveryLng }
        : null;
    setLinkPin(savedForGrab);
    setUseGps(false);
    setBulkyTier("");
    setGroupService("");
    setAvailableGroups(null);
    setTipUnits(0);
    // Chỉ reset khi mở đơn khác — polling cập nhật đơn không được xoá địa chỉ NV đang sửa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderCode, orderAddress, order.deliveryLat, order.deliveryLng, pickupJob, grab]);

  const office = findOfficeByToken(pickupJob ? order.fromOffice : orderReceiverOffice(order), offices);
  const block = pickupJob ? ahamovePickupBlockReason(order) : ahamoveBlockReason(order);
  const advance = pickupJob || block ? 0 : ahamoveDue(order);

  const hasAddress = address.trim().length > 0;
  /** Ghim trên bản đồ đang mở thì dùng vị trí ghim; còn lại dùng GPS từ link Google Maps. */
  const gps = useGps ? (pin ?? linkPin) : linkPin;

  const [addrEst, setAddrEst] = useState<{
    km: number | null;
    fee: number | null;
    feeBefore: number | null;
    promoCode: string | null;
    voucherDiscount: number | null;
    bulky: boolean;
    bulkyTier: string | null;
    groupService: string | null;
    bikeHint: string | null;
  } | null>(null);
  const [addrEstErr, setAddrEstErr] = useState<string | null>(null);
  const [addrEstLoading, setAddrEstLoading] = useState(false);
  const officeLat = office?.latitude ?? null;
  const officeLng = office?.longitude ?? null;
  const officeAddress = office?.address;

  useEffect(() => {
    if (grab || officeLat == null || officeLng == null) {
      setAvailableGroups(null);
      return;
    }
    if (Math.abs(officeLat) < 1e-6 && Math.abs(officeLng) < 1e-6) {
      setAvailableGroups(null);
      return;
    }
    let cancelled = false;
    void listAhaGroupServices(officeLat, officeLng)
      .then((g) => {
        if (!cancelled) setAvailableGroups(g);
      })
      .catch(() => {
        if (!cancelled) setAvailableGroups(null);
      });
    return () => {
      cancelled = true;
    };
  }, [grab, officeLat, officeLng]);

  useEffect(() => {
    if (availableGroups && groupService && !availableGroups.includes(groupService)) {
      setGroupService("");
    }
  }, [availableGroups, groupService]);

  const vehicleChoices = filterAhaVehicleChoices(availableGroups);
  useEffect(() => {
    setAddrEst(null);
    setAddrEstErr(null);
    const addr = address.trim();
    const mapsPin = useGps ? (pin ?? linkPin) : linkPin;
    if (officeLat == null || officeLng == null) {
      setAddrEstLoading(false);
      return;
    }
    if (grab) {
      if (addr.length < 8 && !mapsPin) {
        setAddrEstLoading(false);
        return;
      }
    } else if (useGps || (addr.length < 8 && !linkPin)) {
      setAddrEstLoading(false);
      return;
    }
    let cancelled = false;
    setAddrEstLoading(true);
    const t = setTimeout(() => {
      void (async () => {
        try {
          const quote = grab
            ? estimateGrab({
                officeLat,
                officeLng,
                officeAddress: officeAddress ?? undefined,
                ...(await resolveGrabDrop(addr, mapsPin, orderAddress).then((d) => ({
                  pinAddress: d.address,
                  pinLat: d.lat,
                  pinLng: d.lng,
                }))),
                orderCode,
                bulkyTier,
              })
            : estimatePickupKm({
                officeLat,
                officeLng,
                officeAddress,
                pinAddress: addr,
                pinLat: linkPin?.lat,
                pinLng: linkPin?.lng,
                orderCode,
                bulkyTier: !groupService || groupService === "BIKE" ? bulkyTier : "",
                tipUnits,
                ...(groupService ? { groupService } : {}),
              });
          const r = await quote;
          if (cancelled) return;
          setAddrEst({
            km: r.distanceKm != null ? Number(r.distanceKm) : null,
            fee: r.totalPrice != null ? Number(r.totalPrice) : null,
            feeBefore: r.totalPriceBeforePromo != null ? Number(r.totalPriceBeforePromo) : null,
            promoCode: r.promoCode?.trim() || null,
            voucherDiscount: r.voucherDiscount != null ? Number(r.voucherDiscount) : null,
            bulky: !!r.bulkyTier,
            bulkyTier: r.bulkyTier?.trim() || null,
            groupService: r.groupService?.trim() || null,
            bikeHint: r.bikeHint?.trim() || null,
          });
        } catch (e) {
          if (!cancelled) setAddrEstErr(e instanceof Error ? e.message : "Không ước tính được phí");
        } finally {
          if (!cancelled) setAddrEstLoading(false);
        }
      })();
    }, 700);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [useGps, address, officeLat, officeLng, officeAddress, orderCode, linkPin, pin, bulkyTier, tipUnits, grab, groupService]);
  useEffect(() => {
    setOtherEst({ fee: null, err: null, loading: false });
    const addr = address.trim();
    const mapsPin = useGps ? (pin ?? linkPin) : linkPin;
    if (block || officeLat == null || officeLng == null) return;
    if (addr.length < 8 && !mapsPin) return;
    let cancelled = false;
    setOtherEst({ fee: null, err: null, loading: true });
    const t = setTimeout(() => {
      void (async () => {
        try {
          const r: AhamovePickupKmResult = grab
            ? await estimatePickupKm({
                officeLat,
                officeLng,
                officeAddress,
                pinAddress: addr,
                pinLat: linkPin?.lat,
                pinLng: linkPin?.lng,
                orderCode,
                bulkyTier: "",
                tipUnits: 0,
              })
            : await estimateGrab({
                officeLat,
                officeLng,
                officeAddress: officeAddress ?? undefined,
                ...(await resolveGrabDrop(addr, mapsPin, orderAddress).then((d) => ({
                  pinAddress: d.address,
                  pinLat: d.lat,
                  pinLng: d.lng,
                }))),
                orderCode,
                bulkyTier: "",
              });
          if (cancelled) return;
          const parts = resolveAhamoveFeeParts({
            fee: r.totalPrice != null ? Number(r.totalPrice) : null,
            feeBefore: r.totalPriceBeforePromo != null ? Number(r.totalPriceBeforePromo) : null,
            promoCode: r.promoCode,
            voucherDiscount: r.voucherDiscount != null ? Number(r.voucherDiscount) : null,
          });
          setOtherEst({ fee: parts.after, err: parts.after == null ? "Chưa có báo giá" : null, loading: false });
        } catch (e) {
          if (!cancelled) {
            setOtherEst({
              fee: null,
              err: e instanceof Error ? e.message : "Không ước tính được phí",
              loading: false,
            });
          }
        }
      })();
    }, 700);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [address, officeLat, officeLng, officeAddress, orderCode, linkPin, pin, useGps, grab, orderAddress, block]);

  const ready = useGps ? pin != null || linkPin != null || (grab && hasAddress) : grab ? hasAddress || linkPin != null : hasAddress;

  const submit = async () => {
    if (!ready) return;
    setBusy(true);
    try {
      const drop = grab
        ? await resolveGrabDrop(address.trim(), gps, orderAddress)
        : { address: address.trim(), lat: gps?.lat, lng: gps?.lng };
      const body = {
        lat: drop.lat,
        lng: drop.lng,
        address: drop.address || undefined,
        remarks: remarks.trim() || undefined,
        bulkyTier: grab || !groupService || groupService === "BIKE" ? bulkyTier : "",
        tipUnits,
        ...(grab || !groupService ? {} : { groupService }),
      };
      if (grab) {
        if (pickupJob) await grabPickupDispatch(order.code, body);
        else await grabDispatch(order.code, body);
      } else if (pickupJob) await ahamovePickupDispatch(order.code, body);
      else await ahamoveDispatch(order.code, body);
      toast.success(
        pickupJob
          ? `Đã gọi ${brand} lấy ${order.code} — chờ tài xế đến lấy`
          : `Đã gọi ${brand} cho ${order.code} — chờ tài xế nhận`,
      );
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : `Gọi ${brand} thất bại`);
    } finally {
      setBusy(false);
    }
  };

  const mapEstimate = !grab && useGps;
  const pinnedEstimate = useGps && (pin != null || linkPin != null);
  const selectedKm = mapEstimate ? mapKm : addrEst?.km ?? null;
  const selectedParts = resolveAhamoveFeeParts({
    fee: mapEstimate ? mapFee : addrEst?.fee ?? null,
    feeBefore: mapEstimate ? null : addrEst?.feeBefore ?? null,
    promoCode: mapEstimate ? null : addrEst?.promoCode ?? null,
    voucherDiscount: mapEstimate ? null : addrEst?.voucherDiscount ?? null,
  });
  const selectedTotalRaw = selectedParts.after;
  const tipAmount = tipUnits * TIP_UNIT;
  const bulkyDisabled = !grab && !!groupService && groupService !== "BIKE";
  const bulkyKey = bulkyDisabled ? "" : bulkyTier || (!grab ? addrEst?.bulkyTier ?? "" : "");
  const bulkyChoice = BULKY_CHOICES.find((c) => c.id === bulkyKey) ?? BULKY_CHOICES[0];
  const bulkyAmount = grab || bulkyDisabled ? 0 : bulkyChoice.amount;
  const ahamoveTotal = selectedTotalRaw;
  const grabTotal = selectedTotalRaw == null ? null : selectedTotalRaw + tipAmount;
  const partnerTotal = grab ? grabTotal : ahamoveTotal;
  const baseFee =
    selectedTotalRaw == null
      ? null
      : grab
        ? selectedTotalRaw
        : Math.max(0, selectedTotalRaw - tipAmount - bulkyAmount);
  const vehicleLabel = grab
    ? (GRAB_VEHICLES.find((c) => c.id === bulkyTier)?.title ?? "Xe máy")
    : (vehicleChoices.find((c) => c.id === groupService)?.title ?? "Tự chọn");

  const selectedFeeForCard = grab ? selectedTotalRaw : baseFee;
  const ahamoveCardFee = grab ? otherEst.fee : selectedFeeForCard;
  const grabCardFee = grab ? selectedFeeForCard : otherEst.fee;
  const ahamoveCardErr = grab ? otherEst.err : addrEstErr;
  const grabCardErr = grab ? addrEstErr : otherEst.err;
  const ahamoveCardLoading = grab ? otherEst.loading : mapEstimate ? false : addrEstLoading;
  const grabCardLoading = grab ? addrEstLoading : otherEst.loading;

  const officeLabel = [office?.name ?? (pickupJob ? order.fromOffice : orderReceiverOffice(order)), office?.address]
    .filter(Boolean)
    .join(" - ");
  const customerName = pickupJob ? order.senderName : order.receiverName;
  const customerPhone = pickupJob ? order.senderPhone : order.receiverPhone;
  const customerAddress = address.trim() || (pickupJob ? order.pickupAddress : order.address) || "Chưa có địa chỉ";

  const chipClass = (on: boolean, disabled = false) =>
    cn(
      "rounded-full border px-3 py-1.5 text-sm transition-colors",
      disabled
        ? "cursor-not-allowed opacity-40"
        : on
          ? "border-[var(--primary)] bg-[var(--primary-container)] font-semibold text-[var(--primary)]"
          : "border-[var(--outline-variant)] hover:bg-[var(--low)]",
    );

  const editAddress = (
    <button
      type="button"
      className="ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--on-surface-variant)] hover:bg-[var(--high)]"
      aria-label={pickupJob ? "Sửa địa chỉ lấy" : "Sửa địa chỉ giao"}
      onClick={() => setAddressOpen(true)}
    >
      <Pencil className="h-4 w-4" />
    </button>
  );

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 md:flex-row md:items-stretch">
      <div className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-1 pr-2">
      <div className="grid grid-cols-2 gap-3">
        <PartnerCard
          kind="AHAMOVE"
          selected={partner === "AHAMOVE"}
          fee={ahamoveCardFee}
          loading={ahamoveCardLoading}
          error={ahamoveCardErr}
          onClick={() => onPartnerChange?.("AHAMOVE")}
        />
        <PartnerCard
          kind="GRAB"
          selected={partner === "GRAB"}
          fee={grabCardFee}
          loading={grabCardLoading}
          error={grabCardErr}
          onClick={() => onPartnerChange?.("GRAB")}
        />
      </div>
      {block ? (
        <p className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {block}
        </p>
      ) : (
        <>
          <div className="rounded-xl bg-[var(--low)] px-3 py-3">
            <div className="flex gap-3">
              <div className="flex w-4 shrink-0 flex-col items-center pt-1">
                <span className="h-3 w-3 rounded-full border-2 border-[var(--primary)]" />
                <span className="my-1 w-px flex-1 border-l border-dotted border-[var(--outline)]" />
                <span className="h-3 w-3 rounded-full bg-[#d93025]" />
              </div>
              <div className="min-w-0 flex-1 space-y-3">
                {pickupJob ? (
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs text-[var(--on-surface-variant)]">Lấy hàng tại</div>
                      <div className="text-sm font-medium">
                        {customerName || "Người gửi"}
                        {customerPhone ? ` · ${customerPhone}` : ""}
                      </div>
                      <div className="text-sm">{customerAddress}</div>
                    </div>
                    {editAddress}
                  </div>
                ) : (
                  <div>
                    <div className="text-xs text-[var(--on-surface-variant)]">Lấy hàng tại</div>
                    <div className="text-sm font-semibold">{officeLabel || "Văn phòng"}</div>
                  </div>
                )}
                {pickupJob ? (
                  <div>
                    <div className="text-xs text-[var(--on-surface-variant)]">Giao về</div>
                    <div className="text-sm font-semibold">{officeLabel || "Văn phòng"}</div>
                  </div>
                ) : (
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs text-[var(--on-surface-variant)]">
                        Giao đến · <span className="font-semibold text-[var(--on-surface)]">{customerName || "Người nhận"}</span>
                        {customerPhone ? ` · ${customerPhone}` : ""}
                      </div>
                      <div className="text-sm">{customerAddress}</div>
                    </div>
                    {editAddress}
                  </div>
                )}
              </div>
            </div>
            <AddressPicker
              label={pickupJob ? "Địa chỉ lấy" : "Địa chỉ giao"}
              required
              value={address}
              onChange={setAddress}
              onPinChange={setLinkPin}
              allowMapLink
              hideTrigger
              open={addressOpen}
              onOpenChange={setAddressOpen}
            />
            <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--outline-variant)] pt-2 text-xs">
              <span className="flex min-w-0 items-center gap-1.5 text-[var(--on-surface-variant)]">
                <Route className="h-3.5 w-3.5 shrink-0" />
                {selectedKm != null && !Number.isNaN(selectedKm)
                  ? `${selectedKm.toLocaleString("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} km ${mapEstimate || pinnedEstimate ? "theo vị trí ghim" : "theo địa chỉ"}`
                  : addrEstLoading
                    ? "Đang tính khoảng cách…"
                    : "Chưa có khoảng cách"}
              </span>
              <button
                type="button"
                className={cn(
                  "flex shrink-0 items-center gap-1 font-medium text-[var(--primary)]",
                  useGps && "underline",
                )}
                aria-pressed={useGps}
                onClick={() => {
                  setUseGps((v) => !v);
                  setMapKm(null);
                  setMapFee(null);
                  setMapPinning(true);
                  setMapPinFailed(false);
                }}
              >
                <MapPin className="h-3.5 w-3.5" />
                Ghim vị trí trên bản đồ
              </button>
            </div>
          </div>

          {useGps ? (
            <HomeDeliveryMap
              enabled={useGps}
              hideDistance={grab}
              address={address}
              fixedPin={linkPin}
              label={pickupJob ? `lấy ${brand}` : `giao ${brand}`}
              officeLat={office?.latitude ?? null}
              officeLng={office?.longitude ?? null}
              officeAddress={office?.address}
              onPinChange={setPin}
              onPinningChange={({ pinning: locating, failed }) => {
                setMapPinning(locating);
                setMapPinFailed(failed);
              }}
              onKmChange={setMapKm}
              onFeeChange={setMapFee}
              showFee={false}
              orderCode={order.code}
              bulkyTier={!groupService || groupService === "BIKE" ? bulkyTier : ""}
              tipUnits={tipUnits}
              groupService={groupService || undefined}
            />
          ) : null}
          {useGps && !pin && !linkPin && !mapPinning && mapPinFailed ? (
            <p className="text-xs text-destructive">Chưa ghim được vị trí — kéo ghim trên bản đồ hoặc bỏ chọn GPS.</p>
          ) : null}

          {!grab ? (
            <div className="space-y-1.5">
              <Label className="text-sm font-semibold">
                Loại xe
                {availableGroups != null && availableGroups.length === 0 ? " — khu vực chưa có dịch vụ" : ""}
              </Label>
              <div className="flex flex-wrap gap-2">
                {vehicleChoices.map((c) => {
                  const on = groupService === c.id;
                  return (
                    <button
                      key={c.id || "auto"}
                      type="button"
                      onClick={() => {
                        setGroupService(c.id);
                        if (c.id && c.id !== "BIKE") setBulkyTier("");
                      }}
                      className={chipClass(on)}
                    >
                      {c.title}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-[var(--on-surface-variant)]">
                {groupService && groupService !== "BIKE"
                  ? vehicleChoices.find((c) => c.id === groupService)?.size
                  : "Ưu tiên xe máy, hàng vượt cỡ thì chuyển Van / xe tải."}
              </p>
              {addrEst?.bikeHint ? <p className="text-xs text-[var(--on-surface-variant)]">{addrEst.bikeHint}</p> : null}
            </div>
          ) : null}

          {grab ? (
            <div className="space-y-1.5">
              <Label className="text-sm font-semibold">Loại xe</Label>
              <div className="flex flex-wrap gap-2">
                {GRAB_VEHICLES.map((c) => (
                  <button key={c.id || "bike"} type="button" onClick={() => setBulkyTier(c.id)} className={chipClass(bulkyTier === c.id)}>
                    {c.title}
                  </button>
                ))}
              </div>
              <p className="text-xs text-[var(--on-surface-variant)]">{GRAB_SIZE_HINT[bulkyTier] ?? GRAB_SIZE_HINT[""]}</p>
            </div>
          ) : (
            <div className="space-y-1.5">
              <Label className="text-sm font-semibold">Phụ phí hàng cồng kềnh</Label>
              <div className="flex flex-wrap gap-2">
                {BULKY_CHOICES.map((c) => (
                  <button
                    key={c.id || "standard"}
                    type="button"
                    disabled={bulkyDisabled}
                    onClick={() => setBulkyTier(c.id)}
                    className={chipClass(bulkyTier === c.id, bulkyDisabled)}
                  >
                    {c.title} <span className="font-normal">{c.label}</span>
                  </button>
                ))}
              </div>
              <p className="text-xs text-[var(--on-surface-variant)]">
                {bulkyDisabled ? "Van/xe tải không dùng phụ phí cồng kềnh xe máy." : bulkyChoice.size}
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <Label className="text-sm font-semibold">Tip tài xế</Label>
            <div className="flex flex-wrap gap-2">
              {TIP_CHOICES.map((n) => (
                <button key={n} type="button" onClick={() => setTipUnits(n)} className={chipClass(tipUnits === n)}>
                  {n === 0 ? "Không" : `${n * 5}k`}
                </button>
              ))}
            </div>
            <p className="text-xs text-[var(--on-surface-variant)]">
              {grab
                ? "Chọn trước khi gọi. Giao thành công hệ thống mới trả tip; đơn tài xế phải ứng cước thì Grab không nhận tip."
                : "Cộng vào phí đối tác, tối đa 30k mỗi đơn."}
            </p>
          </div>

          <div className="space-y-1.5">
            <Label className="text-sm font-semibold">Ghi chú cho tài xế</Label>
            <Input
              className="h-11 rounded-lg"
              value={remarks}
              maxLength={200}
              placeholder="VD: gọi trước khi đến, hàng dễ vỡ"
              onChange={(e) => setRemarks(e.target.value)}
            />
          </div>

          {advance > 0 ? (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-900 dark:text-amber-100">
              Tài xế sẽ ứng <strong>{advance.toLocaleString("vi-VN")}đ</strong> khi đến lấy, rồi thu lại{" "}
              {advance.toLocaleString("vi-VN")}đ của người nhận. Đơn vẫn <strong>chưa thu</strong> lúc gọi. Khi ship đến,
              điều phối quét bàn giao trên app thì mới chuyển <strong>đã thanh toán nhận ứng</strong>.
            </div>
          ) : null}

        </>
      )}
      </div>
      <div className="flex shrink-0 flex-col gap-3 border-t border-[var(--outline-variant)] bg-[var(--lowest,#fff)] pt-3 md:w-[290px] md:border-l md:border-t-0 md:pl-5 md:pt-0">
        {block ? null : (
          <>
          <div className="rounded-xl bg-[var(--low)] px-3 py-3 text-sm">
            {(mapEstimate ? false : addrEstLoading) ? (
              <div className="text-[var(--on-surface-variant)]">Đang ước tính phí {brand}…</div>
            ) : addrEstErr && !mapEstimate ? (
              <div className="text-destructive">{addrEstErr}</div>
            ) : selectedTotalRaw == null ? (
              <div className="text-[var(--on-surface-variant)]">
                {`Nhập địa chỉ ${pickupJob ? "lấy" : "giao"} để ước tính phí.`}
              </div>
            ) : (
              <div className="space-y-1.5">
                <FeeRow label={`Phí ${brand} · ${vehicleLabel}`} value={money(baseFee)} />
                {selectedParts.code && selectedParts.discount > 0 ? (
                  <FeeRow label={`Voucher ${selectedParts.code}`} value={`−${money(selectedParts.discount)}`} />
                ) : null}
                {!grab ? <FeeRow label="Phụ phí cồng kềnh" value={money(bulkyAmount)} /> : null}
                <FeeRow label="Tip tài xế" value={money(tipAmount)} />
                <div className="flex items-center justify-between border-t border-[var(--outline-variant)] pt-2">
                  <span className="font-semibold">Chi phí đối tác</span>
                  <span className="text-lg font-bold text-[var(--primary)]">~{money(partnerTotal)}</span>
                </div>
              </div>
            )}
          </div>
          <p className="text-center text-xs text-[var(--on-surface-variant)]">
            Chi phí đối tác, không cộng vào cước khách
            {advance > 0 ? "." : " và không thu tiền khi giao."}
          </p>
          </>
        )}
      <Button
        className="h-12 w-full rounded-xl bg-[var(--primary)] text-base font-semibold text-[var(--on-primary)] hover:bg-[var(--primary)]/90"
        disabled={busy || !ready || block != null}
        onClick={() => void submit()}
      >
        <Bike className="mr-2 h-4 w-4" />
        {busy ? "Đang gọi…" : `Gọi ${brand}`}
      </Button>
      </div>
    </div>
  );
}

function money(value: number | null) {
  return value == null ? "—" : `${Math.round(value).toLocaleString("vi-VN")}đ`;
}

function FeeRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-[var(--on-surface-variant)]">{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

function PartnerCard({
  kind,
  selected,
  fee,
  loading,
  error,
  onClick,
}: {
  kind: "AHAMOVE" | "GRAB";
  selected: boolean;
  fee: number | null;
  loading: boolean;
  error: string | null;
  onClick: () => void;
}) {
  const grab = kind === "GRAB";
  const price = loading ? "Đang tính…" : fee != null ? `${grab ? "Báo giá" : "Ước tính"} ${money(fee)}` : error ? "Chưa có báo giá" : grab ? "Báo giá —" : "Ước tính —";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      title={error ?? undefined}
      className={cn(
        "flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors",
        selected ? "border-[var(--primary)] bg-[var(--primary-container)]/40 ring-1 ring-inset ring-[var(--primary)]" : "border-[var(--outline-variant)] hover:bg-[var(--low)]",
      )}
    >
      <span
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold text-white",
          grab ? "bg-[#00b14f]" : "bg-[#f58220]",
        )}
      >
        {grab ? "Grab" : (
          <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
            <path fill="currentColor" d="M4 6.5 12 3l8 3.5v7L12 21l-8-7.5v-7Zm3.2 2.2 4.8 2.1 4.8-2.1L12 6.6 7.2 8.7ZM7 11.4v2.4l5 4.6 5-4.6v-2.4l-5 2.2-5-2.2Z" />
          </svg>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{grab ? "Grab Express" : "Ahamove"}</span>
        <span className="block truncate text-xs text-[var(--on-surface-variant)]">{price}</span>
      </span>
      {selected ? (
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary)] text-white">
          <Check className="h-3.5 w-3.5" />
        </span>
      ) : null}
    </button>
  );
}
