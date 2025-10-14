import { useCallback, useEffect, useState } from "react";
import { isAxiosError } from "axios";
import { useRouter } from "next/router";
import Sidebar from "../../components/Sidebar";
import {
  AuthSession,
  CustomerExtract,
  OrkaUnauthorizedError,
  getCustomerExtract,
  setCompanyCode,
} from "../../lib/orkaClient";

type DashboardSummary = {
  totalCash: number;
  totalBank: number;
  totalReceivables: number;
  totalPayables: number;
  netReceivable: number;
};

type AccountSnapshot = {
  code: string;
  name: string;
  balance: number;
  debit: number;
  credit: number;
  lastTransactionDate?: string;
};

function parseCodes(value?: string): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((item) =>
      item
        .trim()
        .replace(/^['"]+/, "")
        .replace(/['"]+$/, ""),
    )
    .filter(Boolean);
}

function toNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeExtract(
  code: string,
  extract: CustomerExtract | null | undefined,
): AccountSnapshot | null {
  if (!extract) {
    return null;
  }

  const name =
    extract.customerName ??
    extract.CariUnvan ??
    extract.CariAdi ??
    extract.CariTitle ??
    code;

  const balance = toNumber(extract.balance ?? extract.Bakiye);
  const debit = toNumber(extract.debit ?? extract.Borc);
  const credit = toNumber(extract.credit ?? extract.Alacak);

  const lastTransaction =
    extract.lastTransactionDate ??
    extract.SonIslemTarihi ??
    extract.transactions?.[0]?.date ??
    extract.transactions?.[0]?.Tarih;

  return {
    code,
    name,
    balance,
    debit,
    credit,
    lastTransactionDate: lastTransaction ?? undefined,
  };
}

const CASH_ACCOUNT_CODES = parseCodes(
  process.env.NEXT_PUBLIC_CASH_ACCOUNT_CODES,
);
const BANK_ACCOUNT_CODES = parseCodes(
  process.env.NEXT_PUBLIC_BANK_ACCOUNT_CODES,
);
const FINANCE_MONITOR_CODES = parseCodes(
  process.env.NEXT_PUBLIC_FINANCE_MONITOR_CODES,
);

function StatCard({
  title,
  value,
  subtitle,
}: {
  title: string;
  value: string;
  subtitle?: string;
}) {
  return (
    <div className="bg-white p-4 rounded shadow-sm border border-gray-100">
      <p className="text-sm text-gray-500">{title}</p>
      <p className="text-2xl font-semibold text-gray-900 mt-1">{value}</p>
      {subtitle ? (
        <p className="text-xs text-gray-400 mt-1">{subtitle}</p>
      ) : null}
    </div>
  );
}

function formatCurrency(amount: number) {
  return new Intl.NumberFormat("tr-TR", {
    style: "currency",
    currency: "TRY",
    maximumFractionDigits: 0,
  }).format(Number.isFinite(amount) ? amount : 0);
}

function formatDate(value?: string) {
  if (!value) return "-";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return value;
  }
  return parsed.toLocaleDateString("tr-TR");
}

export default function Dashboard() {
  const router = useRouter();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [cashAccounts, setCashAccounts] = useState<AccountSnapshot[]>([]);
  const [bankAccounts, setBankAccounts] = useState<AccountSnapshot[]>([]);
  const [customerAccounts, setCustomerAccounts] = useState<AccountSnapshot[]>(
    [],
  );
  const [missingAccounts, setMissingAccounts] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [selectedCompanyName, setSelectedCompanyName] = useState<string | null>(
    null,
  );
  const [selectedCompanyCode, setSelectedCompanyCode] = useState<string | null>(
    null,
  );

  const loadDashboard = useCallback(async () => {
    setError(null);
    setLoading(true);

    try {
      const token = typeof window !== "undefined"
        ? window.localStorage.getItem("orkaToken")
        : null;
      const tokenType = typeof window !== "undefined"
        ? window.localStorage.getItem("orkaTokenType")
        : null;

      if (!token || !tokenType) {
        router.replace("/");
        return;
      }

      const session: AuthSession = { token, tokenType };

      const storedCompanyCode = typeof window !== "undefined"
        ? window.localStorage.getItem("orkaCompanyCode")
        : null;
      const storedCompanyName = typeof window !== "undefined"
        ? window.localStorage.getItem("orkaCompanyName")
        : null;

      setSelectedCompanyCode(storedCompanyCode);
      setSelectedCompanyName(storedCompanyName);

      let activeSession = session;

      if (storedCompanyCode) {
        try {
          activeSession = await setCompanyCode(session, storedCompanyCode);
          window.localStorage.setItem("orkaToken", activeSession.token);
          window.localStorage.setItem("orkaTokenType", activeSession.tokenType);
        } catch (setCodeError) {
          if (
            setCodeError instanceof OrkaUnauthorizedError ||
            (isAxiosError(setCodeError) &&
              setCodeError.response?.status === 401)
          ) {
            window.localStorage.removeItem("orkaToken");
            window.localStorage.removeItem("orkaTokenType");
            window.localStorage.removeItem("orkaCompanyCode");
            window.localStorage.removeItem("orkaCompanyName");
            router.replace("/");
            return;
          }
          throw setCodeError;
        }
      }

      const uniqueCodes = Array.from(
        new Set([
          ...CASH_ACCOUNT_CODES,
          ...BANK_ACCOUNT_CODES,
          ...FINANCE_MONITOR_CODES,
        ]),
      );

      if (uniqueCodes.length === 0) {
        setSummary({
          totalCash: 0,
          totalBank: 0,
          totalReceivables: 0,
          totalPayables: 0,
          netReceivable: 0,
        });
        setCashAccounts([]);
        setBankAccounts([]);
        setCustomerAccounts([]);
        setMissingAccounts([]);
        setLastUpdated(new Date().toISOString());
        return;
      }

      const extracts = await Promise.all(
        uniqueCodes.map(async (code) => ({
          code,
          extract: await getCustomerExtract(activeSession, code),
        })),
      );

      const missing = extracts
        .filter((item) => !item.extract)
        .map((item) => item.code);

      const extractMap = new Map<string, CustomerExtract>();
      extracts.forEach(({ code, extract }) => {
        if (extract) {
          extractMap.set(code, extract);
        }
      });

      const toSnapshot = (code: string): AccountSnapshot | null =>
        normalizeExtract(code, extractMap.get(code));

      const cashList = CASH_ACCOUNT_CODES.map(toSnapshot)
        .filter(Boolean)
        .map((item) => item as AccountSnapshot)
        .sort((a, b) => b.balance - a.balance);

      const bankList = BANK_ACCOUNT_CODES.map(toSnapshot)
        .filter(Boolean)
        .map((item) => item as AccountSnapshot)
        .sort((a, b) => b.balance - a.balance);

      const monitorCodes = FINANCE_MONITOR_CODES.filter(
        (code) =>
          !CASH_ACCOUNT_CODES.includes(code) &&
          !BANK_ACCOUNT_CODES.includes(code),
      );

      const customerList = monitorCodes
        .map(toSnapshot)
        .filter(Boolean)
        .map((item) => item as AccountSnapshot)
        .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));

      const totalCash = cashList.reduce(
        (sum, account) => sum + account.balance,
        0,
      );
      const totalBank = bankList.reduce(
        (sum, account) => sum + account.balance,
        0,
      );

      const combined = [...cashList, ...bankList, ...customerList];

      const totalReceivables = combined.reduce((sum, account) => {
        return account.balance > 0 ? sum + account.balance : sum;
      }, 0);

      const totalPayables = combined.reduce((sum, account) => {
        return account.balance < 0 ? sum + Math.abs(account.balance) : sum;
      }, 0);

      const netReceivable = totalReceivables - totalPayables;

      setSummary({
        totalCash,
        totalBank,
        totalReceivables,
        totalPayables,
        netReceivable,
      });
      setCashAccounts(cashList);
      setBankAccounts(bankList);
      setCustomerAccounts(customerList);
      setMissingAccounts(missing);
      setLastUpdated(new Date().toISOString());
    } catch (err) {
      console.error(err);
      if (
        err instanceof OrkaUnauthorizedError ||
        (isAxiosError(err) && err.response?.status === 401)
      ) {
        window.localStorage.removeItem("orkaToken");
        window.localStorage.removeItem("orkaTokenType");
        window.localStorage.removeItem("orkaCompanyCode");
        window.localStorage.removeItem("orkaCompanyName");
        router.replace("/");
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : "Panele ait veriler alınırken bir sorun oluştu.",
      );
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    let ignore = false;

    const fetchData = async () => {
      if (ignore) return;
      await loadDashboard();
    };

    fetchData();

    return () => {
      ignore = true;
    };
  }, [loadDashboard]);

  const handleRetry = () => {
    loadDashboard();
  };

  const renderedSummary = summary;

  return (
    <div className="flex">
      <Sidebar />
      <main className="flex-1 p-6 bg-gray-50">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">
              Finansal Görünüm
            </h1>
            {lastUpdated ? (
              <div className="text-sm text-gray-500 space-y-1">
                {selectedCompanyName || selectedCompanyCode ? (
                  <p>
                    Firma:{" "}
                    <span className="font-medium text-gray-700">
                      {selectedCompanyName || "-"}
                    </span>
                    {selectedCompanyCode ? ` (${selectedCompanyCode})` : null}
                  </p>
                ) : null}
                <p>
                  Son güncelleme:{" "}
                  {new Date(lastUpdated).toLocaleString("tr-TR")}
                </p>
              </div>
            ) : null}
          </div>
          <div className="flex gap-2">
            <button
              onClick={handleRetry}
              className="px-4 py-2 bg-blue-600 text-white rounded shadow-sm hover:bg-blue-700 transition disabled:opacity-50"
              disabled={loading}
            >
              {loading ? "Yükleniyor..." : "Yenile"}
            </button>
          </div>
        </div>

        {missingAccounts.length > 0 ? (
          <div className="bg-yellow-50 border border-yellow-200 text-yellow-800 p-4 rounded mb-4">
            <p className="text-sm font-medium">
              Bazı hesap kodları için Orka API veri döndürmedi:
              {" "}
              {missingAccounts.join(", ")}. Kodları ve firma yılını kontrol edin.
            </p>
          </div>
        ) : null}

        {error ? (
          <div className="bg-red-50 border border-red-200 text-red-700 p-4 rounded mb-4">
            <p className="font-semibold">Veri alınamadı</p>
            <p className="text-sm mt-1">{error}</p>
            <button
              onClick={handleRetry}
              className="mt-3 px-3 py-1 bg-red-600 text-white rounded text-sm"
            >
              Tekrar dene
            </button>
          </div>
        ) : null}

        {!error && loading ? (
          <div className="bg-white rounded shadow-sm border border-gray-100 p-6 flex items-center justify-center">
            <div className="flex items-center gap-3">
              <span className="inline-block h-8 w-8 rounded-full border-4 border-blue-100 border-t-blue-600 animate-spin" />
              <span className="text-sm text-gray-600">
                Finansal veriler yükleniyor...
              </span>
            </div>
          </div>
        ) : null}

        {!loading &&
        !error &&
        renderedSummary &&
        (cashAccounts.length > 0 ||
          bankAccounts.length > 0 ||
          customerAccounts.length > 0) ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4 mb-6">
                <StatCard
                  title="Toplam Banka Bakiyesi"
                  value={formatCurrency(renderedSummary.totalBank)}
                />
                <StatCard
                  title="Toplam Kasa Bakiyesi"
                  value={formatCurrency(renderedSummary.totalCash)}
                />
                <StatCard
                  title="Alacak Toplamı"
                  value={formatCurrency(renderedSummary.totalReceivables)}
                />
                <StatCard
                  title="Borç Toplamı"
                  value={formatCurrency(renderedSummary.totalPayables)}
                />
                <StatCard
                  title="Net Cari Pozisyon"
                  value={formatCurrency(renderedSummary.netReceivable)}
                  subtitle={`Alacak: ${formatCurrency(renderedSummary.totalReceivables)} - Borç: ${formatCurrency(renderedSummary.totalPayables)}`}
                />
              </div>

              <section className="bg-white p-6 rounded shadow-sm border border-gray-100 mb-6">
                <h2 className="text-lg font-semibold text-gray-900 mb-4">
                  Banka Hesapları
                </h2>
                {bankAccounts.length > 0 ? (
                  <div className="overflow-x-auto -mx-4 sm:mx-0">
                    <table className="min-w-full divide-y divide-gray-200 text-sm">
                      <thead className="bg-gray-50">
                        <tr>
                          <th className="px-4 py-2 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                            Banka
                          </th>
                          <th className="px-4 py-2 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                            Bakiyeniz
                          </th>
                          <th className="px-4 py-2 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                            Borç
                          </th>
                          <th className="px-4 py-2 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                            Alacak
                          </th>
                          <th className="px-4 py-2 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                            Son İşlem
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {bankAccounts.map((account) => (
                          <tr key={account.code}>
                            <td className="px-4 py-2">
                              <p className="font-medium text-gray-900">
                                {account.name}
                              </p>
                              <p className="text-xs text-gray-500">
                                {account.code}
                              </p>
                            </td>
                            <td className="px-4 py-2 text-gray-900 font-medium">
                              {formatCurrency(account.balance)}
                            </td>
                            <td className="px-4 py-2 text-gray-700">
                              {formatCurrency(account.debit)}
                            </td>
                            <td className="px-4 py-2 text-gray-700">
                              {formatCurrency(account.credit)}
                            </td>
                            <td className="px-4 py-2 text-gray-600">
                              {formatDate(account.lastTransactionDate)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-sm text-gray-500">
                    Görüntülenecek banka hesabı bulunamadı. Lütfen
                    `NEXT_PUBLIC_BANK_ACCOUNT_CODES` içinde kod tanımlayın.
                  </p>
                )}
              </section>

              <section className="bg-white p-6 rounded shadow-sm border border-gray-100 mb-6">
                <h2 className="text-lg font-semibold text-gray-900 mb-4">
                  Kasa Hesapları
                </h2>
                {cashAccounts.length > 0 ? (
                  <div className="overflow-x-auto -mx-4 sm:mx-0">
                    <table className="min-w-full divide-y divide-gray-200 text-sm">
                      <thead className="bg-gray-50">
                        <tr>
                          <th className="px-4 py-2 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                            Kasa
                          </th>
                          <th className="px-4 py-2 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                            Bakiyeniz
                          </th>
                          <th className="px-4 py-2 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                            Borç
                          </th>
                          <th className="px-4 py-2 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                            Alacak
                          </th>
                          <th className="px-4 py-2 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                            Son İşlem
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {cashAccounts.map((account) => (
                          <tr key={account.code}>
                            <td className="px-4 py-2">
                              <p className="font-medium text-gray-900">
                                {account.name}
                              </p>
                              <p className="text-xs text-gray-500">
                                {account.code}
                              </p>
                            </td>
                            <td className="px-4 py-2 text-gray-900 font-medium">
                              {formatCurrency(account.balance)}
                            </td>
                            <td className="px-4 py-2 text-gray-700">
                              {formatCurrency(account.debit)}
                            </td>
                            <td className="px-4 py-2 text-gray-700">
                              {formatCurrency(account.credit)}
                            </td>
                            <td className="px-4 py-2 text-gray-600">
                              {formatDate(account.lastTransactionDate)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-sm text-gray-500">
                    Görüntülenecek kasa hesabı bulunamadı. Lütfen
                    `NEXT_PUBLIC_CASH_ACCOUNT_CODES` içinde kod tanımlayın.
                  </p>
                )}
              </section>

              <section className="bg-white p-6 rounded shadow-sm border border-gray-100">
                <h2 className="text-lg font-semibold text-gray-900 mb-4">
                  Cari Hesaplar (Borç / Alacak)
                </h2>
                {customerAccounts.length > 0 ? (
                  <div className="overflow-x-auto -mx-4 sm:mx-0">
                    <table className="min-w-full divide-y divide-gray-200 text-sm">
                      <thead className="bg-gray-50">
                        <tr>
                          <th className="px-4 py-2 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                            Cari
                          </th>
                          <th className="px-4 py-2 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                            Borç
                          </th>
                          <th className="px-4 py-2 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                            Alacak
                          </th>
                          <th className="px-4 py-2 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                            Bakiye
                          </th>
                          <th className="px-4 py-2 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                            Son İşlem
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {customerAccounts.map((account) => (
                          <tr key={account.code}>
                            <td className="px-4 py-2">
                              <p className="font-medium text-gray-900">
                                {account.name}
                              </p>
                              <p className="text-xs text-gray-500">
                                {account.code}
                              </p>
                            </td>
                            <td className="px-4 py-2 text-gray-700">
                              {formatCurrency(account.debit)}
                            </td>
                            <td className="px-4 py-2 text-gray-700">
                              {formatCurrency(account.credit)}
                            </td>
                            <td
                              className={`px-4 py-2 font-medium ${
                                account.balance < 0 ? "text-red-600" : "text-green-600"
                              }`}
                            >
                              {formatCurrency(account.balance)}
                            </td>
                            <td className="px-4 py-2 text-gray-600">
                              {formatDate(account.lastTransactionDate)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-sm text-gray-500">
                    İzlemek istediğiniz cari hesap kodlarını
                    `NEXT_PUBLIC_FINANCE_MONITOR_CODES` alanına ekleyin.
                  </p>
                )}
              </section>
            </>
          ) : null}

        {!loading &&
        !error &&
        renderedSummary &&
        cashAccounts.length === 0 &&
        bankAccounts.length === 0 &&
        customerAccounts.length === 0 ? (
            <div className="bg-white rounded shadow-sm border border-gray-100 p-6 text-sm text-gray-600">
              <p>
                Finansal veri gösterebilmek için `.env.local` dosyasında kasa,
                banka ve izlenecek cari hesap kodlarını tanımlayın. Ardından
                uygulamayı yeniden başlatın.
              </p>
            </div>
          ) : null}
      </main>
    </div>
  );
}
