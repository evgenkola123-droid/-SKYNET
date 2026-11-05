import test from 'node:test';
import assert from 'node:assert/strict';
import { agentRouter } from '../artifacts/skynet/src/core/agent-router';
import { agentTemplateFor, agentTemplates, permittedAgentTools } from '../artifacts/skynet/src/core/agent-templates';
import { agents } from '../artifacts/skynet/src/data/skynet';

test('agent catalog has one unique template for each published agent', () => {
  assert.equal(new Set(agentTemplates.map(x => x.id)).size, agentTemplates.length);
  for (const agent of agents) assert.ok(agentTemplateFor(agent), agent.id);
});
test('unknown and absent agent cannot obtain tools', () => {
  assert.deepEqual(permittedAgentTools(null, ['calculator']), []);
  assert.deepEqual(permittedAgentTools({ id: 'unknown', name: 'Unknown' }, ['calculator']), []);
});
test('coding agent cannot use time tool but can use calculator', () => {
  assert.deepEqual(permittedAgentTools(agents.find(a => a.id === 'coding')!, ['time', 'calculator']), ['calculator']);
});
test('reviewer role has instructions and only permitted tools', () => {
  const reviewer = agents.find(a => a.id === 'reviewer')!;
  assert.match(agentTemplateFor(reviewer)!.instructions, /ошибки/);
  assert.deepEqual(permittedAgentTools(reviewer, ['time', 'text-analyzer', 'calculator']), ['text-analyzer', 'calculator']);
});
test('agent router never selects an unavailable role', () => {
  const routed = agentRouter.route('Проверь код на ошибки', agents.filter(a => a.id === 'research'));
  assert.equal(routed.agent, null);
});
test('agent router uses a registered agent instance', () => {
  const coding = agents.find(a => a.id === 'coding')!;
  assert.equal(agentRouter.route('Проверь код', [coding]).agent, coding);
});
