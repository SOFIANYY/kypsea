import type { TFunction } from "i18next";
import { ApiError } from "./api.ts";

export function errorMessage(err: unknown, t: TFunction) {
  const code = err instanceof ApiError ? err.code : "UNKNOWN";
  return t(`errors.${code}`, { defaultValue: t("errors.UNKNOWN") });
}
