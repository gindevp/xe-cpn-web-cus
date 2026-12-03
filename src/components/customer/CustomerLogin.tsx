import { Link } from "@tanstack/react-router";
import xeLogo from "@/assets/logo-xe.png";
import { ArrowLeft, ArrowRight, Check, Loader2, MessageSquare, Package, Phone, Search, Smartphone, User } from "lucide-react";
import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from "react";
import {
  normalizeCustomerPhone,
  sendCustomerOtp,
  setCustomerSession,
  verifyCustomerOtp,
  type CustomerSession,
} from "@/lib/api/customer-portal-api";

type Step = "choose" | "phone" | "otp";

const OTP_LEN = 6;

function formatPhoneInput(raw: string) {
  const d = raw.replace(/\D/g, "").slice(0, 10);
  if (d.length <= 4) return d;
  if (d.length <= 7) return `${d.slice(0, 4)} ${d.slice(4)}`;
  return `${d.slice(0, 4)} ${d.slice(4, 7)} ${d.slice(7)}`;
}

function formatPhoneDisplay(p: string) {
  const d = p.replace(/\D/g, "");
  if (d.length === 10) return `${d.slice(0, 4)} ${d.slice(4, 7)} ${d.slice(7)}`;
  return p;
}

function errorText(e: unknown) {
  return e instanceof Error && e.message ? e.message : "Không kết nối được máy chủ — thử lại sau";
}

