import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { isNativeWebView } from "@/lib/native-shell";
import { getToken } from "@/lib/api/client";
import {
  getCustomerSession,
  setCustomerSession,
  type CustomerSession,
} from "@/lib/api/customer-portal-api";
import { CustomerLogin } from "@/components/customer/CustomerLogin";
import { CustomerCrm } from "@/components/customer/CustomerCrm";
import customerCrmCss from "@/styles/customer-crm.css?url";

const SITE_URL = "https://cpn.xevietnam.com";
const HOME_TITLE = "Chuyển phát nhanh X.E Việt Nam — Tạo đơn & tra cứu vận đơn";
const HOME_DESCRIPTION =
  "Chuyển phát nhanh X.E Việt Nam: tạo đơn gửi hàng và tra cứu vận đơn bằng mã đơn hoặc 4 số cuối SĐT người gửi/người nhận.";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: HOME_TITLE },
      { name: "description", content: HOME_DESCRIPTION },
      { property: "og:title", content: HOME_TITLE },
      { property: "og:description", content: HOME_DESCRIPTION },
      { property: "og:url", content: `${SITE_URL}/` },
      { name: "twitter:title", content: HOME_TITLE },
      { name: "twitter:description", content: HOME_DESCRIPTION },
    ],
    links: [
      { rel: "canonical", href: `${SITE_URL}/` },
      { rel: "stylesheet", href: customerCrmCss },
    ],
  }),
  component: IndexPage,
});

function CustomerArea() {
  const [customer, setCustomer] = useState<CustomerSession | null | undefined>(undefined);

  useEffect(() => {
    setCustomer(getCustomerSession());
  }, []);

  if (customer === undefined) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F3F4F6] text-sm text-[#475569]">
        Đang tải…
      </div>
    );
  }
  if (!customer) return <CustomerLogin onLoggedIn={setCustomer} />;
  return (
    <CustomerCrm
      session={customer}
      onLogout={() => {
        setCustomerSession(null);
        setCustomer(null);
      }}
    />
  );
}

function IndexPage() {
  const { session, hydrated } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!hydrated) return;
    if (!session) return;

    if (isNativeWebView()) {
      navigate({ to: "/native", replace: true });
      return;
    }

    if (session.role === "KT") {
      navigate({ to: "/danh-sach-phieu-thu", replace: true });
      return;
    }
    if (session.role === "AD") {
      navigate({ to: "/tai-khoan", replace: true });
      return;
    }
    if (session.role === "DT") {
      navigate({ to: "/van-don", replace: true });
      return;
    }
    if (session.role === "LX") {
      navigate({ to: "/hang-cho-len-xe", replace: true });
      return;
    }
    if (session.role === "TX" || session.role === "NV") {
      navigate({ to: "/tac-vu", replace: true });
      return;
    }
    navigate({ to: "/dashboard", replace: true });
  }, [hydrated, session, navigate]);

  if (!hydrated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F3F4F6] text-sm text-[#475569]">
        Đang tải…
      </div>
    );
  }

  // Native WebView: wait for token injection before showing guest landing.
  if (!session && isNativeWebView() && !getToken()) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F3F4F6] text-sm text-[#475569]">
        Đang kết nối ứng dụng…
      </div>
    );
  }

  if (!session) {
    return <CustomerArea />;
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F3F4F6] text-sm text-[#475569]">
      Đang chuyển hướng…
    </div>
  );
}
