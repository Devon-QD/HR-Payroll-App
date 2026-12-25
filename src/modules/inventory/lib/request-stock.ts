/** One line of a stock request against the stock there is, for the request list. Pure. */
export type RequestLineStock = {
  name: string;
  asked: string;
  free: string;
  /** What approving leaves: "6 boxes", "4, below the reorder point of 6", "2 short". */
  after: string;
  tone: "ok" | "low" | "short";
  /** Set aside for this request already; null when nothing is. */
  held: string | null;
};

export function requestLineStock(input: {
  name: string;
  /** Still to give out. */
  wanted: number;
  held: number;
  free: number;
  reorderAt: number | null;
  label: (quantity: number) => string;
}): RequestLineStock {
  // What is held is out of `free` already, so only the rest is taken from it.
  const left = round(input.free - Math.max(0, input.wanted - input.held));
  const low = left >= 0 && input.reorderAt !== null && left <= input.reorderAt;
  const at = input.reorderAt?.toLocaleString("en-TT");
  return {
    name: input.name,
    asked: input.label(input.wanted),
    free: input.label(input.free),
    after:
      left < 0
        ? `${input.label(-left)} short`
        : low
          ? `${input.label(left)}, ${left === input.reorderAt ? "at" : "below"} the reorder point of ${at}`
          : input.label(left),
    tone: left < 0 ? "short" : low ? "low" : "ok",
    held: input.held > 0 ? input.label(input.held) : null,
  };
}

const round = (value: number) => Math.round(value * 1000) / 1000;
