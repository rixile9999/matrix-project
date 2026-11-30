// A fixed catalogue for handler tests: they never read the real home directory or run a real `agy`.
export const CATALOGUE = [
  { id: 'codex', name: 'Codex', models: [{ id: 'gpt-test-a', name: 'GPT Test A', efforts: ['low', 'medium', 'high'] }, { id: 'gpt-test-b', name: 'GPT Test B', efforts: ['medium', 'ultra'] }, { id: 'gpt-test-c', name: 'GPT Test C', efforts: [] }], recommended: { model: 'gpt-test-a', effort: 'medium' } },
  { id: 'claude', name: 'Claude Code', models: ['sonnet', 'opus', 'haiku', 'fable'].map(id => ({ id, name: id[0].toUpperCase() + id.slice(1), efforts: ['low', 'medium', 'high', 'xhigh', 'max'] })), recommended: { model: 'sonnet', effort: 'medium' } },
  { id: 'qwen', name: 'Qwen Code', models: [{ id: 'qwen-test', name: 'qwen-test', efforts: [] }], recommended: { model: 'qwen-test', effort: '' } },
  { id: 'agy', name: 'agy', models: [{ id: 'agy-test-high', name: 'Agy Test (High)', efforts: [] }], recommended: { model: '', effort: '' } }
];
export const agents = async () => CATALOGUE;
