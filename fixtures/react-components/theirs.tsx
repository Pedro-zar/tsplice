import { useMemo, useState } from "react";

export function Counter() {
  const [count, setCount] = useState(0);
  return <button onClick={() => setCount(count + 1)}>{count}</button>;
}

export function Total({ values }: { values: number[] }) {
  const total = useMemo(() => values.reduce((sum, value) => sum + value, 0), [values]);
  return <strong>{total}</strong>;
}
