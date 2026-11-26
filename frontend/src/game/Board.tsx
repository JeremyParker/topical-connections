// The grid of words, and the bar a group becomes once it's found. The studio's
// review page uses them too.

const GROUP_COLORS = ["bg-group-0", "bg-group-1", "bg-group-2", "bg-group-3"];

type Word = { word_id: number; text: string };

type BoardProps = {
  words: Word[];
  selected: number[];
  disabled?: boolean;
  onToggle: (word: number) => void;
};

export function Board({ words, selected, disabled, onToggle }: BoardProps) {
  return (
    <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
      {words.map((w) => {
        const isSelected = selected.includes(w.word_id);
        return (
          <button
            key={w.word_id}
            aria-pressed={isSelected}
            disabled={disabled}
            onClick={() => onToggle(w.word_id)}
            className={`min-h-16 rounded-md px-1 text-xs font-bold wrap-anywhere uppercase motion-safe:transition-colors sm:min-h-20 sm:text-base ${
              isSelected
                ? "bg-stone-700 text-white dark:bg-stone-200 dark:text-stone-950"
                : "bg-stone-200 hover:bg-stone-300 dark:bg-stone-800 dark:hover:bg-stone-700"
            }`}
          >
            {w.text}
          </button>
        );
      })}
    </div>
  );
}

type GroupBarProps = { name: string; words: string[]; color: number; note?: string };

export function GroupBar({ name, words, color, note }: GroupBarProps) {
  return (
    <div
      className={`grid min-h-16 place-content-center gap-0.5 rounded-md p-2 text-center text-stone-950 sm:min-h-20 ${GROUP_COLORS[color]}`}
    >
      <strong className="wrap-anywhere uppercase">{name}</strong>
      <span className="text-sm wrap-anywhere uppercase">{words.join(", ")}</span>
      {note && <span className="text-xs">{note}</span>}
    </div>
  );
}
