import { DIFFICULTIES, type Game } from "./api";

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
    </ul>
  );
}
