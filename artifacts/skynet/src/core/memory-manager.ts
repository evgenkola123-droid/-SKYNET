import type { MemoryEntry } from '@/data/skynet';

export interface MemoryManager {
  list(entries: MemoryEntry[]): MemoryEntry[];
  remove(entries: MemoryEntry[], id: string): MemoryEntry[];
}

export const memoryManager: MemoryManager = {
  list: (entries) => entries,
  remove: (entries, id) => entries.filter((entry) => entry.id !== id),
};
