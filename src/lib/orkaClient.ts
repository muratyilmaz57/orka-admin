// src/lib/orkaClient.ts
import axios, { isAxiosError } from "axios";

const orkaApi = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL,
});

export type AuthSession = {
  token: string;
  tokenType: string;
};

export type Student = {
  ogrenciKodu: string;
  adi: string;
  soyadi: string;
  tcKimlikNr: string;
  sinif: string;
  bolum: string;
  telefon: string;
  email: string;
  adres: string;
  veliAdi: string;
  veliTelefon: string;
  kayitTarihi: string;
  durum: string;
};

export type StudentOrderSummary = {
  ogrenciKodu: string;
  ogrenciAdi: string;
  toplamTutar: number;
  odenenTutar: number;
  kalanTutar: number;
  taksitSayisi: number;
  sonOdemeTarihi: string;
};

export type CustomerTransaction = {
  Tarih?: string;
  date?: string;
  BelgeNo?: string;
  documentNumber?: string;
  Aciklama?: string;
  description?: string;
  Borc?: number;
  debit?: number;
  Alacak?: number;
  credit?: number;
  Bakiye?: number;
  balance?: number;
};

export type CustomerExtract = {
  customerCode?: string;
  customerName?: string;
  CariKodu?: string;
  CariUnvan?: string;
  CariAdi?: string;
  CariTitle?: string;
  balance?: number;
  Bakiye?: number;
  debit?: number;
  Borc?: number;
  credit?: number;
  Alacak?: number;
  lastTransactionDate?: string;
  SonIslemTarihi?: string;
  transactions?: CustomerTransaction[];
  Hareketler?: CustomerTransaction[];
  Transactions?: CustomerTransaction[];
};

export type CompanyRecord = {
  veritabaniadi?: string;
  VeritabaniAdi?: string;
  unvan1?: string;
  Unvan1?: string;
};

export class OrkaUnauthorizedError extends Error {
  statusCode: number;

  constructor(message?: string) {
    super(message ?? "Orka API oturumu doğrulanamadı.");
    this.name = "OrkaUnauthorizedError";
    this.statusCode = 401;
  }
}

type OrkaResponse<T> = {
  Data?: T;
  Success?: boolean;
  Message?: string;
};

const DEFAULT_COMPANY_YEAR = Number(
  process.env.NEXT_PUBLIC_COMPANY_YEAR ?? new Date().getFullYear(),
);

function getCompanyYear(): number {
  return Number.isNaN(DEFAULT_COMPANY_YEAR)
    ? new Date().getFullYear()
    : DEFAULT_COMPANY_YEAR;
}

function extractErrorMessage(error: unknown): string | undefined {
  if (!error) return undefined;
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof (error as { message: unknown }).message === "string"
  ) {
    return (error as { message: string }).message;
  }
  return undefined;
}

function isRecordNotFoundError(error: unknown): boolean {
  const message = extractErrorMessage(error);
  if (!message) return false;
  return (
    message.includes("Kayıt bulunamadı") ||
    message.includes("Record not found")
  );
}

function buildAuthHeader(session: AuthSession) {
  const rawToken = session.token?.trim();
  if (!rawToken) {
    throw new Error("Geçersiz oturum token'ı alındı.");
  }

  if (/^bearer\s+/i.test(rawToken)) {
    return rawToken;
  }

  const scheme = session.tokenType?.trim();
  if (!scheme) {
    return rawToken;
  }
  return `${scheme} ${rawToken}`;
}

type SessionPayload = {
  Token?: string;
  token?: string;
  TokenType?: string;
  tokenType?: string;
};

function normalizeSession(data: SessionPayload | null | undefined): AuthSession {
  const token = data?.Token ?? data?.token;
  if (!token) {
    throw new Error("Orka API yanıtında erişim token'ı bulunamadı.");
  }
  return {
    token,
    tokenType: data?.TokenType ?? data?.tokenType ?? "Bearer",
  };
}

export async function login(apiKey: string): Promise<AuthSession> {
  try {
    const res = await orkaApi.post(
      "/Auth/Login",
      null,
      {
        params: { ApiKey: apiKey },
        headers: { "Content-Type": "application/json" },
      },
    );
    return normalizeSession(res.data?.Data);
  } catch (error) {
    if (isAxiosError(error) && error.response?.status === 415) {
      const fallback = await orkaApi.post("/Auth/Login", { ApiKey: apiKey });
      return normalizeSession(fallback.data?.Data);
    }
    throw error;
  }
}

export async function getCompanyCodes(
  session: AuthSession,
  year: number,
): Promise<CompanyRecord[]> {
  const res = await orkaApi.get("/Auth/GetCompanyCodes", {
    headers: { Authorization: buildAuthHeader(session) },
    params: { CompanyDataBaseYear: year },
  });
  return (res.data?.Data as CompanyRecord[]) ?? [];
}

export async function setCompanyCode(
  session: AuthSession,
  code: string,
): Promise<AuthSession> {
  try {
    const res = await orkaApi.get("/Auth/SetCompanyCode", {
      headers: { Authorization: buildAuthHeader(session) },
      params: { VeritabaniKodu: code },
    });
    return normalizeSession(res.data?.Data);
  } catch (error) {
    if (isAxiosError(error) && error.response?.status === 401) {
      const message =
        (typeof error.response.data === "object" &&
          error.response.data !== null &&
          "Message" in error.response.data &&
          typeof (error.response.data as { Message: unknown }).Message ===
            "string"
          ? (error.response.data as { Message: string }).Message
          : undefined) ??
        extractErrorMessage(error) ??
        "Orka API oturumu doğrulanamadı.";
      throw new OrkaUnauthorizedError(message);
    }
    throw error;
  }
}

