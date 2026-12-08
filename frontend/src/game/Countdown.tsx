import { useEffect, useState } from "react";

/** Time left until the next game, which starts at midnight UTC. */
export default function Countdown() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const midnight = new Date(now);
  midnight.setUTCHours(24, 0, 0, 0);
  const left = Math.max(0, Math.floor((midnight.getTime() - now) / 1000));
  const parts = [Math.floor(left / 3600), Math.floor(left / 60) % 60, left % 60];
  return (
    <p>
      Next game in{" "}
      <time className="font-semibold tabular-nums">
        {parts.map((n) => String(n).padStart(2, "0")).join(":")}
      </time>
    </p>
  );
}
