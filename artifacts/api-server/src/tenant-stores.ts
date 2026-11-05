import path from 'node:path';
import { Store } from './store';

/**
 * Isolated file storage for a future multi-user deployment.
 * Not wired to HTTP authentication until account ownership is implemented.
 */
export class TenantStores {
  private readonly stores = new Map<string, Store>();
  constructor(private readonly directory: string) {}

  forUser(userId: string): Store {
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(userId) || userId === '.' || userId === '..') {
      throw new Error('Некорректный идентификатор пользователя.');
    }
    let store = this.stores.get(userId);
    if (!store) {
      store = new Store(path.join(this.directory, 'users', userId));
      this.stores.set(userId, store);
    }
    return store;
  }
}