async function authorizedGet<T>(
  session: AuthSession,
  url: string,
  config: {
    headers?: Record<string, string>;
    params?: Record<string, unknown>;
  } = {},
): Promise<T> {
  try {
    const res = await orkaApi.get<OrkaResponse<T>>(url, {
      headers: {
        ...(config.headers ?? {}),
        Authorization: buildAuthHeader(session),
      },
      params: {
        ...(config.params ?? {}),
        CompanyDataBaseYear: getCompanyYear(),
      },
    });
    const payload = res.data as OrkaResponse<T> | T;
    return (payload as OrkaResponse<T>)?.Data ?? (payload as T);
  } catch (error) {
    if (isAxiosError(error)) {
      const status = error.response?.status;
      const responseData = error.response?.data;
      const message =
        (typeof responseData === "object" &&
          responseData !== null &&
          "Message" in responseData &&
          typeof (responseData as { Message: unknown }).Message === "string"
          ? (responseData as { Message: string }).Message
          : undefined) ??
        (typeof responseData === "object" &&
          responseData !== null &&
          "message" in responseData &&
          typeof (responseData as { message: unknown }).message === "string"
          ? (responseData as { message: string }).message
          : undefined) ??
        extractErrorMessage(error) ??
        "Orka API isteği başarısız oldu.";
      const details =
        typeof responseData === "string"
          ? responseData
          : JSON.stringify(responseData);
      console.error("Orka API GET hatası:", {
        url,
        status,
        message,
        response: details,
      });
      if (status === 401) {
        throw new OrkaUnauthorizedError(message);
      }
      throw new Error(message);
    }

    const message = extractErrorMessage(error) ?? "Orka API isteği başarısız oldu.";
    console.error("Orka API GET hatası:", { url, message });
    throw new Error(message);
  }
}

async function authorizedPost<T>(
  session: AuthSession,
  url: string,
  body: unknown,
  config: {
    headers?: Record<string, string>;
    params?: Record<string, unknown>;
  } = {},
): Promise<T> {
  try {
    const res = await orkaApi.post<OrkaResponse<T>>(url, body, {
      headers: {
        "Content-Type": "application/json",
        ...(config.headers ?? {}),
        Authorization: buildAuthHeader(session),
      },
      params: {
        ...(config.params ?? {}),
        CompanyDataBaseYear: getCompanyYear(),
      },
    });
    const payload = res.data as OrkaResponse<T> | T;
    return (payload as OrkaResponse<T>)?.Data ?? (payload as T);
  } catch (error) {
    if (isAxiosError(error)) {
      const status = error.response?.status;
      const responseData = error.response?.data;
      const message =
        (typeof responseData === "object" &&
          responseData !== null &&
          "Message" in responseData &&
          typeof (responseData as { Message: unknown }).Message === "string"
          ? (responseData as { Message: string }).Message
          : undefined) ??
        (typeof responseData === "object" &&
          responseData !== null &&
          "message" in responseData &&
          typeof (responseData as { message: unknown }).message === "string"
          ? (responseData as { message: string }).message
          : undefined) ??
        extractErrorMessage(error) ??
        "Orka API isteği başarısız oldu.";
      const details =
        typeof responseData === "string"
          ? responseData
          : JSON.stringify(responseData);
      console.error("Orka API POST hatası:", {
        url,
        status,
        message,
        response: details,
        payload: body,
      });
      if (status === 401) {
        throw new OrkaUnauthorizedError(message);
      }
      throw new Error(message);
    }

    const message = extractErrorMessage(error) ?? "Orka API isteği başarısız oldu.";
    console.error("Orka API POST hatası:", { url, message, payload: body });
    throw new Error(message);
  }
}

export async function getAllStudents(
  session: AuthSession,
): Promise<Student[]> {
  try {
    const data = await authorizedGet<Student[]>(
      session,
      "/ERP/EDU/GetAllStudents",
    );
    return Array.isArray(data) ? data : [];
  } catch (error) {
    if (isRecordNotFoundError(error)) {
      console.warn("Orka: Öğrenci kaydı bulunamadı, boş liste dönüyor.");
      return [];
    }
    throw error;
  }
}

export async function listStudentOrderSummary(
  session: AuthSession,
  filters: Record<string, unknown> = {},
): Promise<StudentOrderSummary[]> {
  try {
    const data = await authorizedPost<StudentOrderSummary[]>(
      session,
      "/ERP/EDU/ListStudentOrderSummaryWithCustomFilters",
      {
        ...filters,
        CompanyDataBaseYear: getCompanyYear(),
      },
    );
    return Array.isArray(data) ? data : [];
  } catch (error) {
    if (isRecordNotFoundError(error)) {
      console.warn(
        "Orka: Öğrenci taksit kaydı bulunamadı, boş liste dönüyor.",
      );
      return [];
    }
    throw error;
  }
}

export async function getCustomerExtract(
  session: AuthSession,
  customerCode: string,
): Promise<CustomerExtract | null> {
  if (!customerCode) {
    return null;
  }

  try {
    const data = await authorizedGet<CustomerExtract>(
      session,
      "/ERP/Reports/CustomerReports/GetExtreWithcustomerCode",
      {
        params: { customerCode },
      },
    );
    if (!data) {
      return null;
    }
    const transactions =
      data.transactions ??
      data.Hareketler ??
      data.Transactions;
    return {
      ...data,
      transactions,
    };
  } catch (error) {
    if (isRecordNotFoundError(error)) {
      console.warn(
        `Orka: Cari hesap '${customerCode}' için kayıt bulunamadı.`,
      );
      return null;
    }
    throw error;
  }
}

export default orkaApi;
