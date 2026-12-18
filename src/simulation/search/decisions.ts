export type Decision = {
  id: number;
  timeSeconds: number;
  selected: string;
  reason: string;
  candidates: {
    combo: string;
    reason: string;
    damage?: number;
    durationSeconds?: number;
    dps?: number;
  }[];
  timelineIndices: number[];
  markReview?: string;
};
