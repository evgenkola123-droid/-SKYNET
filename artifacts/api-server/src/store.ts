import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { WorkspaceState } from '../../skynet/src/data/skynet';

export function emptyState(): WorkspaceState {
  return { conversations: [], memory: [], files: [], logs: [], settings: { name: 'Евген', timezone: 'Europe/Moscow', model: 'Auto', memoryEnabled: true } };
}
export class Store {
  private state: WorkspaceState;
  private filename: string;
  constructor(directory: string) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    this.filename = path.join(directory, 'skynet.json');
    try {
      this.state = JSON.parse(readFileSync(this.filename, 'utf8'));
      if (!Array.isArray(this.state.conversations) || !Array.isArray(this.state.memory) || !Array.isArray(this.state.files) || !this.state.settings || !Array.isArray(this.state.logs)) throw new Error('Некорректный формат сохранённых данных SKYNET.');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      this.state = emptyState();
      this.save(this.state);
    }
  }
  read(): WorkspaceState { return structuredClone(this.state); }
  update(change: (state: WorkspaceState) => void) {
    const next = this.read();
    change(next);
    this.save(next);
    this.state = next;
    return this.read();
  }
  private save(state: WorkspaceState) {
    const temporary = `${this.filename}.tmp`;
    const data = JSON.stringify(state);
    if (Buffer.byteLength(data) > 25_000_000) throw new Error('Хранилище заполнено. Экспортируйте и удалите старые разговоры.');
    writeFileSync(temporary, data, { mode: 0o600 });
    renameSync(temporary, this.filename);
  }
}
