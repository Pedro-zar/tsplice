import { useEffect, useMemo, useState } from "react";

export function Counter() {
  const [count, setCount] = useState(0);
  return <button onClick={() => setCount(count + 1)}>{count}</button>;
}

export function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <time>{now.toLocaleTimeString()}</time>;
}

export function Total({ values }: { values: number[] }) {
  const total = useMemo(() => values.reduce((sum, value) => sum + value, 0), [values]);
  return <strong>{total}</strong>;
}
