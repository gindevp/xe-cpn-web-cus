import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NameInput } from "@/components/NameInput";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useStore, type VehicleRec } from "@/lib/store";
import { toast } from "sonner";
import { isValidVnPlate, normalizePlate } from "@/lib/vehicle-plate";

/** Giống form «Xe tải» ở màn gán xe. */
export const TAI_TRONG_OPTIONS = [
  "1.5 tấn",
  "2.5 tấn",
  "5 tấn",
  "8 tấn",
  "10 tấn",
  "15 tấn",
];

export function truckTypeFromTaiTrong(taiTrong: string): { vehicleType: string; capacity: number } {
  const n = Number.parseFloat(taiTrong.replace(",", "."));
  const tons = Number.isFinite(n) ? n : 5;
  return {
    vehicleType: `Xe tải ${taiTrong}`,
    capacity: Math.round(tons * 1000),
  };
}

function taiTrongFromVehicle(v?: VehicleRec | null): string {
  if (!v) return "";
  const tons = v.capacity > 0 ? v.capacity / 1000 : 0;
  const fromType = (v.vehicleType ?? "").match(/([\d.,]+)\s*ton/i)?.[1];
  const label =
    TAI_TRONG_OPTIONS.find((o) => Math.abs(Number.parseFloat(o) - tons) < 0.01) ??
    (fromType
      ? TAI_TRONG_OPTIONS.find((o) => Math.abs(Number.parseFloat(o) - Number.parseFloat(fromType.replace(",", "."))) < 0.01)
      : undefined) ??
    (tons > 0 ? `${tons} tấn` : "");
  return label;
}

export function VehicleFormDialog({
  mode,
  initial,
  onClose,
  /** Form thêm từ tab gán xe đối tác: mặc định xe đối tác, ẩn checkbox. */
  forcePartnerTruck,
}: {
  mode: "create" | "edit";
  initial?: VehicleRec;
  onClose: () => void;
  forcePartnerTruck?: boolean;
}) {
  const drivers = useStore((s) => s.drivers);
  const [bks, setBks] = useState(initial?.bks ?? "");
  const [driverName, setDriverName] = useState(initial?.driverName ?? "");
  const [taiTrong, setTaiTrong] = useState(() => taiTrongFromVehicle(initial));
  const [note, setNote] = useState(initial?.note ?? "");
  const [active, setActive] = useState(initial?.active !== false);
  const [partnerTruck, setPartnerTruck] = useState(
    forcePartnerTruck === true || initial?.partnerTruck === true,
  );
  const [saving, setSaving] = useState(false);

  const taiTrongOptions = useMemo(() => {
    const extra = taiTrong && !TAI_TRONG_OPTIONS.includes(taiTrong) ? [taiTrong] : [];
    return [...TAI_TRONG_OPTIONS, ...extra];
  }, [taiTrong]);

  const isPartner = forcePartnerTruck === true || partnerTruck;

  const submit = async () => {
    const plate = normalizePlate(bks.trim());
    const drv = driverName.trim();
    if (!isPartner) {
      if (!plate) return toast.error("Nhập biển kiểm soát");
      if (!isValidVnPlate(plate) && !isValidVnPlate(bks.trim())) {
        return toast.error("Biển không đúng định dạng (vd 29H88524 hoặc 29H-885.24)");
      }
      if (!drv) return toast.error("Nhập tên tài xế");
      if (!taiTrong.trim()) return toast.error("Chọn tải trọng");
    }

    const sized = truckTypeFromTaiTrong(taiTrong.trim() || "0 tấn");
    const rec: VehicleRec = {
      ...initial,
      bks: isPartner ? (initial?.bks?.trim() || "") : plate || bks.trim().toUpperCase(),
      vehicleType: isPartner && !taiTrong.trim() ? "Xe đối tác" : sized.vehicleType,
      capacity: isPartner && !taiTrong.trim() ? (initial?.capacity ?? 0) : sized.capacity,
      driverName: isPartner ? drv || undefined : drv,
      note: note.trim() || undefined,
      active,
      partnerTruck: isPartner,
      volumeM3: undefined,
      officeCode: initial?.officeCode,
    };

    setSaving(true);
    try {
      if (mode === "create") useStore.getState().addVehicle(rec);
      else useStore.getState().updateVehicle(initial!.bks, rec);
      toast.success(mode === "create" ? "Đã thêm xe tải" : "Đã lưu xe tải");
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{mode === "create" ? "Thêm xe tải" : "Sửa xe tải"}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {isPartner ? (
            <p className="text-sm text-muted-foreground sm:col-span-2">
              {initial?.bks
                ? `Mã xe ${initial.bks}. Không cần biển số hay tài xế.`
                : "Đánh dấu xe đối tác. Mã xe tự sinh khi lưu (XD0001, XD0002, …). Không cần biển số hay tài xế."}
            </p>
          ) : (
            <>
          <div className="space-y-1.5">
            <Label>Biển kiểm soát *</Label>
            <Input
              value={bks}
              onChange={(e) => setBks(e.target.value.toUpperCase())}
              placeholder="Nhập BKS, vd 29H88524"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Tên tài xế *</Label>
            <NameInput
              preserveCase
              value={driverName}
              onChange={setDriverName}
              placeholder="Nhập tên tài xế…"
              list="master-truck-driver-suggestions"
            />
            <datalist id="master-truck-driver-suggestions">
              {drivers.map((d) => (
                <option key={d} value={d} />
              ))}
            </datalist>
          </div>
            </>
          )}
          {!isPartner ? (
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Tải trọng *</Label>
            <select
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              value={taiTrong}
              onChange={(e) => setTaiTrong(e.target.value)}
            >
              <option value="">Chọn tải trọng</option>
              {taiTrongOptions.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </div>
          ) : null}
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Ghi chú</Label>
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Tuỳ chọn" />
          </div>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <Checkbox checked={active} onCheckedChange={(v) => setActive(Boolean(v))} />
            Đang hoạt động
          </label>
          {!forcePartnerTruck ? (
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <Checkbox checked={partnerTruck} onCheckedChange={(v) => setPartnerTruck(Boolean(v))} />
              Xe đối tác
            </label>
          ) : (
            <div className="lab muted sm:col-span-2">Xe đối tác — dùng khi gán hàng giao qua đối tác.</div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Hủy
          </Button>
          <Button onClick={() => void submit()} disabled={saving}>
            {saving ? "Đang lưu…" : "Lưu"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
