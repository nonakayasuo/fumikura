import { articlesToExport, newsCsv } from "@fumikura/news/export";
import { loadArticlesFile } from "@fumikura/news/store";
import { loadCategoryInfo } from "../../categories";
import { download, scopeOf, stamp } from "../download";

export const dynamic = "force-dynamic";

/** 記事を CSV で。?scope=all（既定は採用と読了） */
export function GET(req: Request): Response {
  const scope = scopeOf(req);
  const articles = articlesToExport(loadArticlesFile().articles, scope);
  const { labels } = loadCategoryInfo();
  return download(newsCsv(articles, (id) => labels[id] ?? id), `fumikura-news-${scope}-${stamp()}.csv`, "text/csv; charset=utf-8");
}
