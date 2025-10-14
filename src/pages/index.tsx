import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/router";
import {
  login,
  getCompanyCodes,
  setCompanyCode,
  CompanyRecord,
} from "../lib/orkaClient";

const API_KEY = process.env.NEXT_PUBLIC_API_KEY ?? "";
const DEFAULT_COMPANY_CODE = process.env.NEXT_PUBLIC_COMPANY_CODE ?? "4";
const DEFAULT_COMPANY_YEAR = Number(
  process.env.NEXT_PUBLIC_COMPANY_YEAR ?? new Date().getFullYear(),
);

function resolveCompanyCode(company: CompanyRecord | undefined): string {
  if (!company) return "";
  return company.veritabaniadi ?? company.VeritabaniAdi ?? "";
}

type Status =
  | "initial"
  | "checkingSession"
  | "loggingIn"
  | "loadingCompanies"
  | "selectingCompany"
  | "redirecting";

export default function LoginPage() {
  const router = useRouter();
  const [status, setStatus] = useState<Status>("initial");
  const [error, setError] = useState<string | null>(null);
  const [isMounted, setIsMounted] = useState(false);

  const statusMessage = useMemo<Record<Status, string>>(
    () => ({
      initial: "Orka API bağlantısı hazırlanıyor...",
      checkingSession: "Mevcut oturum kontrol ediliyor...",
      loggingIn: "Orka API'ye giriş yapılıyor...",
      loadingCompanies: "Firma listeniz yükleniyor...",
      selectingCompany: "Firma seçiminiz kaydediliyor...",
      redirecting: "Yönetici paneline yönlendiriliyorsunuz...",
    }),
    [],
  );

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    if (!isMounted) {
      return;
    }

    let cancelled = false;

    const bootstrapSession = async () => {
      if (!API_KEY) {
        setError("Ortam değişkenlerinde API anahtarı tanımlı değil.");
        return;
      }

      if (!DEFAULT_COMPANY_CODE) {
        setError("Varsayılan firma kodu bulunamadı.");
        return;
      }

      try {
        setStatus("checkingSession");
        const storedToken = localStorage.getItem("orkaToken");
        const storedTokenType = localStorage.getItem("orkaTokenType");

        if (storedToken && storedTokenType) {
          if (!cancelled) {
            setStatus("redirecting");
            router.replace("/dashboard");
          }
          return;
        }

        setStatus("loggingIn");
        const session = await login(API_KEY);
        if (cancelled) return;

        setStatus("loadingCompanies");
        const companies = await getCompanyCodes(
          session,
          Number.isNaN(DEFAULT_COMPANY_YEAR)
            ? new Date().getFullYear()
            : DEFAULT_COMPANY_YEAR,
        );
        if (cancelled) return;

        const fallbackCompany = companies[0];
        const selectedCompany =
          companies.find(
            (item) => resolveCompanyCode(item) === DEFAULT_COMPANY_CODE,
          ) ?? fallbackCompany;

        if (!selectedCompany) {
          throw new Error("Hiç firma bulunamadı.");
        }

        const companyCode = resolveCompanyCode(selectedCompany);
        const companyName =
          selectedCompany?.unvan1 ?? selectedCompany?.Unvan1 ?? "";
        if (!companyCode) {
          throw new Error("Seçilen firmanın veritabanı kodu bulunamadı.");
        }

        setStatus("selectingCompany");
        const companySession = await setCompanyCode(
          session,
          companyCode,
        );
        if (cancelled) return;

        localStorage.setItem("orkaToken", companySession.token);
        localStorage.setItem("orkaTokenType", companySession.tokenType);
        localStorage.setItem("orkaCompanyCode", companyCode);
        if (companyName) {
          localStorage.setItem("orkaCompanyName", companyName);
        } else {
          localStorage.removeItem("orkaCompanyName");
        }

        setStatus("redirecting");
        router.replace("/dashboard");
      } catch (err) {
        if (cancelled) return;

        console.error(err);
        setError(
          err instanceof Error
            ? err.message
            : "Orka API ile iletişim kurarken hata oluştu.",
        );
      }
    };

    bootstrapSession();

    return () => {
      cancelled = true;
    };
  }, [isMounted, router]);

  const handleRetry = () => {
    setError(null);
    setStatus("initial");
    window.location.reload();
  };

  const text = statusMessage[status] ?? statusMessage.initial;

  return (
    <div className="flex flex-col items-center justify-center h-screen bg-gray-100">
      <div className="bg-white p-8 rounded-lg shadow-md w-96 text-center space-y-4">
        <h1 className="text-2xl font-bold">Orka Yönetici Girişi</h1>
        {!isMounted ? (
          <p className="text-gray-600 text-sm">
            Orka arayüzü yükleniyor, lütfen bekleyin...
          </p>
        ) : error ? (
          <>
            <p className="text-red-500 text-sm">{error}</p>
            <button
              onClick={handleRetry}
              className="bg-blue-600 text-white px-4 py-2 rounded w-full"
            >
              Tekrar dene
            </button>
          </>
        ) : (
          <>
            <p className="text-gray-600 text-sm">{text}</p>
            <div className="flex justify-center">
              <span
                className="inline-block h-10 w-10 rounded-full border-4 border-blue-200 border-t-blue-600 animate-spin"
                aria-hidden="true"
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
