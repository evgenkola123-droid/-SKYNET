import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyTask, modelRouter } from '../artifacts/skynet/src/core/model-router.ts';

const models = [
  { id: 'glm-4.7', name: 'glm-4.7', provider: 'Z.ai', type: 'text', status: 'ready', context: '128k' },
  { id: 'glm-4.5-flash', name: 'glm-4.5-flash', provider: 'Z.ai', type: 'text', status: 'ready', context: '128k' },
];

test('simple Auto task selects Flash regardless of input order', () => {
  assert.equal(modelRouter.route('Auto', 'Обычный', 'general', models, 'Переведи слово').model.id, 'glm-4.5-flash');
});
test('complex Auto task selects stronger configured model', () => {
  assert.equal(modelRouter.route('Auto', 'Обычный', 'general', models, 'Проверь безопасность приложения').model.id, 'glm-4.7');
});
test('analysis mode selects stronger model', () => {
  assert.equal(modelRouter.route('Auto', 'Анализ', 'general', models, 'Привет').model.id, 'glm-4.7');
});
test('manual model choice is respected', () => {
  assert.equal(modelRouter.route('glm-4.5-flash', 'Анализ', 'coding', models, 'Проверь код').model.id, 'glm-4.5-flash');
});
test('single available model works', () => {
  assert.equal(modelRouter.route('Auto', 'Анализ', 'coding', models.slice(1), 'Проверь код').model.id, 'glm-4.5-flash');
});
test('risk keywords override economy classification', () => {
  assert.equal(classifyTask('general', 'Обычный', 'Подготовь налоговую жалобу'), 'advanced');
});

test('unknown manually requested model is rejected', () => {
  assert.throws(() => modelRouter.route('not-available', 'Обычный', 'general', models, 'Привет'), /недоступна/);
});
test('Auto rejects empty available model list', () => {
  assert.throws(() => modelRouter.route('Auto', 'Обычный', 'general', [], 'Привет'), /Нет доступных моделей/);
});
test('Auto rejects list containing only pseudo Auto model', () => {
  const pseudo = { ...models[0], id: 'auto', name: 'Auto' };
  assert.throws(() => modelRouter.route('Auto', 'Обычный', 'general', [pseudo], 'Привет'), /Нет доступных моделей/);
});

test('choose returns undefined for an unknown model', () => {
  assert.equal(modelRouter.choose('not-available', models), undefined);
});
test('choose ignores pseudo Auto model', () => {
  assert.equal(modelRouter.choose('Auto', [{ ...models[0], id: 'auto', name: 'Auto' }]), undefined);
});
test('choose returns exact available model', () => {
  assert.equal(modelRouter.choose('glm-4.7', models)?.id, 'glm-4.7');
});
