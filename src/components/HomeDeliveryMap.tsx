import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { OfficeLocationMap } from "@/components/OfficeLocationMap";
import { geoGeocodeAddress } from "@/lib/api/geo-api";
import { estimatePickupKm, type AhamoveEstimatePackage } from "@/lib/api/ahamove-api";
import { AhamoveFeeEstimateSummary } from "@/components/AhamoveFeeEstimateSummary";
import { isApiEnabled } from "@/lib/api/client";

/**
 * Hiện khi đã tick tận nơi: bản đồ + ô dán link Google Maps ngay, chưa cần địa chỉ.
 * Có địa chỉ thì geocode pin; có GPS VP + pin thì Ahamove estimate KM.
 */
export function HomeDeliveryMap({
  enabled,
  address,
  label = "tận nơi",
  officeLat,
  officeLng,
  officeAddress,
  onKmChange,
  onFeeChange,
  onPinChange,
  showFee = false,
  hideDistance = false,
  strict = false,
  onPinningChange,
  orderCode,
  packages,
  fixedPin = null,
  bulkyTier,
  tipUnits = 0,
  groupService,
}: {
  enabled: boolean;
  address: string;
  /** Ví dụ: "lấy tận nơi" / "giao tận nơi" */
  label?: string;
  /** GPS văn phòng (gửi/nhận) — dùng lấy service + estimate KM */
  officeLat?: number | null;
  officeLng?: number | null;
  officeAddress?: string;
  /** Báo KM Ahamove lên form để tính phí bảng /phu-phi */
  onKmChange?: (km: number | null) => void;
  /** Phí Ahamove ước tính (total_price) — dùng khi NV chọn áp giá Aha thay phụ phí. */
  onFeeChange?: (fee: number | null) => void;
  /** GPS pin hiện tại (geocode hoặc kéo tay); null khi chưa định vị được. */
  onPinChange?: (pin: { lat: number; lng: number } | null) => void;
  /** Hiện phí Ahamove ước tính bên cạnh KM. */
  showFee?: boolean;
  /** Ẩn khối khoảng cách Ahamove, dùng khi bản đồ chỉ để ghim vị trí cho Grab. */
  hideDistance?: boolean;
  /** Tạo đơn: xoá khoảng cách cũ ngay khi đổi địa chỉ/VP và không đoán vị trí. */
  strict?: boolean;
  /** Báo ra ngoài khi đang định vị địa chỉ trên bản đồ, và khi định vị thất bại. */
  onPinningChange?: (state: { pinning: boolean; failed: boolean }) => void;
  /** Truyền mã đơn để phí ước tính gồm kích thước và cân nặng. */
  orderCode?: string;
  /** Kiện form tạo đơn — gửi kèm estimate để tính BULKY / chặn vượt BIKE. */
  packages?: AhamoveEstimatePackage[];
  /** GPS đã lấy từ link Google Maps trong popup địa chỉ — không geocode lại dòng chi tiết. */
  fixedPin?: { lat: number; lng: number } | null;
  /** "" = tiêu chuẩn. Có giá trị thì phí ước tính theo phụ phí NV chọn. */
  bulkyTier?: string;
  /** Số suất tip gửi kèm ước tính phí. */
  tipUnits?: number;
  /** BIKE / VAN-500 / TRUCK-* ; bỏ trống = tự chọn. */
  groupService?: string;
}) {
  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);
  const [pinning, setPinning] = useState(true);
  const [resolvedAddress, setResolvedAddress] = useState<string | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);
  const [distanceKm, setDistanceKm] = useState<number | null>(null);
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [kmLoading, setKmLoading] = useState(false);
  const [kmError, setKmError] = useState<string | null>(null);
  const [statusHint, setStatusHint] = useState<string | null>(null);
  const kmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pinTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastToastKey = useRef<string>("");
  const [fee, setFee] = useState<number | null>(null);
  const [feeBefore, setFeeBefore] = useState<number | null>(null);
  const [promoCode, setPromoCode] = useState<string | null>(null);
  const [voucherDiscount, setVoucherDiscount] = useState<number | null>(null);
  const [bulky, setBulky] = useState(false);
  /** groupService Aha trả về sau estimate (có thể khác lựa chọn NV khi tự nâng VAN/TRUCK). */
  const [estGroupService, setEstGroupService] = useState<string | null>(null);
  const [bikeHint, setBikeHint] = useState<string | null>(null);
  const onKmChangeRef = useRef(onKmChange);
  onKmChangeRef.current = onKmChange;
  const onFeeChangeRef = useRef(onFeeChange);
  onFeeChangeRef.current = onFeeChange;
  const onPinChangeRef = useRef(onPinChange);
  onPinChangeRef.current = onPinChange;
  const onPinningChangeRef = useRef(onPinningChange);
  onPinningChangeRef.current = onPinningChange;

  useEffect(() => {
    onPinChangeRef.current?.(lat != null && lng != null ? { lat, lng } : null);
  }, [lat, lng]);

  const emitKm = (km: number | null) => {
    onKmChangeRef.current?.(km);
  };
  const emitFee = (next: number | null) => {
    const n = next != null && Number.isFinite(next) && next > 0 ? Math.round(next) : null;
    setFee(n);
    onFeeChangeRef.current?.(n);
  };
  const officeReady =
    officeLat != null && officeLng != null && !Number.isNaN(Number(officeLat)) && !Number.isNaN(Number(officeLng));
  const pinReady = lat != null && lng != null && !Number.isNaN(lat) && !Number.isNaN(lng);

  useEffect(() => {
    if (!enabled) {
      setLat(null);
      setLng(null);
      setPinning(false);
      setPinError(null);
      setDistanceKm(null);
      setServiceId(null);
      setKmError(null);
      setKmLoading(false);
      setStatusHint(null);
      setFee(null);
      setFeeBefore(null);
      setPromoCode(null);
      setVoucherDiscount(null);
      setBulky(false);
      setEstGroupService(null);
      setBikeHint(null);
      emitKm(null);
      emitFee(null);
      return;
    }
    if (fixedPin) {
      setLat(fixedPin.lat);
      setLng(fixedPin.lng);
      setResolvedAddress(address.trim());
      setPinning(false);
      setPinError(null);
      setStatusHint(null);
      return;
    }
    const addr = address.trim();
    if (!addr) {
      // Không xóa pin đã chọn bằng link Maps / kéo map — chỉ bỏ geocode theo địa chỉ.
      setResolvedAddress("");
      setPinning(false);
      setPinError(null);
      setStatusHint("Dán link Google Maps hoặc kéo pin trên bản đồ để lấy GPS");
      return;
    }
    let cancelled = false;
    if (pinTimer.current) clearTimeout(pinTimer.current);
    // Tính cả khoảng chờ trước khi gọi geocode là đang định vị.
    setPinning(true);
    setPinError(null);
    pinTimer.current = setTimeout(() => {
      setPinning(true);
      setPinError(null);
      setStatusHint("Đang định vị địa chỉ trên bản đồ…");
      void (strict ? geoGeocodeAddress(addr, { exactOnly: true }) : geoGeocodeAddress(addr))
        .then((hit) => {
          if (cancelled) return;
          setResolvedAddress(addr);
          if (hit) {
            setLat(hit.lat);
            setLng(hit.lng);
            setPinError(null);
            setStatusHint(null);
          } else {
            setLat(null);
            setLng(null);
            const msg = "Không định vị được địa chỉ — chọn lại tỉnh/phường hoặc kéo pin thủ công";
            setPinError(msg);
            setStatusHint(msg);
            toastKey(`pin-fail:${addr}`, msg);
          }
        })
        .catch((e: any) => {
          if (cancelled) return;
          setResolvedAddress(addr);
          const msg = e?.message ?? "Lỗi geocode địa chỉ";
          setLat(null);
          setLng(null);
          setPinError(msg);
          setStatusHint(msg);
          toastKey(`pin-err:${addr}`, msg);
        })
        .finally(() => {
          if (!cancelled) setPinning(false);
        });
    }, 400);
    return () => {
      cancelled = true;
      if (pinTimer.current) clearTimeout(pinTimer.current);
    };
  }, [enabled, address, fixedPin, strict]);

  useEffect(() => {
    onPinningChangeRef.current?.({ pinning: enabled && pinning, failed: pinError != null });
  }, [enabled, pinning, pinError]);

  // Mỗi lần GPS pin hoặc VP đổi → Ahamove services + estimate KM
  useEffect(() => {
    if (!enabled || hideDistance) return;
    if (strict) {
      setDistanceKm(null);
      emitKm(null);
      emitFee(null);
      if (resolvedAddress !== address.trim()) {
        setKmLoading(false);
        return;
      }
    }
    let cancelled = false;
    if (!isApiEnabled()) {
      setDistanceKm(null);
      setServiceId(null);
      setKmLoading(false);
      setKmError("Chưa bật API — không gọi Ahamove được");
      emitKm(null);
      emitFee(null);
      return;
    }
    if (!officeReady) {
      setDistanceKm(null);
      setServiceId(null);
      setKmLoading(false);
      setKmError(null);
      setStatusHint((h) => h ?? "VP chưa có tọa độ — mở Master VP, lưu địa chỉ để có GPS rồi chọn lại VP");
      emitKm(null);
      emitFee(null);
      return;
    }
    const addr = address.trim();
    // Có GPS pin → estimate theo toạ độ. Không pin (OSM fail) nhưng có địa chỉ → gửi text cho Ahamove tự dò.
    if (!pinReady && addr.length < 8) {
      setDistanceKm(null);
      setServiceId(null);
      setKmLoading(false);
      emitKm(null);
      emitFee(null);
      return;
    }
    if (pinning && !pinReady) {
      // Đang geocode OSM — chờ xong rồi estimate (có pin hoặc fallback theo địa chỉ).
      return;
    }
    if (kmTimer.current) clearTimeout(kmTimer.current);
    kmTimer.current = setTimeout(() => {
      setKmLoading(true);
      setKmError(null);
      setStatusHint(pinReady ? "Đang tính KM Ahamove…" : "OSM chưa ra GPS — đang hỏi Ahamove theo địa chỉ…");
      void estimatePickupKm({
        officeLat: Number(officeLat),
        officeLng: Number(officeLng),
        officeAddress: officeAddress || undefined,
        ...(pinReady ? { pinLat: lat!, pinLng: lng! } : {}),
        pinAddress: addr || undefined,
        orderCode,
        ...(packages?.length ? { packages } : {}),
        ...(bulkyTier !== undefined ? { bulkyTier } : {}),
        tipUnits,
        ...(groupService ? { groupService } : {}),
      })
        .then((r) => {
          if (cancelled) return;
          const km = r.distanceKm != null ? Number(r.distanceKm) : null;
          if (km == null || Number.isNaN(km) || (strict && (!Number.isFinite(km) || km <= 0))) {
            const msg = "Ahamove trả về nhưng không có khoảng cách (distance)";
            setDistanceKm(null);
            setServiceId(r.serviceId ?? null);
            setKmError(msg);
            setStatusHint(msg);
            emitKm(null);
            emitFee(null);
            toastKey(`km-empty:${pinReady ? `${lat},${lng}` : addr}`, msg);
            return;
          }
          setDistanceKm(km);
          setServiceId(r.serviceId ?? null);
          setFeeBefore(r.totalPriceBeforePromo != null ? Number(r.totalPriceBeforePromo) : null);
          setPromoCode(r.promoCode?.trim() || null);
          setVoucherDiscount(r.voucherDiscount != null ? Number(r.voucherDiscount) : null);
          setBulky(!!r.bulkyTier);
          setEstGroupService(r.groupService?.trim() || null);
          setBikeHint(r.bikeHint?.trim() || null);
          setKmError(null);
          setPinError(null);
          setStatusHint(pinReady ? null : "KM theo địa chỉ Ahamove (OSM không định vị được)");
          emitKm(km);
          emitFee(r.totalPrice != null ? Number(r.totalPrice) : null);
          toastKey(
            `km-ok:${pinReady ? `${lat},${lng}` : addr}:${km}`,
            `Khoảng cách ${label}: ${km.toFixed(2)} km`,
            "success",
          );
        })
        .catch((e: any) => {
          if (cancelled) return;
          const msg = e?.message ?? "Không lấy được KM từ Ahamove";
          setDistanceKm(null);
          setServiceId(null);
          setKmError(msg);
          setStatusHint(msg);
          emitKm(null);
          emitFee(null);
          toastKey(`km-fail:${pinReady ? `${lat},${lng}` : addr}:${msg}`, msg);
        })
        .finally(() => {
          if (!cancelled) setKmLoading(false);
        });
    }, 500);
    return () => {
      if (strict) cancelled = true;
      if (kmTimer.current) clearTimeout(kmTimer.current);
    };
  }, [
    strict,
    resolvedAddress,
    enabled,
    officeReady,
    officeLat,
    officeLng,
    officeAddress,
    pinReady,
    pinning,
    lat,
    lng,
    address,
    label,
    orderCode,
    packages,
    bulkyTier,
    tipUnits,
    groupService,
    hideDistance,
  ]);

  function toastKey(key: string, message: string, kind: "error" | "success" = "error") {
    if (lastToastKey.current === key) return;
    lastToastKey.current = key;
    if (kind === "success") toast.success(message);
    else toast.error(message);
  }

  if (!enabled) return null;
  const hasAddress = Boolean(address.trim());

  return (
    <div className="w-full min-w-0 space-y-1.5">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {pinning ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--primary)]" aria-hidden /> : null}
        {pinning
          ? "Đang ping bản đồ theo địa chỉ đã chọn…"
          : fixedPin
            ? `Bản đồ ${label} — GPS lấy từ link Google Maps`
            : hasAddress
              ? `Bản đồ ${label} — kéo pin để chỉnh GPS`
              : `Bản đồ ${label} — chọn địa chỉ hoặc dán link trong popup địa chỉ`}
      </p>
      <div className="relative">
        <OfficeLocationMap
          showLink={false}
          className="h-64 min-h-52 w-full max-h-[22rem] overflow-hidden rounded-md border z-0 sm:h-72 [touch-action:pan-y]!"
          scrollWheelZoom={false}
          lat={lat}
          lng={lng}
          onPick={(a, b) => {
            setLat(a);
            setLng(b);
            setPinError(null);
            setStatusHint(null);
          }}
        />
        {pinning ? (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-md bg-white/55" role="status" aria-live="polite">
            <span className="flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs font-medium text-[var(--on-surface)] shadow">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--primary)]" aria-hidden />
              Đang ping bản đồ…
            </span>
          </div>
        ) : null}
      </div>
      {hideDistance ? null : (
      <div
        className={
          "rounded-md border px-3 py-2 text-sm " +
          (kmError || pinError
            ? "border-destructive/40 bg-destructive/5 text-destructive"
            : distanceKm != null
              ? "border-emerald-500/40 bg-emerald-500/5"
              : "bg-muted/40")
        }
      >
        {!officeReady ? (
          <span>VP chưa có GPS — vào Master dữ liệu → VP, chọn địa chỉ để lưu tọa độ, rồi chọn lại VP trên đơn.</span>
        ) : pinning || kmLoading ? (
          <span className="text-muted-foreground">{statusHint || (pinning ? "Đang định vị…" : "Đang tính KM Ahamove…")}</span>
        ) : distanceKm != null ? (
          showFee && fee != null ? (
            <AhamoveFeeEstimateSummary
              km={distanceKm}
              fee={fee}
              feeBefore={feeBefore}
              promoCode={promoCode}
              voucherDiscount={voucherDiscount}
              hint={
                !pinReady
                  ? "(theo địa chỉ Ahamove)"
                  : estGroupService && estGroupService !== "BIKE"
                    ? `(${estGroupService})`
                    : serviceId
                      ? `(${serviceId})`
                      : null
              }
              extra={
                <>
                  {bulky ? <div className="text-xs text-muted-foreground">Đã cộng phụ phí cồng kềnh.</div> : null}
                  {bikeHint ? <div className="text-xs text-muted-foreground">{bikeHint}</div> : null}
                </>
              }
            />
          ) : (
            <span>
              Khoảng cách: <strong>{distanceKm.toFixed(2)} km</strong>
              {serviceId ? <span className="ml-2 text-xs text-muted-foreground">({serviceId})</span> : null}
              {!pinReady ? (
                <span className="ml-2 text-xs text-muted-foreground">(theo địa chỉ Ahamove)</span>
              ) : null}
            </span>
          )
        ) : kmError ? (
          <span>{kmError}</span>
        ) : pinError ? (
          <span>{pinError}</span>
        ) : statusHint ? (
          <span className="text-muted-foreground">{statusHint}</span>
        ) : (
          <span className="text-muted-foreground">Chưa có KM — chọn đủ VP (có GPS) + địa chỉ</span>
        )}
      </div>
      )}
    </div>
  );
}
