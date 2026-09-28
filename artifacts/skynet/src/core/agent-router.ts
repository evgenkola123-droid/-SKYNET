import type { Agent } from '@/data/skynet';

export interface AgentRouter {
  resolve(agentId: string, available: Agent[]): Agent | undefined;
}

export const agentRouter: AgentRouter = {
  resolve(agentId, available) {
    return available.find((agent) => agent.id === agentId);
  },
};
