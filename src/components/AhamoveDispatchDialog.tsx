import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
} from "@/lib/api/ahamove-api";
import { AhamoveFeeEstimateSummary } from "@/components/AhamoveFeeEstimateSummary";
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
  { id: "", title: "Tiêu chuẩn", size: "50×40×50cm ~ 30kg", fee: "Miễn phí" },
  { id: "TIER_2", title: "Mức 1", size: "60×50×60cm ~ 40kg", fee: "10.000đ" },
  { id: "TIER_3", title: "Mức 2", size: "70×60×70cm ~ 60kg", fee: "20.000đ" },
  { id: "TIER_4", title: "Mức 3", size: "90×70×90cm ~ 80kg", fee: "40.000đ" },
] as const;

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
}: {
  order: OrderX;
  busy: boolean;
  setBusy: (v: boolean) => void;
  onDone: () => void;
  /** delivery = giao từ VP nhận; pickup = lấy tại địa chỉ người gửi về VP gửi. */
  purpose?: "delivery" | "pickup";
  partner?: "AHAMOVE" | "GRAB";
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
  /** Ahamove: ghim map hoặc link GG. Grab: chỉ link Google Maps (không OSM). */
  const gps = grab ? linkPin : useGps ? pin : linkPin;

  const [addrEst, setAddrEst] = useState<{
    km: number | null;
    fee: number | null;
    feeBefore: number | null;
    promoCode: string | null;
    voucherDiscount: number | null;
    bulky: boolean;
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
    // Grab: chỉ GPS từ link Google Maps (linkPin / đã lưu lúc tạo đơn). Không dùng ghim OSM.
    const mapsPin = linkPin;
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
  const ready = grab ? hasAddress || linkPin != null : useGps ? pin != null : hasAddress;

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

  return (
    <div className="space-y-3">
      <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
        <div>
          {pickupJob ? "Người gửi" : "Người nhận"}:{" "}
          <strong>{pickupJob ? order.senderName : order.receiverName}</strong> ·{" "}
          {pickupJob ? order.senderPhone : order.receiverPhone}
        </div>
        <div className="text-xs text-muted-foreground">
          {pickupJob ? "Giao về" : "Lấy hàng tại"}: {office?.name ?? (pickupJob ? order.fromOffice : orderReceiverOffice(order))}
          {office?.address ? ` — ${office.address}` : ""}
        </div>
      </div>
      {block ? (
        <p className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {block}
        </p>
      ) : (
        <>
          <AddressPicker
            label={pickupJob ? "Địa chỉ lấy" : "Địa chỉ giao"}
            required
            value={address}
            onChange={setAddress}
            onPinChange={setLinkPin}
            allowMapLink
          />
          {!grab ? (
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <Checkbox checked={useGps} onCheckedChange={(v) => setUseGps(v === true)} />
              Lấy GPS trên bản đồ (ghim vị trí, xem phí ước tính)
            </label>
          ) : null}
          {!grab ? (
            <HomeDeliveryMap
              enabled={useGps}
              address={address}
              fixedPin={linkPin}
              label={pickupJob ? `lấy ${brand}` : `giao ${brand}`}
              officeLat={office?.latitude ?? null}
              officeLng={office?.longitude ?? null}
              officeAddress={office?.address}
              onPinChange={setPin}
              showFee
              orderCode={order.code}
              bulkyTier={!groupService || groupService === "BIKE" ? bulkyTier : ""}
              tipUnits={tipUnits}
              groupService={groupService || undefined}
            />
          ) : null}
          {!grab && useGps && !pin ? (
            <p className="text-xs text-destructive">Chưa ghim được vị trí — kéo ghim trên bản đồ hoặc bỏ chọn GPS.</p>
          ) : null}
          {grab || !useGps ? (
            <>
              <div className="rounded-md border px-3 py-2 text-sm">
                {addrEstLoading ? (
                  <span className="text-muted-foreground">Đang ước tính phí {brand}…</span>
                ) : addrEst ? (
                  grab ? (
                    <span>
                      {addrEst.km != null ? (
                        <>
                          Khoảng cách: <strong>{addrEst.km.toFixed(2)} km</strong>
                        </>
                      ) : null}
                      {addrEst.fee != null ? (
                        <span className="ml-2">
                          · Phí {brand} ~{addrEst.fee.toLocaleString("vi-VN")}đ
                          {tipUnits > 0 ? (
                            <span className="text-xs text-muted-foreground">
                              {` · tip ${(tipUnits * TIP_UNIT).toLocaleString("vi-VN")}đ trả khi giao thành công`}
                            </span>
                          ) : null}
                        </span>
                      ) : null}
                      <span className="ml-2 text-xs text-muted-foreground">(báo giá Grab)</span>
                    </span>
                  ) : (
                    <AhamoveFeeEstimateSummary
                      km={addrEst.km}
                      fee={addrEst.fee}
                      feeBefore={addrEst.feeBefore}
                      promoCode={addrEst.promoCode}
                      voucherDiscount={addrEst.voucherDiscount}
                      brand={brand}
                      hint="(theo địa chỉ)"
                      extra={
                        addrEst.bulky || tipUnits > 0 ? (
                          <div className="text-xs text-muted-foreground">
                            {addrEst.bulky ? "Đã cộng phụ phí cồng kềnh. " : ""}
                            {tipUnits > 0 ? `Gồm tip ${(tipUnits * TIP_UNIT).toLocaleString("vi-VN")}đ.` : ""}
                          </div>
                        ) : null
                      }
                    />
                  )
                ) : addrEstErr ? (
                  <span className="text-destructive">{addrEstErr}</span>
                ) : (
                  <span className="text-muted-foreground">
                    {`Nhập địa chỉ ${pickupJob ? "lấy" : "giao"} để ước tính phí.`}
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {grab
                  ? "Dán link vào ô «Link Google Maps» trong popup địa chỉ (hoặc vào ô địa chỉ — hệ thống tự lấy GPS, không gửi URL sang Grab). Không có GPS thì gửi địa chỉ chuẩn để Grab Map dò."
                  : "Gửi địa chỉ chi tiết cho Ahamove. Nếu đã dán link Google Maps trong popup, chỉ dòng địa chỉ chi tiết được gửi kèm GPS của link."}
              </p>
            </>
          ) : null}
          {!grab ? (
            <div className="space-y-1.5">
              <Label className="text-xs">
                Loại xe Ahamove
                {availableGroups != null && availableGroups.length === 0
                  ? " — khu vực chưa có dịch vụ"
                  : ""}
              </Label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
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
                      className={cn(
                        "rounded-md border px-2 py-2 text-left",
                        on ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted/50",
                      )}
                    >
                      <div className="text-sm font-medium">{c.title}</div>
                      <div className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{c.size}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
          <div className="space-y-1.5">
            <Label className="text-xs">{grab ? "Loại xe Grab" : "Phụ phí hàng cồng kềnh (xe máy)"}</Label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(grab ? GRAB_VEHICLES : BULKY_CHOICES).map((c) => {
                const on = bulkyTier === c.id;
                const fee = "fee" in c ? c.fee : null;
                const disabled = !grab && !!groupService && groupService !== "BIKE";
                return (
                  <button
                    key={c.id || "standard"}
                    type="button"
                    disabled={disabled}
                    onClick={() => setBulkyTier(c.id)}
                    className={cn(
                      "rounded-md border px-2 py-2 text-left",
                      disabled ? "cursor-not-allowed opacity-40" : on ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted/50",
                    )}
                  >
                    <div className="text-sm font-medium">{c.title}</div>
                    <div className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{c.size}</div>
                    {fee ? (
                      <div className={cn("mt-1 text-xs font-semibold", c.id ? "text-foreground" : "text-emerald-700")}>
                        {fee}
                      </div>
                    ) : null}
                  </button>
                );
              })}
            </div>
            {grab ? (
              <p className="text-[11px] text-muted-foreground">
                Phí trên báo giá là giá Grab cho loại xe này, không cộng thêm mức phụ phí.
              </p>
            ) : groupService && groupService !== "BIKE" ? (
              <p className="text-[11px] text-muted-foreground">Van/xe tải không dùng phụ phí cồng kềnh BIKE.</p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Hỗ trợ tài xế (tip)</Label>
            <div className="flex flex-wrap gap-1.5">
              {TIP_CHOICES.map((n) => {
                const on = tipUnits === n;
                return (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setTipUnits(n)}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-xs",
                      on ? "border-primary bg-primary/5 font-semibold text-primary" : "hover:bg-muted/50",
                    )}
                  >
                    {n === 0 ? "Không" : `${(n * TIP_UNIT).toLocaleString("vi-VN")}đ`}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {grab
                ? "Chọn trước, 5.000đ/suất, tối đa 30.000đ. Giao thành công thì hệ thống tự trả tip và cộng vào phí đối tác. Đơn tài xế phải ứng cước thì Grab không nhận tip."
                : "5.000đ/suất, tối đa 30.000đ. Cộng vào phí đối tác, không cộng cước khách."}
            </p>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Ghi chú cho tài xế</Label>
            <Input
              value={remarks}
              maxLength={200}
              placeholder="VD: gọi trước khi đến, hàng dễ vỡ…"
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
          <p className="text-xs text-muted-foreground">
            Phí {brand} là chi phí đối tác, không cộng vào cước khách.
            {advance > 0 ? "" : " Không thu tiền khi giao."}
          </p>
        </>
      )}
      <Button className="w-full" disabled={busy || !ready || block != null} onClick={() => void submit()}>
        {busy ? "Đang gọi…" : `Gọi ${brand}`}
      </Button>
    </div>
  );
}
