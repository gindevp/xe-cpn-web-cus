import { useEffect, useState } from "react";
import { askConfirm } from "@/components/m3/askConfirm";
import { M3ConfirmActions, M3Sheet, M3SheetTitle } from "@/components/m3/M3Sheet";
import {
  createLinehaulPartnerVehicle,
  deleteLinehaulPartnerVehicle,
  fetchLinehaulAgencies,
  fetchLinehaulPartnerVehicles,
  setLinehaulPartnerVehicleActive,
  updateLinehaulPartnerVehicle,
  type LinehaulAgency,
  type LinehaulPartnerVehicle,
} from "@/lib/api/linehaul-api";
import { toast } from "sonner";

type Dlg = {
  id?: number;
  code?: string;
  plate?: string;
  partnerCode: string;
  driverName?: string;
  driverPhone?: string;
  tried: boolean;
};

/** Mã xe hiển thị: mã tự sinh, hoặc biển cũ nếu dữ liệu trước đây có biển. */
function vehicleLabel(v: Pick<LinehaulPartnerVehicle, "plate" | "code">) {
  return (v.code || v.plate || "").trim();
}

export function PartnerVehicleMasterTab({
  writable,
  onCount,
}: {
  writable: boolean;
  onCount?: (n: number) => void;
}) {
  const [rows, setRows] = useState<LinehaulPartnerVehicle[]>([]);
  const [agencies, setAgencies] = useState<LinehaulAgency[]>([]);
  const [loading, setLoading] = useState(true);
  const [dlg, setDlg] = useState<Dlg | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = async () => {
    setLoading(true);
    try {
      const [list, agencyList] = await Promise.all([
        fetchLinehaulPartnerVehicles(false),
        fetchLinehaulAgencies(false).catch(() => []),
      ]);
      setRows(list);
      setAgencies(agencyList);
      onCount?.(list.length);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Không tải xe đối tác");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void reload();
  }, []);

  const save = async () => {
    if (!dlg) return;
    setDlg({ ...dlg, tried: true });
    if (!dlg.partnerCode.trim()) return toast.error("Chọn đối tác");
    setBusy(true);
    try {
      const body = {
        code: dlg.code ?? "",
        plate: dlg.plate ?? "",
        partnerCode: dlg.partnerCode,
        driverName: dlg.driverName ?? "",
        driverPhone: dlg.driverPhone ?? "",
        appAccount: null,
      };
      if (dlg.id != null) {
        await updateLinehaulPartnerVehicle(dlg.id, body);
        toast.success("Đã lưu xe");
      } else {
        await createLinehaulPartnerVehicle(body);
        toast.success("Đã thêm xe đối tác");
      }
      setDlg(null);
      await reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Không lưu được");
    } finally {
      setBusy(false);
    }
  };

  const ptnOpts = agencies.filter((a) => a.active || a.code === dlg?.partnerCode);

  return (
    <section className="card stack" style={{ gap: 16 }}>
      <div className="title-row" style={{ alignItems: "center" }}>
        <div>
          <h2 className="group-title sec-title num">
            <span className="sec-ic" aria-hidden="true">
              <span className="ms">airport_shuttle</span>
            </span>
            <span>Xe đối tác</span>
            <span className="count num">{rows.length}</span>
          </h2>
          <div className="lab muted">
            Đánh dấu xe đối tác và chọn đối tác. Không cần biển số hay tài xế — mã xe tự sinh (DT0001, DT0002, …).
          </div>
        </div>
        {writable ? (
          <button
            type="button"
            className="btn"
            onClick={() =>
              setDlg({
                partnerCode: "",
                tried: false,
              })
            }
          >
            <span className="ms" aria-hidden="true">
              add
            </span>
            Thêm xe đối tác
          </button>
        ) : null}
      </div>

      {loading ? (
        <div className="lab muted">Đang tải…</div>
      ) : rows.length === 0 ? (
        <div className="lab muted">Chưa có xe đối tác.</div>
      ) : (
        <div className="scroller">
          <table className="tbl md-pt" style={{ ["--tbl-min" as string]: "720px" }}>
            <thead>
              <tr>
                <th>Mã xe</th>
                <th>Đối tác</th>
                <th>Trạng thái</th>
                <th className="r">Tác vụ</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((v) => {
                const label = vehicleLabel(v) || "—";
                return (
                  <tr key={v.id}>
                    <td>
                      <span className="md-veh">
                        <span className="ms" aria-hidden="true">
                          airport_shuttle
                        </span>
                        <b className="num">{label}</b>
                      </span>
                      {v.plate && v.plate !== v.code ? <span className="sub num">{v.plate}</span> : null}
                    </td>
                    <td>{v.partnerCode}</td>
                    <td>
                      <span className={`tag sm ${v.active ? "ok" : "warn"}`}>
                        {v.active ? "Đang hoạt động" : "Tạm dừng"}
                      </span>
                    </td>
                    <td>
                      <div className="act">
                        <input
                          className="switch"
                          type="checkbox"
                          aria-label={`Bật xe ${label}`}
                          checked={v.active}
                          disabled={!writable}
                          onChange={(e) => {
                            void setLinehaulPartnerVehicleActive(v.id, e.target.checked)
                              .then(() => reload())
                              .catch((err) =>
                                toast.error(err instanceof Error ? err.message : "Không đổi trạng thái"),
                              );
                          }}
                        />
                        {writable ? (
                          <>
                            <button
                              type="button"
                              className="no"
                              aria-label={`Sửa xe ${label}`}
                              title="Sửa"
                              onClick={() =>
                                setDlg({
                                  id: v.id,
                                  code: v.code,
                                  plate: v.plate ?? "",
                                  partnerCode: v.partnerCode,
                                  driverName: v.driverName ?? "",
                                  driverPhone: v.driverPhone ?? "",
                                  tried: false,
                                })
                              }
                            >
                              <span className="ms">edit</span>
                            </button>
                            <button
                              type="button"
                              className="no"
                              aria-label={`Xoá xe ${label}`}
                              title="Xoá"
                              onClick={async () => {
                                if (!(await askConfirm(`Xoá xe ${label}?`))) return;
                                try {
                                  await deleteLinehaulPartnerVehicle(v.id);
                                  toast.success("Đã xoá");
                                  await reload();
                                } catch (e) {
                                  toast.error(e instanceof Error ? e.message : "Không xoá được");
                                }
                              }}
                            >
                              <span className="ms">delete</span>
                            </button>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="note">
        Chỉ đơn có tag &quot;Giao qua&quot; + tên đối tác mới gán được lên xe đối tác, đơn thường không gán vào xe này
        được. Tắt xe thì không chọn được khi gán chuyến (đơn đã gán giữ nguyên).
      </div>

      {dlg ? (
        <M3Sheet open onOpenChange={(o) => !o && !busy && setDlg(null)} variant="confirm" className="md-dlg">
          <M3SheetTitle>{dlg.id != null ? `Sửa xe ${dlg.code || ""}` : "Thêm xe đối tác"}</M3SheetTitle>
          <p className="lab muted" style={{ margin: 0 }}>
            {dlg.id != null
              ? `Mã xe ${dlg.code || "—"}. Không cần biển số hay tài xế.`
              : "Xe được đánh dấu là xe đối tác. Mã xe tự sinh khi lưu (DT0001, DT0002, …)."}
          </p>
          <label className={`field cfg-field${dlg.tried && !dlg.partnerCode ? " has-err" : ""}`} style={{ width: "100%" }}>
            <span className="l">Đối tác *</span>
            <span className="box input-box sel-box">
              <select
                aria-label="Đối tác"
                value={dlg.partnerCode}
                onChange={(e) => setDlg({ ...dlg, partnerCode: e.target.value })}
              >
                <option value="">Chọn đối tác</option>
                {ptnOpts.map((a) => (
                  <option key={a.code} value={a.code}>
                    {a.code} · {a.name}
                  </option>
                ))}
              </select>
              <span className="ms" aria-hidden="true">
                expand_more
              </span>
            </span>
            {dlg.tried && !dlg.partnerCode ? <span className="err-msg">Chọn đối tác</span> : null}
          </label>
          <M3ConfirmActions>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => setDlg(null)}>
              Huỷ
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => void save()}>
              {busy ? "Đang lưu…" : dlg.id != null ? "Lưu" : "Thêm xe"}
            </button>
          </M3ConfirmActions>
        </M3Sheet>
      ) : null}
    </section>
  );
}
