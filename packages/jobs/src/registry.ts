// 画面から動かせる仕事の一覧（docs/gui-design.md §2.1）。
// 中身はいまの CLI。ここでは「どのスクリプトを、どの引数で動かすか」と、定期実行の既定だけを持つ。

export type JobId = "candidates";

/** 毎週（weekday あり）か毎日（weekday なし）。時刻はこのパソコンの時計で数える */
export type ScheduleTime = { weekday?: number; hour: number; minute: number };

export type JobDef = {
  id: JobId;
  label: string;
  description: string;
  /** リポジトリ直下から見たスクリプトと引数。手で動かすとき */
  manualArgs: string[];
  /** 定期実行（画面の中の予定・launchd）で動かすとき */
  scheduledArgs: string[];
  /** 定期実行の既定。weekly なら weekday を持つ */
  every: "weekly" | "daily";
  defaultTime: ScheduleTime;
};

export const JOBS: JobDef[] = [
  {
    id: "candidates",
    label: "候補を集めて届ける",
    description: "論文を集め、選んだ候補を「未処理」（受信箱）に届けます。届いた候補は画面で採用・却下します。",
    // 手で押したときは、今週もう届けていても動かす（受信箱にある候補は二度入れない）
    manualArgs: ["packages/candidates/src/send.ts", "--force"],
    scheduledArgs: ["packages/candidates/src/send.ts"],
    every: "weekly",
    defaultTime: { weekday: 0, hour: 7, minute: 30 },
  },
];

export function jobDef(id: string): JobDef | null {
  return JOBS.find((j) => j.id === id) ?? null;
}
