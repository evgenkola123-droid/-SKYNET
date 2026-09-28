export interface ToolManager {
  enabled(toolIds: string[]): string[];
  toggle(toolIds: string[], toolId: string): string[];
}

export const toolManager: ToolManager = {
  enabled: (toolIds) => toolIds,
  toggle: (toolIds, toolId) => toolIds.includes(toolId) ? toolIds.filter((id) => id !== toolId) : [...toolIds, toolId],
};
