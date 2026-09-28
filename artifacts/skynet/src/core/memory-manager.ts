import type { CoreMemoryEntry } from './types';

const tokenize = (value: string) => value.toLowerCase().split(/[^а-яёa-z0-9]+/i).filter((token) => token.length > 2);

export interface MemoryManager {
  list(entries: CoreMemoryEntry[]): CoreMemoryEntry[];
  remove(entries: CoreMemoryEntry[], id: string): CoreMemoryEntry[];
  getRelevantMemory(query: string, entries: CoreMemoryEntry[], limit?: number): CoreMemoryEntry[];
  saveMemory(entries: CoreMemoryEntry[], entry: CoreMemoryEntry): CoreMemoryEntry[];
  clearMemory(): CoreMemoryEntry[];
}

export const memoryManager: MemoryManager = {
  list: (entries) => entries,
  remove: (entries, id) => entries.filter((entry) => entry.id !== id),
  getRelevantMemory(query, entries, limit = 3) {
    const queryTokens = tokenize(query);
    return entries
      .map((entry, index) => {
        const haystack = tokenize(`${entry.category} ${entry.title} ${entry.text}`);
        const score = queryTokens.reduce((total, token) => total + (haystack.includes(token) ? 1 : 0), 0);
        return { entry, score, index };
      })
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .slice(0, limit)
      .map(({ entry }) => entry);
  },
  saveMemory: (entries, entry) => [entry, ...entries.filter((current) => current.id !== entry.id)],
  clearMemory: () => [],
};
