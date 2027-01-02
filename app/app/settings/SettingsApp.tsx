"use client";

import { DEFAULT_LEVELS, defaultRelevance, defaultRelevant } from "@fumikura/papers/jev/questions";
import type { DataDirView } from "@fumikura/settings/data-dir";
import type { CategoryForm, JevForm, PaperQueryForm, PaperSourceId, ThemeForm } from "@fumikura/settings/theme";
import { ExternalLink, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { cn } from "../ui/cn";
import { Segmented } from "../ui/segmented";
import { FilterSelect } from "../ui/select";
import { clearKeysAction, getSettingsAction, saveDataDirAction, saveKeysAction, saveThemeAction, testKeysAction } from "./actions";
import type { ServiceView, SettingsView } from "./view";

export type SettingsTab = "keys" | "theme" | "data";

export const inputCls = "min-h-10 w-full rounded-card-sm border border-border bg-surface px-3 text-[0.88rem] text-ink outline-none focus:border-accent disabled:opacity-60";
export const areaCls = "w-full rounded-card-sm border border-border bg-surface px-3 py-2 text-[0.86rem] leading-[1.7] text-ink outline-none focus:border-accent";

export function SettingsApp({ initial, initialTab }: { initial: SettingsView; initialTab: SettingsTab }) {
  const [view, setView] = useState(initial);
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const reload = async () => setView(await getSettingsAction());

  const changeTab = (t: SettingsTab) => {
    setTab(t);
    // 開き直しても同じタブに戻れるように
    window.history.replaceState(null, "", t === "keys" ? "/settings" : `/settings?tab=${t}`);
  };

  return (
    <div className="mt-6">
      <Segmented<SettingsTab>
        label="設定の種類"
        value={tab}
        onValueChange={changeTab}
        options={[
          { value: "keys", label: "API キー" },
          { value: "theme", label: "研究テーマ" },
          { value: "data", label: "データの保存先" },
        ]}
      />
      <div className="mt-5">
        {tab === "keys" ? <KeysPanel services={view.services} onChanged={reload} /> : null}
        {tab === "theme" ? (
          view.theme.ok ? (
            <ThemePanel initial={view.theme.form} />
          ) : (
            <p className="rounded-card border border-danger p-4 text-[0.88rem] text-danger">研究テーマの設定を読めませんでした：{view.theme.error}</p>
          )
        ) : null}
        {tab === "data" ? <DataDirPanel view={view.dataDir} onChanged={reload} /> : null}
      </div>
    </div>
  );
}

/* ───────── 鍵 ───────── */

function KeysPanel({ services, onChanged }: { services: ServiceView[]; onChanged: () => Promise<void> }) {
  return (
    <div className="grid gap-4">
      <p className="max-w-[72ch] text-[0.86rem] leading-[1.75] text-ink2">
        どれも任意です。API キーがなくても、サンプルを見たり論文を集めたりできます。保存したキーはこの画面には表示されません。
      </p>
      {services.map((s) => (
        <ServiceCard key={s.id} s={s} onChanged={onChanged} />
      ))}
    </div>
  );
}

export function ServiceCard({ s, onChanged }: { s: ServiceView; onChanged: () => Promise<void> }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  const anySet = s.status.some((x) => x.where.state === "set");
  const locked = s.status.some((x) => x.where.state === "process");
  const typed = Object.values(values).some((v) => v.trim());

  const save = () =>
    start(async () => {
      const r = await saveKeysAction(s.id, values);
      (r.ok ? toast.success : toast.error)(r.message, { id: `key-${s.id}` });
      if (r.ok) {
        setValues({});
        setResult(null);
        await onChanged();
      }
    });
  const test = () =>
    start(async () => {
      setResult(null);
      setResult(await testKeysAction(s.id, values));
    });
  const clear = () =>
    start(async () => {
      const r = await clearKeysAction(s.id);
      (r.ok ? toast.success : toast.error)(r.message, { id: `key-${s.id}` });
      setResult(null);
      await onChanged();
    });

  return (
    <section aria-labelledby={`svc-${s.id}`} className="rounded-card border border-border bg-surface p-5">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id={`svc-${s.id}`} className="font-serif text-[1.1rem] font-bold">
          {s.label}
        </h2>
        <a href={s.howto} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[0.82rem]">
          取得方法
          <ExternalLink className="size-3.5" aria-hidden />
        </a>
      </div>
      <p className="mt-1 max-w-[72ch] text-[0.84rem] leading-[1.7] text-ink2">{s.purpose}</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {s.fields.map((f) => {
          const st = s.status.find((x) => x.name === f.name)!.where;
          const id = `f-${f.name}`;
          return (
            <div key={f.name}>
              <label htmlFor={id} className="flex flex-wrap items-center gap-2 text-[0.82rem] font-semibold text-ink2">
                {f.label}
                <code className="font-mono text-[0.72rem] font-normal text-ink3">{f.name}</code>
                <KeyState where={st} />
              </label>
              <input
                id={id}
                type={f.secret ? "password" : "text"}
                autoComplete="off"
                spellCheck={false}
                disabled={st.state === "process"}
                value={values[f.name] ?? ""}
                placeholder={st.state === "set" ? "設定済み（変更するときだけ入力）" : (f.placeholder ?? "")}
                onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
                className={cn(inputCls, "mt-1 font-mono")}
              />
            </div>
          );
        })}
      </div>
      {locked ? <p className="mt-2 text-[0.8rem] text-ink3">環境変数で設定されている API キーは、ここでは変えられません。</p> : null}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button variant="primary" size="md" onClick={save} disabled={pending || !typed || locked}>
          保存
        </Button>
        <Button size="md" onClick={test} disabled={pending || (!typed && !anySet && !locked)}>
          接続を確認
        </Button>
        {anySet ? (
          <Button variant="danger" size="md" onClick={clear} disabled={pending || locked}>
            削除
          </Button>
        ) : null}
        {result ? (
          <span role="status" className={cn("text-[0.84rem]", result.ok ? "text-accent" : "text-danger")}>
            {result.message}
          </span>
        ) : null}
      </div>
    </section>
  );
}

function KeyState({ where }: { where: ServiceView["status"][number]["where"] }) {
  if (where.state === "set")
    return (
      <span title={where.file} className="rounded-card-sm border border-border bg-surface2 px-2 py-0.5 text-[0.72rem] font-semibold text-ink2">
        設定済み
      </span>
    );
  if (where.state === "process") return <span className="rounded-card-sm border border-border px-2 py-0.5 text-[0.72rem] text-ink3">環境変数</span>;
  return <span className="rounded-card-sm border border-dashed border-border px-2 py-0.5 text-[0.72rem] text-ink3">未設定</span>;
}

/* ───────── 研究テーマ ───────── */

const toLines = (xs: string[]) => xs.join("\n");
const fromLines = (s: string) => s.split("\n");
const groupsToText = (gs: string[][]) => gs.map((g) => g.join(", ")).join("\n");
const groupsFromText = (s: string) => s.split("\n").map((l) => l.split(/[,、，]/).map((x) => x.trim()).filter(Boolean));

/** 1 行に 1 つ書く欄。打っているあいだの空白や空行は残し、保存のときに整える */
export function ListArea({ id, value, onChange, rows = 3, parse = fromLines, format = toLines, placeholder }: { id: string; value: string[] | string[][]; onChange: (v: never) => void; rows?: number; parse?: (s: string) => unknown; format?: (v: never) => string; placeholder?: string }) {
  const [text, setText] = useState(() => format(value as never));
  return (
    <textarea
      id={id}
      rows={rows}
      value={text}
      placeholder={placeholder}
      onChange={(e) => {
        setText(e.target.value);
        onChange(parse(e.target.value) as never);
      }}
      className={areaCls}
    />
  );
}

export function Field({ label, htmlFor, hint, children }: { label: string; htmlFor: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="text-[0.82rem] font-semibold text-ink2">
        {label}
      </label>
      <div className="mt-1">{children}</div>
      {hint ? <p className="mt-1 text-[0.78rem] leading-[1.6] text-ink3">{hint}</p> : null}
    </div>
  );
}

function Block({ title, lead, children }: { title: string; lead?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-card border border-border bg-surface p-5">
      <h2 className="font-serif text-[1.1rem] font-bold">{title}</h2>
      {lead ? <p className="mt-1 max-w-[72ch] text-[0.84rem] leading-[1.7] text-ink2">{lead}</p> : null}
      <div className="mt-4 grid gap-4">{children}</div>
    </section>
  );
}

function Row({ children, onRemove, removeLabel }: { children: ReactNode; onRemove: () => void; removeLabel: string }) {
  return (
    <div className="grid gap-3 rounded-card-sm border border-border bg-bg p-4">
      {children}
      <div>
        <Button variant="danger" onClick={onRemove}>
          <Trash2 aria-hidden />
          {removeLabel}
        </Button>
      </div>
    </div>
  );
}

const SOURCE_INFO: { id: PaperSourceId; label: string; note: string }[] = [
  { id: "arxiv", label: "arXiv", note: "物理・数学・計算機科学などのプレプリント" },
  { id: "pubmed", label: "PubMed", note: "医学・生命科学。API キーがなくても使えます" },
  { id: "crossref", label: "Crossref", note: "DOI のある論文全般。人文・社会科学に強いが、要旨がないものも多い" },
  { id: "semanticscholar", label: "Semantic Scholar", note: "分野を問わない。API キーがあると安定します" },
];

const LEVEL_LABELS = ["1. 関係なし", "2. 語が重なるだけ", "3. 一部が関係する", "4. 中心"];

/** Jev に送る質問。空の欄には、研究テーマから作る文を薄く出す */
function JevBlock({ topic, jev, onChange }: { topic: string; jev: JevForm; onChange: (patch: Partial<JevForm>) => void }) {
  const t = topic.trim() || "…";
  return (
    <Block
      title="Jev への質問（任意）"
      lead="論文との関連度を Jev で確かめるときに送る、英語の質問です。空欄なら、薄い字で表示している文を使います。質問を変えると、次に Jev を動かすときに、すべての論文を判定し直します。"
    >
      <Field label="読む価値があるか（はい・いいえで答える質問）" htmlFor="jev-relevant" hint={jev.relevant.trim() ? "入力した文を使います。研究テーマを変えても、この質問は変わりません。" : undefined}>
        <textarea id="jev-relevant" rows={3} value={jev.relevant} placeholder={defaultRelevant(t)} onChange={(e) => onChange({ relevant: e.target.value })} className={areaCls} />
      </Field>
      <Field label="どのくらい関係があるか（4 段階で答える質問）" htmlFor="jev-relevance" hint={jev.relevance.trim() ? "入力した文を使います。研究テーマを変えても、この質問は変わりません。" : undefined}>
        <textarea id="jev-relevance" rows={3} value={jev.relevance} placeholder={defaultRelevance(t)} onChange={(e) => onChange({ relevance: e.target.value })} className={areaCls} />
      </Field>
      <fieldset className="grid gap-3">
        <legend className="text-[0.82rem] font-semibold text-ink2">4 段階の説明</legend>
        <p className="mt-1 text-[0.78rem] leading-[1.6] text-ink3">変えるときは、4 つとも入力してください。3 と 4 を「関連あり」とみなします。</p>
        {jev.levels.map((v, i) => (
          <Field key={i} label={LEVEL_LABELS[i] ?? `${i + 1}.（余分な段階。空にしてください）`} htmlFor={`jev-level-${i}`}>
            <input id={`jev-level-${i}`} value={v} placeholder={DEFAULT_LEVELS[i]} onChange={(e) => onChange({ levels: jev.levels.map((x, j) => (j === i ? e.target.value : x)) })} className={inputCls} />
          </Field>
        ))}
      </fieldset>
    </Block>
  );
}

function ThemePanel({ initial }: { initial: ThemeForm }) {
  const [form, setForm] = useState(initial);
  // 保存したら欄を作り直す（打った途中の形ではなく、整えた値を出す）
  const [rev, setRev] = useState(0);
  const [errors, setErrors] = useState<string[]>([]);
  const [pending, start] = useTransition();
  const set = (f: (d: ThemeForm) => ThemeForm) => setForm((d) => f(d));

  const catOptions = form.papers.categories.map((c, i) => ({ value: c.id || `#${i}`, label: c.label || `（名称未設定の分類 ${i + 1}）` }));

  const setCat = (i: number, patch: Partial<CategoryForm>) => set((d) => ({ ...d, papers: { ...d.papers, categories: d.papers.categories.map((c, j) => (j === i ? { ...c, ...patch } : c)) } }));
  const removeCat = (i: number) =>
    set((d) => {
      const gone = d.papers.categories[i];
      // 消した分類を指していた検索語は「分類を選ぶ」に戻し、足したばかりの分類（#番号）の指し先をずらす
      const fix = (cat: string) => {
        if (cat === gone.id && gone.id) return "";
        if (cat.startsWith("#")) {
          const n = Number(cat.slice(1));
          return n === i ? "" : n > i ? `#${n - 1}` : cat;
        }
        return cat;
      };
      return {
        ...d,
        papers: { ...d.papers, categories: d.papers.categories.filter((_, j) => j !== i), queries: d.papers.queries.map((q) => ({ ...q, category: fix(q.category) })) },
      };
    });
  const setPq = (i: number, patch: Partial<PaperQueryForm>) => set((d) => ({ ...d, papers: { ...d.papers, queries: d.papers.queries.map((q, j) => (j === i ? { ...q, ...patch } : q)) } }));

  const save = () =>
    start(async () => {
      const r = await saveThemeAction(form);
      if (r.ok) {
        setForm(r.theme);
        setErrors([]);
        setRev((n) => n + 1);
        toast.success("研究テーマを保存しました。次の収集から反映されます", { id: "theme" });
      } else {
        setErrors(r.errors);
        toast.error("保存できませんでした。下に表示された項目を直してください", { id: "theme" });
      }
    });

  return (
    <div key={rev} className="grid gap-5">
      <Block title="研究テーマ" lead="何を研究しているかを、英語で 1〜2 文にまとめます。論文との関連度を Jev で確かめるときは、この文から質問を作ります。">
        <Field label="テーマ" htmlFor="topic">
          <textarea id="topic" rows={2} value={form.papers.topic} onChange={(e) => set((d) => ({ ...d, papers: { ...d.papers, topic: e.target.value } }))} className={areaCls} />
        </Field>
      </Block>

      <JevBlock topic={form.papers.topic} jev={form.papers.jev} onChange={(patch) => set((d) => ({ ...d, papers: { ...d.papers, jev: { ...d.papers.jev, ...patch } } }))} />

      <Block title="分類" lead="集めた論文を分けるための名前で、上から順に表示されます。条件を入力すると、その語を含む論文だけを候補にします。空のままなら、検索で見つかった論文をすべて候補にします。">
        {form.papers.categories.map((c, i) => (
          <Row key={c.id || `new-${i}`} onRemove={() => removeCat(i)} removeLabel="この分類を削除">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="名前" htmlFor={`cat-${i}-label`}>
                <input id={`cat-${i}-label`} value={c.label} onChange={(e) => setCat(i, { label: e.target.value })} className={inputCls} />
              </Field>
              <Field label="英語の名前（任意）" htmlFor={`cat-${i}-en`} hint={c.id ? undefined : "分類の ID にも使います"}>
                <input id={`cat-${i}-en`} value={c.labelEn} onChange={(e) => setCat(i, { labelEn: e.target.value })} className={inputCls} />
              </Field>
            </div>
            {c.advanced ? (
              <p className="text-[0.82rem] text-ink3">条件：papers.yaml に詳しい規則（terms・rules）があるため、ここでは編集できません。変えるときは papers.yaml を編集してください。</p>
            ) : (
              <Field label="候補にする条件" htmlFor={`cat-${i}-groups`} hint="語を「,」か「、」で区切って入力します。すべての行について、どれか 1 語を含む論文が候補になります。">
                <ListArea id={`cat-${i}-groups`} value={c.groups} parse={groupsFromText} format={groupsToText as never} onChange={(v: string[][]) => setCat(i, { groups: v })} placeholder={"cancer, tumor, oncology\nscreening, early detection"} />
              </Field>
            )}
          </Row>
        ))}
        <div>
          <Button onClick={() => set((d) => ({ ...d, papers: { ...d.papers, categories: [...d.papers.categories, { id: "", label: "", labelEn: "", advanced: false, groups: [] }] } }))}>
            <Plus aria-hidden />
            分類を追加
          </Button>
        </div>
      </Block>

      <Block title="論文の収集元" lead="OpenAlex（分野を問わない。査読論文が中心）は常に使います。必要に応じて、ほかの収集元を追加してください。追加した収集元も、下の「OpenAlex ほか」の検索語で探します。収集元ごとに検索語を変えるときは、config/papers.yaml の queries に pubmed・crossref・semanticscholar を書いてください。">
        <div className="grid gap-2.5">
          {SOURCE_INFO.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center gap-3">
              <span className="min-w-40 text-[0.86rem] text-ink2">{s.label}</span>
              <Segmented
                label={`${s.label}を使う`}
                value={form.papers.sources[s.id] ? "on" : "off"}
                onValueChange={(v) => set((d) => ({ ...d, papers: { ...d.papers, sources: { ...d.papers.sources, [s.id]: v === "on" } } }))}
                options={[
                  { value: "on", label: "使う" },
                  { value: "off", label: "使わない" },
                ]}
              />
              <span className="text-[0.78rem] text-ink3">{s.note}</span>
            </div>
          ))}
        </div>
      </Block>

      <Block title="論文の検索語" lead="論文を探すときの検索語を、1 行に 1 つずつ英語で入力します。arXiv（プレプリント）の検索語は別に入力し、空欄なら arXiv は検索しません。">
        {form.papers.queries.map((q, i) => (
          <Row key={q.id || `new-${i}`} onRemove={() => set((d) => ({ ...d, papers: { ...d.papers, queries: d.papers.queries.filter((_, j) => j !== i) } }))} removeLabel="この検索語を削除">
            <FilterSelect label={`論文の検索語 ${i + 1} の分類`} prefix="分類" value={q.category} onValueChange={(v) => setPq(i, { category: v })} options={catOptions} className="justify-self-start" />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="OpenAlex ほか" htmlFor={`pq-${i}-oa`}>
                <ListArea id={`pq-${i}-oa`} value={q.openalex} onChange={(v: string[]) => setPq(i, { openalex: v })} rows={4} />
              </Field>
              <Field label="arXiv（任意）" htmlFor={`pq-${i}-ax`}>
                <ListArea id={`pq-${i}-ax`} value={q.arxiv} onChange={(v: string[]) => setPq(i, { arxiv: v })} rows={4} />
              </Field>
            </div>
          </Row>
        ))}
        <div>
          <Button onClick={() => set((d) => ({ ...d, papers: { ...d.papers, queries: [...d.papers.queries, { id: "", category: "", openalex: [], arxiv: [] }] } }))}>
            <Plus aria-hidden />
            検索語を追加
          </Button>
        </div>
      </Block>

      <Block title="候補の本数" lead="1 回の収集で「未処理」に届ける本数です。優先度の高い順に届きます。">
        <p className="-mt-2 text-[0.78rem] leading-[1.6] text-ink3">
          届いてから一定の日数（初期設定は 28 日）がたった候補は、自動で外れます。日数は candidates.json の adopt_window_days で変えられます。
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="論文" htmlFor="max-papers">
            <input id="max-papers" type="number" min={0} max={50} value={form.candidates.maxPapers} onChange={(e) => set((d) => ({ ...d, candidates: { ...d.candidates, maxPapers: Number(e.target.value) } }))} className={inputCls} />
          </Field>
        </div>
      </Block>

      <div className="sticky bottom-0 -mx-5 flex flex-wrap items-center gap-3 border-t border-border bg-bg/95 px-5 py-3 backdrop-blur">
        <Button variant="primary" size="lg" onClick={save} disabled={pending}>
          研究テーマを保存
        </Button>
        {errors.length ? (
          <ul role="alert" className="grid gap-0.5 text-[0.84rem] text-danger">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        ) : (
          <span className="text-[0.8rem] text-ink3">config/ の papers.yaml と candidates.json に保存します。コメントやほかの項目はそのまま残ります。</span>
        )}
      </div>
    </div>
  );
}

