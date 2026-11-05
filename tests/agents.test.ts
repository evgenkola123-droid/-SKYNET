import test from 'node:test';
import assert from 'node:assert/strict';
import { agentRouter } from '../artifacts/skynet/src/core/agent-router';
import { agentTemplateFor, agentTemplates, permittedAgentTools } from '../artifacts/skynet/src/core/agent-templates';
import { agents } from '../artifacts/skynet/src/data/skynet';
import { runAgentReview } from '../artifacts/skynet/src/core/agent-workflow';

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

test('worker then reviewer execute in order with original task and draft', async () => {
  const calls: string[] = [];
  const worker = agents.find(a => a.id === 'coding')!;
  const reviewer = agents.find(a => a.id === 'reviewer')!;
  const result = await runAgentReview('Проверь функцию', worker, reviewer, async (agent, input) => {
    calls.push(agent.id);
    if (agent.id === 'reviewer') {
      assert.match(input, /Проверь функцию/);
      assert.match(input, /Рабочий результат/);
      return 'Есть замечание';
    }
    return 'Рабочий результат';
  });
  assert.deepEqual(calls, ['coding', 'reviewer']);
  assert.equal(result.draft, 'Рабочий результат');
  assert.equal(result.review, 'Есть замечание');
  assert.equal(result.steps.length, 2);
});
test('workflow refuses unknown worker or missing reviewer', async () => {
  const reviewer = agents.find(a => a.id === 'reviewer')!;
  const worker = agents.find(a => a.id === 'coding')!;
  const execute = async () => 'Ответ';
  await assert.rejects(runAgentReview('Задача', { id: 'unknown', name: 'unknown' }, reviewer, execute), /Недоступная рабочая роль/);
  await assert.rejects(runAgentReview('Задача', worker, worker, execute), /Недоступен проверяющий/);
  await assert.rejects(runAgentReview('', worker, reviewer, execute), /Некорректная задача/);
});
test('workflow stops on empty worker result without calling reviewer', async () => {
  const worker = agents.find(a => a.id === 'coding')!;
  const reviewer = agents.find(a => a.id === 'reviewer')!;
  let calls = 0;
  await assert.rejects(runAgentReview('Задача', worker, reviewer, async () => { calls++; return ''; }), /Рабочий агент/);
  assert.equal(calls, 1);
});

test('workflow cancellation after worker prevents reviewer execution', async () => {
  const worker = agents.find(a => a.id === 'coding')!;
  const reviewer = agents.find(a => a.id === 'reviewer')!;
  const controller = new AbortController();
  let calls = 0;
  await assert.rejects(runAgentReview('Задача', worker, reviewer, async () => {
    calls++;
    controller.abort();
    return 'Черновик';
  }, controller.signal), /отменено/);
  assert.equal(calls, 1);
});
test('workflow cancellation before start invokes no agents', async () => {
  const worker = agents.find(a => a.id === 'coding')!;
  const reviewer = agents.find(a => a.id === 'reviewer')!;
  const controller = new AbortController();
  controller.abort();
  let calls = 0;
  await assert.rejects(runAgentReview('Задача', worker, reviewer, async () => { calls++; return 'Ответ'; }, controller.signal), /отменено/);
  assert.equal(calls, 0);
});
