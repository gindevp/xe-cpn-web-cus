import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { VehicleRevenueBucket, VehicleRevenueSplit } from "@/lib/api/finance-config-api";

function moneyShort(n: number) {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) {
    return `${(n / 1_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}tr`;
  }
  if (abs >= 1_000) {
    return `${Math.round(n / 1_000).toLocaleString("vi-VN")}k`;
  }
  return `${Math.round(n).toLocaleString("vi-VN")}đ`;
}

function pct(part: number, total: number) {
  if (!(total > 0)) return 0;
  return (part / total) * 100;
}

function pctLabel(part: number, total: number) {
  return `${pct(part, total).toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

function perTrip(bucket: VehicleRevenueBucket) {
  if (!bucket.trips) return "—";
  return moneyShort(bucket.revenue / bucket.trips);
}

function kg(n: number) {
  return `${Math.round(n).toLocaleString("vi-VN")} kg`;
}

function VehicleCard({
  title,
  note,
  tone,
  bucket,
  total,
}: {
  title: string;
  note: string;
  tone: "limo" | "truck";
  bucket: VehicleRevenueBucket;
  total: number;
}) {
  return (
    <article className={`vr-card vr-${tone}`}>
      <div className="vr-card-head">
        <span className="vr-ic" aria-hidden="true">
          <span className="ms">{tone === "limo" ? "airport_shuttle" : "local_shipping"}</span>
        </span>
        <div className="vr-card-title">
          <strong>{title}</strong>
          <span>{note}</span>
        </div>
        <span className="vr-pct">{pctLabel(bucket.revenue, total)}</span>
      </div>
      <div className="vr-money">{moneyShort(bucket.revenue)}</div>
      <dl className="vr-stats">
        <div>
          <dt>Số đơn</dt>
          <dd>{bucket.orders.toLocaleString("vi-VN")}</dd>
        </div>
        <div>
          <dt>Số chuyến</dt>
          <dd>{bucket.trips.toLocaleString("vi-VN")}</dd>
        </div>
        <div>
          <dt>Doanh thu / chuyến</dt>
          <dd>{perTrip(bucket)}</dd>
        </div>
        <div>
          <dt>Khối lượng</dt>
          <dd>{kg(bucket.weightKg)}</dd>
        </div>
      </dl>
    </article>
  );
}

export function VehicleRevenueCard({
  data,
  officeLabel,
  from,
  to,
  loading,
}: {
  data?: VehicleRevenueSplit | null;
  officeLabel: string;
  from: string;
  to: string;
  loading: boolean;
}) {
  const total = data?.totalRevenue ?? 0;
  const limo = data?.limo;
  const truck = data?.truck;
  const open = data?.unassigned;
  const range = `${from.slice(8, 10)}/${from.slice(5, 7)} - ${to.slice(8, 10)}/${to.slice(5, 7)}/${to.slice(0, 4)}`;

  return (
    <section className="card vr">
      <div className="vr-head">
        <div>
          <h2 className="card-title sec-title">
            <span className="sec-ic" aria-hidden="true">
              <span className="ms">local_shipping</span>
            </span>
            Doanh thu theo loại xe
          </h2>
          <div className="lab muted" style={{ marginTop: 4 }}>
            {officeLabel} · {range}
          </div>
        </div>
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button" className="vr-help">
                <span className="ms" aria-hidden="true">
                  info
                </span>
                Cách tính
              </button>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs">
              Cùng doanh thu Tổng quan: đơn tạo trong khoảng, theo văn phòng gửi, đã trừ phí giao
              đối tác. Mỗi đơn tính một lần theo chuyến còn hiệu lực được gán sớm nhất. Xe limo là
              xe khách. Xe tải gồm xe tải và xe đối tác. Nhóm còn lại gồm đơn chưa xếp xe hoặc chưa rõ loại xe.
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>

      {loading && !data ? (
        <div className="lab muted">Đang tải doanh thu theo loại xe…</div>
      ) : !limo || !truck || !open ? (
        <div className="lab muted">Chưa có số liệu loại xe.</div>
      ) : (
        <>
          <div
            className="vr-bar"
            role="img"
            aria-label={`Limo ${pctLabel(limo.revenue, total)}, xe tải ${pctLabel(truck.revenue, total)}, chưa xếp xe ${pctLabel(open.revenue, total)}`}
          >
            <i className="limo" style={{ width: `${pct(limo.revenue, total)}%` }} />
            <i className="truck" style={{ width: `${pct(truck.revenue, total)}%` }} />
            <i className="open" style={{ width: `${pct(open.revenue, total)}%` }} />
          </div>
          <div className="vr-grid">
            <VehicleCard
              title="Xe limo"
              note="Hàng gửi kèm xe khách limousine"
              tone="limo"
              bucket={limo}
              total={total}
            />
            <VehicleCard
              title="Xe tải"
              note="Xe tải chuyên chở hàng"
              tone="truck"
              bucket={truck}
              total={total}
            />
          </div>
          <div className="vr-open">
            <span className="vr-open-dot" aria-hidden="true" />
            <span>
              Chưa xếp / chưa rõ loại xe · {pctLabel(open.revenue, total)} · {open.orders.toLocaleString("vi-VN")}{" "}
              đơn
            </span>
            <strong>{moneyShort(open.revenue)}</strong>
          </div>
        </>
      )}
    </section>
  );
}
