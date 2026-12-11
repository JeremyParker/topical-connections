import { type ComponentProps, type ReactNode, useEffect, useRef } from "react";

export const inputClass =
  "min-h-10.5 w-full min-w-0 rounded-md border border-stone-400 bg-white px-3 py-2 text-stone-900 dark:border-stone-600 dark:bg-stone-900 dark:text-stone-100";
export const linkClass = "text-accent underline underline-offset-2 dark:text-accent-dark";
export const mutedClass = "text-sm text-stone-600 dark:text-stone-400";

// By difficulty, easiest first. Group colors are those of the game; category
// colors are dark versions of them.
export const GROUP_COLORS = ["bg-group-0", "bg-group-1", "bg-group-2", "bg-group-3"];
const CATEGORY_COLORS = ["bg-category-0", "bg-category-1", "bg-category-2", "bg-category-3"];
export const CATEGORY_TEXT = [
  "text-category-0",
  "text-category-1",
  "text-category-2",
  "text-category-3",
];

/** Categories: white on a dark version of their difficulty's color. */
export function categorySurface(difficulty: number) {
  return `${CATEGORY_COLORS[difficulty]} text-white [&_:focus-visible]:outline-white [&_a]:text-white`;
}

/** Connections between a word and a category: the color they'd have in a game. */
export function connectionSurface(difficulty: number) {
  return `${GROUP_COLORS[difficulty]} text-stone-950 [&_:focus-visible]:outline-stone-950 [&_a]:text-stone-950`;
}

/** Words: black on white, in light and dark mode alike. */
export const wordSurface =
  "border border-stone-300 bg-white text-stone-950 dark:border-stone-600 [&_:focus-visible]:outline-accent [&_a]:text-stone-950";

const BUTTONS = {
  primary:
    "border-accent bg-accent text-white hover:bg-teal-800 dark:border-accent-dark dark:bg-accent-dark dark:text-stone-950 dark:hover:bg-teal-200",
  plain: "border-stone-400 hover:bg-stone-200 dark:border-stone-600 dark:hover:bg-stone-800",
  danger:
    "border-red-700 text-red-700 hover:bg-red-100 dark:border-red-400 dark:text-red-300 dark:hover:bg-red-950",
  // On a category surface
  inverse: "border-white bg-white hover:bg-stone-100", // add the category's text color
  inverseDanger: "border-white bg-white text-red-800 hover:bg-red-50",
  // On a connection or word surface
  onColor: "border-stone-950/40 bg-white/70 text-stone-950 hover:bg-white",
  onColorDanger: "border-red-800 bg-white/70 text-red-800 hover:bg-white",
};

type ButtonProps = ComponentProps<"button"> & { variant?: keyof typeof BUTTONS };

export function Button({ variant = "plain", className = "", ...props }: ButtonProps) {
  return (
    <button
      className={`rounded-md border px-3 py-2 font-medium wrap-anywhere disabled:opacity-50 ${BUTTONS[variant]} ${className}`}
      {...props}
    />
  );
}

type FieldProps = { label: string; className?: string; children: ReactNode };

export function Field({ label, className = "", children }: FieldProps) {
  return (
    <label className={`grid gap-1 ${className}`}>
      <span className="text-sm font-medium">{label}</span>
      {children}
    </label>
  );
}

export function Card({ className = "", ...props }: ComponentProps<"div">) {
  return (
    <div
      className={`rounded-lg border border-stone-300 bg-white p-4 dark:border-stone-700 dark:bg-stone-900 ${className}`}
      {...props}
    />
  );
}

const CHIPS = {
  plain: "bg-stone-200 text-stone-900 dark:bg-stone-800 dark:text-stone-100",
  accent: "bg-teal-100 text-teal-900 dark:bg-teal-950 dark:text-teal-200",
  warning: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  alert: "bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200",
};

type ChipProps = { tone?: keyof typeof CHIPS; className?: string; children: ReactNode };

export function Chip({ tone = "plain", className = "", children }: ChipProps) {
  return (
    <span
      className={`inline-block max-w-full rounded px-2 py-0.5 text-sm wrap-anywhere ${CHIPS[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function WordChip({ children }: { children: ReactNode }) {
  return (
    <span
      className={`inline-block max-w-full rounded px-2 py-0.5 text-sm wrap-anywhere uppercase ${wordSurface}`}
    >
      {children}
    </span>
  );
}

export function CategoryChip({
  difficulty,
  children,
}: {
  difficulty: number;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-block max-w-full rounded px-2 py-0.5 text-sm wrap-anywhere uppercase ${categorySurface(difficulty)}`}
    >
      {children}
    </span>
  );
}

export function Alert({
  className = "text-red-700 dark:text-red-300",
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <p role="alert" className={className}>
      {children}
    </p>
  );
}

type DisclosureProps = { label: string; summaryClass?: string; children: ReactNode };

export function Disclosure({ label, summaryClass = linkClass, children }: DisclosureProps) {
  return (
    <details>
      <summary className={`w-fit py-2 ${summaryClass}`}>{label}</summary>
      <div className="grid gap-4 pt-2">{children}</div>
    </details>
  );
}

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="inline-block size-5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

export const PencilIcon = () => (
  <Icon>
    <path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" />
  </Icon>
);

export const CheckIcon = () => (
  <Icon>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Icon>
);

export const XIcon = () => (
  <Icon>
    <path d="M6 6l12 12M18 6L6 18" />
  </Icon>
);

type ModalProps = { label: string; onClose: () => void; children: ReactNode };

/** A dialog over the page. The ✕ button, Escape, or a tap outside closes it. */
export function Modal({ label, onClose, children }: ModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault(); // so React, not the browser, closes it
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialog.current) onClose(); // the backdrop
      }}
      className="m-auto w-[min(28rem,calc(100%-2rem))] rounded-lg bg-white p-0 text-stone-950 shadow-xl backdrop:bg-black/50 dark:bg-stone-900 dark:text-stone-100"
    >
      <div className="flex items-start gap-2 py-3 pr-2 pl-4">
        <div className="grid min-w-0 grow gap-3 py-2">{children}</div>
        <Button
          aria-label="Close"
          className="flex size-10.5 shrink-0 items-center justify-center border-transparent p-0"
          onClick={onClose}
        >
          <XIcon />
        </Button>
      </div>
    </dialog>
  );
}
