import { openAppDb } from '@/storage/db';
import { Repositories } from '@/storage/repositories';

let reposPromise: Promise<Repositories> | null = null;

export function getRepos(): Promise<Repositories> {
  if (!reposPromise) {
    reposPromise = openAppDb().then(async (db) => {
      const repos = new Repositories(db);
      await repos.ensureDefaultProfile();
      return repos;
    });
  }
  return reposPromise;
}
