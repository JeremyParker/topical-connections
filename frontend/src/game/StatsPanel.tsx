import type { Play } from "../api";
import { computeStats } from "./stats";

type Props = { plays: Play[]; maxMistakes: number; latest?: number };

export default function StatsPanel({ plays, maxMistakes, latest }: Props) {
  const stats = computeStats(plays, maxMistakes, latest);
  const rows = [
    ...stats.mistakes.map((count, n) => ({
      label: n === 0 ? "No mistakes" : `${n} ${n === 1 ? "mistake" : "mistakes"}`,
      count,
    })),
    { label: "Not solved", count: stats.losses },
  ];
  const most = Math.max(1, ...rows.map((r) => r.count));

  return (
    <div className="grid gap-4">
      <dl className="grid grid-cols-4 gap-2 text-center">
        {[
          ["Played", stats.played],
          ["Win %", stats.winPercent],
          ["Current streak", stats.currentStreak],
          ["Best streak", stats.bestStreak],
        ].map(([label, value]) => (
          <div key={label} className="flex flex-col-reverse">
            <dt className="text-xs">{label}</dt>
            <dd className="text-2xl font-bold">{value}</dd>
          </div>
        ))}
      </dl>
      {stats.played > 0 && (
        <table className="w-full text-sm">
          <caption className="mb-1 text-left font-semibold">Results</caption>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <th scope="row" className="w-28 py-0.5 pr-2 text-left font-normal">
                  {row.label}
                </th>
                <td>
                  <div
                    className="min-w-6 rounded-sm bg-stone-300 px-1.5 text-right font-semibold dark:bg-stone-700"
                    style={{ width: `${(100 * row.count) / most}%` }}
                  >
                    {row.count}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
