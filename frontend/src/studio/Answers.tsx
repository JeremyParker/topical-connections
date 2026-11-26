import { DIFFICULTIES, type Game } from "./api";

const SCORE_LABELS: Record<string, string> = {
  decoys: "Decoys",
  red_herrings: "Red herrings",
  difficulty: "Difficulty spread",
  topical_mix: "Topical mix",
  freshness: "Freshness",
};

export default function Answers({ game }: { game: Game }) {
  return (
    <ul className="list-disc space-y-1 pl-5">
      {game.groups.map((group) => (
        <li key={group.category_id}>
          <strong className="uppercase">{group.name}</strong> ({DIFFICULTIES[group.difficulty]}
          {group.is_topical && ", topical"}):{" "}
          <span className="uppercase">{group.words.map((w) => w.text).join(", ")}</span>
        </li>
      ))}
      {game.decoys.map((d) => (
        <li key={d.word}>
          Decoy: <span className="uppercase">{d.word}</span> also fits{" "}
          <span className="uppercase">{d.also_fits.join(", ")}</span>
        </li>
      ))}
      {game.red_herrings.map((h) => (
        <li key={h.name}>
          Red herring: <span className="uppercase">{h.words.join(", ")}</span> all fit{" "}
          <span className="uppercase">{h.name}</span>
        </li>
      ))}
      <li>
        {Object.entries(game.scores)
          .map(([name, points]) => `${SCORE_LABELS[name] ?? name} ${points}`)
          .join(", ")}
      </li>
    </ul>
  );
}
