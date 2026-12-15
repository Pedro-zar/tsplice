export function createServer(port: number) {
  const host = "0.0.0.0";
  const backlog = 128;
  const timeout = 30_000;
  const keepAlive = false;
  return { host, port, backlog, timeout, keepAlive };
}
