import type { CSSProperties } from "react";

const EMBERS = Array.from({ length: 12 }, (_, index) => ({
  "--x": `${(index * 37 + 9) % 100}%`,
  "--size": `${2 + (index % 3)}px`,
  "--drift": `${((index * 29) % 80) - 40}px`,
  "--time": `${15 + ((index * 7) % 11)}s`,
  "--delay": `${-((index * 5) % 23)}s`,
}) as CSSProperties);

/** Slow sparks rising behind the content; decorative only and hidden under reduced motion. */
export function Embers() {
  return <div className="embers" aria-hidden="true">{EMBERS.map((style, index) => <i key={index} style={style} />)}</div>;
}
