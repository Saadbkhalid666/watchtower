/** Lightweight interval scheduler that prevents duplicate jobs and overlapping runs. */

export function createScheduler(logger) {
  const jobs = new Map();

  function register(name, intervalMs, task) {
    if (jobs.has(name)) {
      throw new Error(`Scheduler job "${name}" is already registered`);
    }
    if (!Number.isInteger(intervalMs) || intervalMs < 1000) {
      throw new Error(`Scheduler interval for "${name}" must be >= 1000 ms`);
    }
    jobs.set(name, {
      name,
      intervalMs,
      task,
      timer: null,
      running: false,
      activePromise: null,
    });
  }

  async function runJob(job) {
    if (job.running) {
      logger.debug(`Skipping overlapping "${job.name}" run`);
      return;
    }
    job.running = true;
    job.activePromise = (async () => {
      try {
        await job.task();
      } catch (err) {
        logger.error(`Scheduled job "${job.name}" threw unexpectedly`, { error: err?.message || String(err) });
      } finally {
        job.running = false;
        job.activePromise = null;
      }
    })();
    return job.activePromise;
  }

  function start(name) {
    const job = jobs.get(name);
    if (!job) throw new Error(`Unknown scheduler job "${name}"`);
    if (job.timer) return; // never create duplicate timers
    job.timer = setInterval(() => {
      void runJob(job);
    }, job.intervalMs);
  }

  function startAll() {
    for (const name of jobs.keys()) start(name);
  }

  function stop(name) {
    const job = jobs.get(name);
    if (!job) return;
    if (job.timer) {
      clearInterval(job.timer);
      job.timer = null;
    }
  }

  async function stopAll() {
    const pending = [];
    for (const job of jobs.values()) {
      if (job.timer) {
        clearInterval(job.timer);
        job.timer = null;
      }
      if (job.activePromise) pending.push(job.activePromise);
    }
    if (pending.length) await Promise.allSettled(pending);
  }

  return {
    register,
    start,
    startAll,
    stop,
    stopAll,
    trigger: (name) => {
      const job = jobs.get(name);
      if (!job) throw new Error(`Unknown scheduler job "${name}"`);
      return runJob(job);
    },
    has: (name) => jobs.has(name),
  };
}
