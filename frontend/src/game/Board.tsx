// The grid of words, and the bar a group becomes once it's found. The studio's
// review page uses them too.

import { Fragment, useLayoutEffect, useRef, useState } from "react";
import { GROUP_COLORS, Modal } from "../ui";

type Word = { word_id: number; text: string };

type BoardProps = {
  words: Word[];
  selected: number[];
  onToggle: (word: number) => void;
};

export function Board({ words, selected, onToggle }: BoardProps) {
  return (
    <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
      {words.map((w) => {
        const isSelected = selected.includes(w.word_id);
        return (
          <button
            key={w.word_id}
            aria-pressed={isSelected}
            onClick={() => onToggle(w.word_id)}
            className={`min-h-16 rounded-md px-1 text-xs font-bold wrap-anywhere uppercase motion-safe:transition-colors sm:min-h-20 sm:text-base ${
              isSelected
                ? "bg-stone-700 text-white dark:bg-stone-200 dark:text-stone-950"
                : "bg-stone-200 hover:bg-stone-300 dark:bg-stone-800 dark:hover:bg-stone-700"
            }`}
          >
            <FitText text={w.text} />
          </button>
        );
      })}
    </div>
  );
}

// Below this, long words break across lines instead of shrinking further.
const MIN_SCALE = 0.6;

let canvas: CanvasRenderingContext2D | null = null;

function textWidth(text: string, font: string): number {
  canvas ??= document.createElement("canvas").getContext("2d");
  if (!canvas) return 0;
  canvas.font = font;
  return canvas.measureText(text).width;
}

/** The text of a tile, shrunk if needed so that no word has to break across
 * lines. Phrases can still wrap between their words. */
function FitText({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [scale, setScale] = useState(1);

  useLayoutEffect(() => {
    const tile = ref.current?.parentElement;
    if (!tile) return;
    const measure = () => {
      const style = getComputedStyle(tile);
      // Half a pixel spare, as rounding can otherwise wrap a word that fits exactly
      const room =
        tile.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 0.5;
      const size = parseFloat(style.fontSize);
      // Tiles are uppercase, which canvas measurement doesn't apply. A hyphenated
      // word may break after its hyphens, so each part needs to fit, not the whole.
      const words = text
        .toUpperCase()
        .split(/\s+/)
        .flatMap((word) => word.split(/(?<=-)/));
      const widest = (scale: number) => {
        const font = `${style.fontStyle} ${style.fontWeight} ${size * scale}px ${style.fontFamily}`;
        return Math.max(...words.map((word) => textWidth(word, font)));
      };
      let scale = Math.min(1, room / (widest(1) || room));
      // Text doesn't shrink exactly in proportion to its size, so check the result
      while (scale > MIN_SCALE && widest(scale) > room) scale *= 0.98;
      setScale(Math.max(MIN_SCALE, scale));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(tile);
    return () => observer.disconnect();
  }, [text]);

  return (
    <span ref={ref} style={scale < 1 ? { fontSize: `${scale}em` } : undefined}>
      {text}
    </span>
  );
}

type GroupBarProps = {
  name: string;
  words: string[];
  examples?: (string | null)[]; // a word with an example sentence can be tapped to see it
  color: number;
  note?: string;
};

export function GroupBar({ name, words, examples = [], color, note }: GroupBarProps) {
  const [shown, setShown] = useState<number | null>(null);
  return (
    <div
      className={`grid min-h-16 place-content-center gap-0.5 rounded-md p-2 text-center text-stone-950 sm:min-h-20 ${GROUP_COLORS[color]}`}
    >
      <strong className="wrap-anywhere uppercase">{name}</strong>
      <span className="text-sm wrap-anywhere uppercase">
        {words.map((word, i) => (
          <Fragment key={i}>
            {i > 0 && ", "}
            {examples[i] ? (
              <button
                className="uppercase underline decoration-dotted underline-offset-2"
                aria-label={`${word}: show an example`}
                onClick={() => setShown(i)}
              >
                {word}
              </button>
            ) : (
              word
            )}
          </Fragment>
        ))}
      </span>
      {note && <span className="text-xs">{note}</span>}
      {shown !== null && examples[shown] && (
        <Modal label={`Example for ${words[shown]}`} onClose={() => setShown(null)}>
          <p className="italic">“{examples[shown]}”</p>
        </Modal>
      )}
    </div>
  );
}
