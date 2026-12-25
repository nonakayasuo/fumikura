import { loadEnv } from "@fumikura/shared";

/** .env から API キー（OPENROUTER_API_KEY・OPENALEX_API_KEY など）を拾う。既に設定済みの環境変数は上書きしない */
export function loadRootEnv(): void {
  loadEnv();
}