/** Trang khách chưa đăng nhập — chọn hướng → phone → OTP. */
export function CustomerLogin({ onLoggedIn }: { onLoggedIn: (s: CustomerSession) => void }) {
  const [step, setStep] = useState<Step>("choose");
  const [phoneInput, setPhoneInput] = useState("");
  const [phone, setPhone] = useState("");
  const [phoneError, setPhoneError] = useState("");
  const [sending, setSending] = useState(false);
  const [resendAt, setResendAt] = useState(0);

  const sendOtp = async (target: string) => {
    setSending(true);
    try {
      const r = await sendCustomerOtp(target);
      setResendAt(Date.now() + (r.resendAfterSeconds ?? 60) * 1000);
      return true;
    } catch (e) {
      setPhoneError(errorText(e));
      return false;
    } finally {
      setSending(false);
    }
  };

  const submitPhone = async (e: FormEvent) => {
    e.preventDefault();
    const p = normalizeCustomerPhone(phoneInput);
    if (!p) {
      setPhoneError("Số điện thoại không hợp lệ (10 số, bắt đầu bằng 03, 05, 07, 08 hoặc 09)");
      return;
    }
    setPhoneError("");
    if (p === phone && resendAt > Date.now()) {
      setStep("otp");
      return;
    }
    setPhone(p);
    if (await sendOtp(p)) setStep("otp");
  };

  const phoneField = (
    <div className={`field ${phoneError ? "error" : ""}`}>
      <label htmlFor="kh-phone">Số điện thoại</label>
      <div className="field-box">
        <Phone size={20} strokeWidth={1.8} aria-hidden />
        <input
          id="kh-phone"
          autoFocus
          type="tel"
          inputMode="numeric"
          autoComplete="tel"
          placeholder="09xx xxx xxx"
          value={phoneInput}
          onChange={(e) => {
            setPhoneInput(formatPhoneInput(e.target.value));
            if (phoneError) setPhoneError("");
          }}
        />
        {phoneInput ? (
          <button
            type="button"
            className="field-clear"
            aria-label="Xoá số đã nhập"
            onClick={() => setPhoneInput("")}
          >
            ×
          </button>
        ) : null}
      </div>
      {phoneError ? <p className="err">{phoneError}</p> : <span className="field-hint">Dùng số bạn thường gửi hàng để xem lại các đơn cũ.</span>}
    </div>
  );

  const otpEl =
    step === "otp" ? (
      <OtpStep
        phone={phone}
        resendAt={resendAt}
        resending={sending}
        onBack={() => setStep("phone")}
        onResend={async () => {
          setPhoneError("");
          const ok = await sendOtp(phone);
          return ok ? null : "resend-failed";
        }}
        resendError={phoneError}
        onVerified={(s) => {
          setCustomerSession(s);
          onLoggedIn(s);
        }}
      />
    ) : null;

  if (step === "choose") {
    return (
      <div className="kh-login kh-entry">
        <header className="kh-entry-header">
          <div className="kh-entry-brand">
            <img src={xeLogo} alt="X.E VIETNAM" className="kh-entry-logo" />
            <span className="kh-entry-sep" aria-hidden />
            <div className="kh-entry-brand-text">
              <strong>Chuyển phát nhanh</strong>
              <span className="kh-entry-brand-sub">Gửi hàng Hà Nội và các tỉnh</span>
            </div>
          </div>
        </header>

        <main className="kh-entry-main">
          <div className="kh-entry-intro">
            <h1>Hôm nay bạn cần gì?</h1>
            <p>Đăng nhập để dùng đầy đủ tính năng, hoặc tạo đơn và tra cứu ngay mà không cần tài khoản.</p>
          </div>

          <div className="kh-entry-grid">
            <button type="button" className="kh-entry-card primary" onClick={() => setStep("phone")}>
              <div className="kh-entry-card-top">
                <span className="kh-entry-ico" aria-hidden>
                  <User size={22} strokeWidth={1.8} />
                </span>
                <div className="kh-entry-card-head">
                  <h2>Đăng nhập</h2>
                  <p className="kh-entry-desc-desktop">Bằng số điện thoại, nhận mã xác minh qua tin nhắn.</p>
                  <p className="kh-entry-desc-mobile">Bằng số điện thoại</p>
                </div>
                <ArrowRight size={20} strokeWidth={1.8} className="kh-entry-arrow-mobile" aria-hidden />
              </div>

              <div className="kh-entry-divider-mobile" aria-hidden />

              <ul className="kh-entry-perks">
                <li>
                  <Check size={15} strokeWidth={2.2} aria-hidden /> Tạo đơn nhanh hơn
                </li>
                <li>
                  <Check size={15} strokeWidth={2.2} aria-hidden /> Xem lại lịch sử gửi hàng
                </li>
              </ul>

              <span className="kh-entry-cta">
                Đăng nhập ngay <ArrowRight size={16} strokeWidth={2} aria-hidden />
              </span>
            </button>

            <Link to="/tao-don" className="kh-entry-card">
              <div className="kh-entry-card-top">
                <span className="kh-entry-ico" aria-hidden>
                  <Package size={22} strokeWidth={1.8} />
                </span>
                <div className="kh-entry-card-head">
                  <h2>Tạo đơn nhanh</h2>
                  <p className="kh-entry-desc-desktop">
                    Gửi hàng ngay, không cần đăng nhập. Điền người nhận và thông tin hàng là xong.
                  </p>
                  <p className="kh-entry-desc-mobile">Gửi hàng ngay, không cần đăng nhập</p>
                </div>
                <ArrowRight size={20} strokeWidth={1.8} className="kh-entry-arrow-mobile" aria-hidden />
              </div>

              <span className="kh-entry-cta">
                Tạo đơn <ArrowRight size={16} strokeWidth={2} aria-hidden />
              </span>
            </Link>

            <Link to="/tra-cuu" className="kh-entry-card">
              <div className="kh-entry-card-top">
                <span className="kh-entry-ico" aria-hidden>
                  <Search size={22} strokeWidth={1.8} />
                </span>
                <div className="kh-entry-card-head">
                  <h2>Tra cứu đơn</h2>
                  <p className="kh-entry-desc-desktop">Nhập mã vận đơn để xem hành trình và xuất hóa đơn.</p>
                  <p className="kh-entry-desc-mobile">Xem hành trình và xuất hóa đơn</p>
                </div>
                <ArrowRight size={20} strokeWidth={1.8} className="kh-entry-arrow-mobile" aria-hidden />
              </div>

              <span className="kh-entry-cta">
                Tra cứu <ArrowRight size={16} strokeWidth={2} aria-hidden />
              </span>
            </Link>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="kh-login">
      <div className="login-desktop">
        <div className="login-desktop-grid">
          <section className="login-hero">
            <p className="eyebrow" style={{ color: "#dae2ff" }}>
              CHUYỂN PHÁT NHANH X.E VIỆT NAM
            </p>
            <div>
              <h2>Gửi hàng Hà Nội và các tỉnh, theo dõi đơn ngay trên web</h2>
              <p>Đăng nhập để tạo đơn nhanh hơn, xem hành trình và lịch sử gửi hàng của bạn.</p>
            </div>
            <div className="login-chips">
              <span>
                <Package size={16} /> Tạo đơn
              </span>
              <span>
                <Search size={16} /> Tra cứu đơn
              </span>
              <span>
                <Smartphone size={16} /> Lịch sử gửi hàng
              </span>
            </div>
          </section>
          <section className="login-card">
            {step === "otp" ? (
              otpEl
            ) : (
              <form onSubmit={submitPhone} noValidate className="login-phone-form">
                <button type="button" className="text-back" onClick={() => setStep("choose")}>
                  <ArrowLeft size={18} strokeWidth={2} /> Quay lại
                </button>
                <div className="login-title-block">
                  <h1>Chuyển phát nhanh X.E Việt Nam — Đăng nhập bằng số điện thoại</h1>
                  <p className="sub desktop-sub">Chúng tôi sẽ gửi mã xác minh gồm 6 chữ số qua tin nhắn tới số của bạn.</p>
                </div>
                {phoneField}
                <div className="login-actions">
                  <button type="submit" className="btn-primary" disabled={sending}>
                    {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Nhận mã xác minh
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      </div>

      <div className="login-mobile">
        <header className="login-mobile-head">
          {step === "otp" ? (
            <button type="button" className="icon-back" aria-label="Quay lại" onClick={() => setStep("phone")}>
              <ArrowLeft size={24} />
            </button>
          ) : (
            <button type="button" className="icon-back" aria-label="Quay lại" onClick={() => setStep("choose")}>
              <ArrowLeft size={24} />
            </button>
          )}
        </header>
        <main className="login-mobile-main">
          {step === "otp" ? (
            otpEl
          ) : (
            <form onSubmit={submitPhone} noValidate className="login-phone-form mobile">
              <div className="flex flex-col gap-4">
                <img src={xeLogo} alt="X.E Việt Nam" className="login-logo" />
                <div className="login-title-block">
                  <p className="eyebrow">CHUYỂN PHÁT NHANH X.E VIỆT NAM</p>
                  <h1>Chuyển phát nhanh X.E Việt Nam — Đăng nhập bằng số điện thoại</h1>
                  <p className="sub">Chúng tôi sẽ gửi mã xác minh gồm 6 chữ số qua tin nhắn tới số của bạn.</p>
                </div>
              </div>
              {phoneField}
              <div className="login-actions mobile-actions">
                <button type="submit" className="btn-primary" disabled={sending}>
                  {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Nhận mã xác minh
                </button>
              </div>
            </form>
          )}
        </main>
      </div>
    </div>
  );
}

function OtpStep({
  phone,
  resendAt,
  resending,
  resendError,
  onBack,
  onResend,
  onVerified,
}: {
  phone: string;
  resendAt: number;
  resending: boolean;
  resendError: string;
  onBack: () => void;
  onResend: () => Promise<string | null>;
  onVerified: (s: CustomerSession) => void;
}) {
  const [digits, setDigits] = useState<string[]>(() => Array(OTP_LEN).fill(""));
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const refs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    refs.current[0]?.focus();
  }, []);

  const code = digits.join("");
  const complete = code.length === OTP_LEN && digits.every((d) => d !== "");
  const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const hasError = !!(error || resendError);

  const setDigit = (i: number, v: string) => {
    const d = v.replace(/\D/g, "").slice(-1);
    setDigits((prev) => {
      const next = [...prev];
      next[i] = d;
      return next;
    });
    if (d && i < OTP_LEN - 1) refs.current[i + 1]?.focus();
  };

  const onKey = (i: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && !digits[i] && i > 0) {
      refs.current[i - 1]?.focus();
    }
  };

  const onPaste = (e: ClipboardEvent) => {
    e.preventDefault();
    const raw = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, OTP_LEN);
    if (!raw) return;
    setDigits(Array.from({ length: OTP_LEN }, (_, i) => raw[i] ?? ""));
    refs.current[Math.min(raw.length, OTP_LEN) - 1]?.focus();
  };

  const verify = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!complete || verifying) return;
    setVerifying(true);
    setError("");
    try {
      const s = await verifyCustomerOtp(phone, code);
      onVerified(s);
    } catch (err) {
      setError(errorText(err));
      setDigits(Array(OTP_LEN).fill(""));
      refs.current[0]?.focus();
    } finally {
      setVerifying(false);
    }
  };

  useEffect(() => {
    if (complete) void verify();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- auto-submit when 6 digits filled
  }, [complete]);

  return (
    <form onSubmit={verify} className="login-otp-form" noValidate>
      <button type="button" className="text-back desktop-only" onClick={onBack}>
        <ArrowLeft size={18} strokeWidth={2} /> Quay lại
      </button>
      <div className="flex flex-col gap-4">
        <div className="login-icon mobile-only">
          <MessageSquare size={28} strokeWidth={1.8} />
        </div>
        <div className="login-title-block">
          <h1>Nhập mã xác minh</h1>
          <p className="sub">Mã gồm 6 chữ số đã được gửi tới</p>
          <div className="otp-phone-row">
            <strong>{formatPhoneDisplay(phone)}</strong>
            <button type="button" className="link-pill" onClick={onBack}>
              Đổi số
            </button>
          </div>
        </div>
      </div>
      <fieldset className="otp-fieldset">
        <legend>Mã xác minh</legend>
        <div className="otp-row" onPaste={onPaste}>
          {digits.map((d, i) => (
            <input
              key={i}
              ref={(el) => {
                refs.current[i] = el;
              }}
              className={`otp-box ${hasError ? "error" : ""}`}
              inputMode="numeric"
              maxLength={1}
              aria-label={`Số thứ ${i + 1}`}
              value={d}
              onChange={(e) => setDigit(i, e.target.value)}
              onKeyDown={(e) => onKey(i, e)}
            />
          ))}
        </div>
        {hasError ? <p className="err">{error || resendError}</p> : null}
        {wait > 0 ? (
          <p className="resend">Gửi lại mã sau <strong>{wait}s</strong></p>
        ) : (
          <div className="resend-row">
            <span>Chưa nhận được mã?</span>
            <button type="button" className="btn-resend" disabled={resending} onClick={() => void onResend()}>
              {resending ? "Đang gửi…" : "Gửi lại mã"}
            </button>
          </div>
        )}
      </fieldset>
      <button type="submit" className="btn-primary" disabled={!complete || verifying}>
        {verifying ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        Xác nhận
      </button>
    </form>
  );
}
