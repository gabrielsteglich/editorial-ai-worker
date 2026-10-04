import fs from 'node:fs/promises';
import path from 'node:path';
import {jobsDir, mediaDir} from './paths.js';
import type {WorkerJob} from './types.js';

const jobLocks = new Map<string, Promise<unknown>>();

export const isValidJobId = (id: string) => /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(id);

export const ensureStorage = async () => {
  await fs.mkdir(jobsDir, {recursive: true});
  await fs.mkdir(mediaDir, {recursive: true});
};

export const jobPath = (id: string) => {
  if (!isValidJobId(id)) {
    throw new Error('invalid_job_id');
  }

  return path.join(jobsDir, `${id}.json`);
};

const withJobLock = async <T>(id: string, operation: () => Promise<T>): Promise<T> => {
  const previous = jobLocks.get(id) || Promise.resolve();
  const current = previous.catch(() => undefined).then(operation);
  jobLocks.set(id, current);

  try {
    return await current;
  } finally {
    if (jobLocks.get(id) === current) {
      jobLocks.delete(id);
    }
  }
};

const writeJobFile = async (job: WorkerJob) => {
  const target = jobPath(job.id);
  const temporary = `${target}.${process.pid}.${Date.now()}.tmp`;

  try {
    await fs.writeFile(temporary, JSON.stringify(job, null, 2), 'utf8');
    await fs.rename(temporary, target);
  } finally {
    await fs.unlink(temporary).catch(() => undefined);
  }
};

export const readJob = async (id: string): Promise<WorkerJob | null> => {
  try {
    const raw = await fs.readFile(jobPath(id), 'utf8');
    return JSON.parse(raw) as WorkerJob;
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw error;
  }
};

export const writeJob = async (job: WorkerJob) => {
  await ensureStorage();
  await withJobLock(job.id, () => writeJobFile(job));
};

export const updateJob = async (id: string, patch: Partial<WorkerJob>) => withJobLock(id, async () => {
  const job = await readJob(id);
  if (!job) {
    return null;
  }

  // A timeout or completion is final, including for delayed progress callbacks.
  if ('failed' === job.status || 'completed' === job.status) {
    return job;
  }

  const updated = {
    ...job,
    ...patch,
    updatedAt: new Date().toISOString(),
  } as WorkerJob;
  await writeJobFile(updated);
  return updated;
});

export const failInterruptedJobs = async () => {
  await ensureStorage();
  const entries = await fs.readdir(jobsDir, {withFileTypes: true});

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) {
      continue;
    }

    const id = entry.name.slice(0, -'.json'.length);
    if (!isValidJobId(id)) {
      continue;
    }

    try {
      const job = await readJob(id);
      if (job && ('queued' === job.status || 'rendering' === job.status)) {
        await updateJob(id, {
          status: 'failed',
          progress: 1,
          error: 'worker_restarted_before_completion',
        });
      }
    } catch (error: unknown) {
      console.warn('TDDR could not recover interrupted job', id, error instanceof Error ? error.message : String(error));
    }
  }
};
