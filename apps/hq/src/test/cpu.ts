// Processor time of the calling thread, in milliseconds, for the tests that hold a budget in
// processor time. process.threadCpuUsage() exists from Node 22.19, and the engines setting
// allows every 22.x, so older ones fall back to process.cpuUsage(): the whole process, which
// also counts the engine's helper threads and so reads higher under load. The tests that use it
// take the best of several runs where they can, which keeps that fallback honest.
export function cpuMs(since?: NodeJS.CpuUsage): { usage: NodeJS.CpuUsage; ms: number } {
  const read = (process.threadCpuUsage ?? process.cpuUsage).bind(process);
  const usage = read();
  const base = since ?? { user: 0, system: 0 };
  return { usage, ms: (usage.user - base.user + (usage.system - base.system)) / 1000 };
}
