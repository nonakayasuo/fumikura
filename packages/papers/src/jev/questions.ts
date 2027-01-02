// Jev に送る質問の既定の文。設定の画面（ブラウザ）でも同じ文を見せるので、ファイルを読む処理はここに置かない。

/** 4 段階の既定値。papers.yaml の jev.levels で変えられる */
export const DEFAULT_LEVELS = [
  "Unrelated to the research topic",
  "Tangential: shares a keyword with the topic but studies something else",
  "Related: covers part of the research topic",
  "Core: directly about the research topic",
];

/** 研究テーマから作る質問。jev.relevant・jev.relevance を書いていないときに使う */
export const defaultRelevant = (topic: string) => `Is this paper worth reading for research on ${topic}?`;
export const defaultRelevance = (topic: string) => `How relevant is this paper to research on ${topic}?`;