/* ───────── データの保存先 ───────── */

function DataDirPanel({ view, onChanged }: { view: DataDirView; onChanged: () => Promise<void> }) {
  const [dir, setDir] = useState(view.saved ?? view.current);
  const [pending, start] = useTransition();
  const fromEnv = view.source === "env";
  if (view.source === "demo")
    return (
      <section className="rounded-card border border-border bg-surface p-5">
        <h2 className="font-serif text-[1.1rem] font-bold">データの保存先</h2>
        <p className="mt-2 text-[0.86rem] leading-[1.75] text-ink2">
          いまはサンプルデータ（<code className="break-all">{view.current}</code>）を表示しています。サンプルを閉じると、自分のデータの保存先を選べます。
        </p>
      </section>
    );
  const pendingRestart = !fromEnv && view.saved && view.saved !== view.current;

  const save = () =>
    start(async () => {
      const r = await saveDataDirAction(dir);
      (r.ok ? toast.success : toast.error)(r.message, { id: "datadir" });
      if (r.ok) await onChanged();
    });

  return (
    <section className="rounded-card border border-border bg-surface p-5">
      <h2 className="font-serif text-[1.1rem] font-bold">データの保存先</h2>
      <p className="mt-1 max-w-[72ch] text-[0.84rem] leading-[1.7] text-ink2">
        集めた論文と設定（config/）を保存するフォルダです。好きな場所を選べます。
      </p>
      <dl className="mt-4 grid gap-x-6 gap-y-2 text-[0.86rem] sm:grid-cols-[9em_1fr]">
        <dt className="text-ink3">現在の保存先</dt>
        <dd className="font-mono text-[0.82rem] break-all">{view.current}</dd>
        <dt className="text-ink3">指定方法</dt>
        <dd>
          {fromEnv ? (
            <>
              環境変数 <code>FUMIKURA_DATA</code>
              {view.envFile ? <>（{view.envFile}）</> : null}
            </>
          ) : view.source === "settings" ? (
            <>この画面の設定（{view.settingsFile}）</>
          ) : (
            <>初期設定</>
          )}
        </dd>
      </dl>
      {fromEnv ? (
        <p className="mt-4 text-[0.84rem] leading-[1.7] text-ink3">環境変数（.env）で指定されているため、ここでは変えられません。変えるときは、.env の FUMIKURA_DATA を書き換えるか削除してください。</p>
      ) : (
        <div className="mt-4 grid max-w-[720px] gap-2">
          <label htmlFor="data-dir" className="text-[0.82rem] font-semibold text-ink2">
            新しい保存先
          </label>
          <div className="flex flex-wrap gap-2">
            <input id="data-dir" value={dir} onChange={(e) => setDir(e.target.value)} spellCheck={false} className={cn(inputCls, "flex-1 font-mono")} placeholder="~/Documents/Fumikura" />
            <Button variant="primary" size="md" onClick={save} disabled={pending || !dir.trim()}>
              保存
            </Button>
          </div>
          <p className="text-[0.78rem] leading-[1.6] text-ink3">フォルダがなければ作ります。今のデータは移動しないので、引き継ぐときは先にフォルダごとコピーしてください。変更は次の起動から反映されます。</p>
          {pendingRestart ? <p className="text-[0.84rem] text-warn-ink">次の起動から {view.saved} を使います。</p> : null}
        </div>
      )}
    </section>
  );
}
