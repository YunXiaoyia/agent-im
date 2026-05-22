import { useEffect, useMemo, useState } from 'react';
import { agentApi, userApi } from '../services/api';
import { Agent, useChatStore } from '../store/chatStore';

interface AgentSettingsModalProps {
  onClose: () => void;
}

const providerOptions = [
  { value: 'mock', label: 'Mock' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'openai-compatible', label: 'OpenAI Compatible' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'anthropic-compatible', label: 'Anthropic Compatible' },
  { value: 'deepseek', label: 'DeepSeek' },
  { value: 'qwen', label: '通义千问 北京' },
  { value: 'qwen-intl', label: '通义千问 新加坡' },
  { value: 'qwen-us', label: '通义千问 美国' },
  { value: 'qwen-hk', label: '通义千问 香港' },
  { value: 'glm', label: '智谱 GLM' },
  { value: 'hunyuan', label: '腾讯混元' },
  { value: 'hunyuan-intl', label: '腾讯混元 国际' },
  { value: 'ernie', label: '文心一言' },
  { value: 'kimi', label: 'Kimi' },
  { value: 'kimi-bailian-us', label: 'Kimi 百炼美国' },
  { value: 'moonshot', label: 'Moonshot' },
  { value: 'ollama', label: 'Ollama' },
];

const providerDefaults: Record<string, { model: string; baseUrl?: string; apiKeyEnv?: string }> = {
  openai: { model: 'gpt-4o-mini', baseUrl: 'https://api.openai.com/v1', apiKeyEnv: 'OPENAI_API_KEY' },
  anthropic: { model: 'claude-3-5-haiku-latest', baseUrl: 'https://api.anthropic.com/v1', apiKeyEnv: 'ANTHROPIC_API_KEY' },
  deepseek: { model: 'deepseek-v4-flash', baseUrl: 'https://api.deepseek.com', apiKeyEnv: 'DEEPSEEK_API_KEY' },
  qwen: { model: 'qwen-plus', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', apiKeyEnv: 'DASHSCOPE_API_KEY' },
  'qwen-intl': { model: 'qwen-plus', baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', apiKeyEnv: 'DASHSCOPE_API_KEY' },
  'qwen-us': { model: 'qwen-plus', baseUrl: 'https://dashscope-us.aliyuncs.com/compatible-mode/v1', apiKeyEnv: 'DASHSCOPE_API_KEY' },
  'qwen-hk': { model: 'qwen-plus', baseUrl: 'https://cn-hongkong.dashscope.aliyuncs.com/compatible-mode/v1', apiKeyEnv: 'DASHSCOPE_API_KEY' },
  glm: { model: 'glm-4-flash', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', apiKeyEnv: 'ZHIPU_API_KEY' },
  hunyuan: { model: 'hunyuan-turbo', baseUrl: 'https://api.hunyuan.cloud.tencent.com', apiKeyEnv: 'HUNYUAN_API_KEY' },
  'hunyuan-intl': { model: 'hunyuan-turbo', baseUrl: 'https://hunyuan.ai.intl.tencentcloudapi.com', apiKeyEnv: 'HUNYUAN_API_KEY' },
  ernie: {
    model: 'ernie-4.0-turbo-8k',
    baseUrl: 'https://aip.baidubce.com/rpc/2.0/ai_custom/v1/wenxinworkshop/chat/completions',
    apiKeyEnv: 'ERNIE_API_KEY',
  },
  kimi: { model: 'kimi-for-coding', baseUrl: 'https://api.kimi.com/coding/v1', apiKeyEnv: 'KIMI_API_KEY' },
  'kimi-bailian-us': { model: 'moonshot-v1-8k', baseUrl: 'https://dashscope-us.aliyuncs.com/compatible-mode/v1', apiKeyEnv: 'DASHSCOPE_API_KEY' },
  moonshot: { model: 'moonshot-v1-8k', baseUrl: 'https://api.moonshot.cn/v1', apiKeyEnv: 'MOONSHOT_API_KEY' },
  ollama: { model: 'qwen2.5-coder', baseUrl: 'http://127.0.0.1:11434/v1' },
};

const defaultBaseUrls = new Set(
  Object.values(providerDefaults)
    .map((defaults) => defaults.baseUrl)
    .filter(Boolean)
);
const defaultApiKeyEnvs = new Set(
  Object.values(providerDefaults)
    .map((defaults) => defaults.apiKeyEnv)
    .filter(Boolean)
);

function getStringParam(agent: Agent | null, key: string): string {
  const value = agent?.config?.parameters?.[key];
  return typeof value === 'string' && value !== '***' ? value : '';
}

function getNumberParam(agent: Agent | null, key: string): string {
  const value = agent?.config?.parameters?.[key];
  return typeof value === 'number' || typeof value === 'string' ? String(value) : '';
}

function getBooleanParam(agent: Agent | null, key: string, fallback: boolean): boolean {
  const value = agent?.config?.parameters?.[key];
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return value === 'true';
  return fallback;
}

function isByteString(value: string): boolean {
  return [...value].every((char) => (char.codePointAt(0) || 0) <= 255);
}

function looksLikeUrl(value: string): boolean {
  return /^https?:\/\//i.test(value.trim());
}

export default function AgentSettingsModal({ onClose }: AgentSettingsModalProps) {
  const agents = useChatStore((state) => state.agents);
  const setAgents = useChatStore((state) => state.setAgents);
  const setUsers = useChatStore((state) => state.setUsers);
  const [selectedId, setSelectedId] = useState(agents[0]?.id || '');
  const selectedAgent = useMemo(
    () => agents.find((agent) => agent.id === selectedId) || null,
    [agents, selectedId]
  );
  const [nickname, setNickname] = useState('');
  const [role, setRole] = useState('DEV');
  const [provider, setProvider] = useState('mock');
  const [model, setModel] = useState('mock');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKeyEnv, setApiKeyEnv] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [temperature, setTemperature] = useState('');
  const [maxTokens, setMaxTokens] = useState('');
  const [stream, setStream] = useState(true);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!selectedAgent) return;
    setNickname(selectedAgent.nickname || selectedAgent.username);
    setRole(selectedAgent.config?.role || 'DEV');
    setProvider(selectedAgent.config?.provider || 'mock');
    setModel(selectedAgent.config?.model || 'mock');
    setSystemPrompt(selectedAgent.config?.systemPrompt || '');
    setBaseUrl(getStringParam(selectedAgent, 'baseUrl'));
    setApiKeyEnv(getStringParam(selectedAgent, 'apiKeyEnv'));
    setApiKey('');
    setTemperature(getNumberParam(selectedAgent, 'temperature'));
    setMaxTokens(getNumberParam(selectedAgent, 'maxTokens'));
    setStream(getBooleanParam(selectedAgent, 'stream', true));
    setStatus('');
    setError('');
  }, [selectedAgent?.id]);

  const isMock = provider === 'mock';

  const buildParameters = () => {
    if (isMock) return null;
    const parameters: Record<string, unknown> = { stream };
    if (baseUrl.trim()) parameters.baseUrl = baseUrl.trim();
    if (apiKeyEnv.trim()) parameters.apiKeyEnv = apiKeyEnv.trim();
    if (apiKey.trim()) parameters.apiKey = apiKey.trim();
    if (temperature.trim()) parameters.temperature = Number(temperature);
    if (maxTokens.trim()) parameters.maxTokens = Number(maxTokens);
    return parameters;
  };

  const refreshAgents = async () => {
    const [agentsRes, usersRes] = await Promise.all([
      agentApi.list(),
      userApi.list(),
    ]);
    setAgents(agentsRes.data.agents || []);
    setUsers(usersRes.data.users || []);
  };

  const handleHealth = async () => {
    setError('');
    setStatus('检查中...');
    try {
      const res = await agentApi.runtimeHealth(provider, model);
      const health = res.data.health;
      setStatus(health.available ? `可用：${health.adapterId}` : `不可用：${health.unavailableReason || '配置缺失'}`);
    } catch (err: any) {
      setStatus('');
      setError(err.response?.data?.error || '健康检查失败');
    }
  };

  const handleSave = async () => {
    if (!selectedAgent) return;
    setSaving(true);
    setError('');
    setStatus('');
    try {
      if (apiKey.trim() && !isByteString(apiKey.trim())) {
        setError('API Key 只能填写密钥本身，不能包含中文或整段说明文字');
        return;
      }
      if (apiKey.trim() && (apiKey.trim() === model.trim() || looksLikeUrl(apiKey))) {
        setError('API Key 不能填写模型名或接口地址；如果使用 .env，请把 API Key 输入框留空');
        return;
      }
      if (!isMock && looksLikeUrl(model)) {
        setError('模型字段只能填写模型名，例如 deepseek-v4-flash；Base URL 请填到 Base URL 字段');
        return;
      }
      const parameters = buildParameters();
      await agentApi.update(selectedAgent.id, {
        nickname,
        role,
        provider,
        model,
        systemPrompt: systemPrompt.trim() ? systemPrompt : null,
        parameters,
      });
      await refreshAgents();
      setStatus('已保存');
    } catch (err: any) {
      setError(err.response?.data?.reason || err.response?.data?.error || '保存失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-2xl p-6 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-lg font-semibold text-gray-800">智能体配置</h2>
          <button
            onClick={onClose}
            className="h-8 w-8 rounded-md text-gray-500 hover:bg-gray-100 hover:text-gray-700"
            aria-label="关闭智能体配置"
            type="button"
          >
            x
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="block">
            <span className="block text-sm font-medium text-gray-700 mb-1">智能体</span>
            <select
              value={selectedId}
              onChange={(event) => setSelectedId(event.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-md"
            >
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.nickname || agent.username}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="block text-sm font-medium text-gray-700 mb-1">昵称</span>
            <input
              value={nickname}
              onChange={(event) => setNickname(event.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-md"
            />
          </label>

          <label className="block">
            <span className="block text-sm font-medium text-gray-700 mb-1">角色</span>
            <select
              value={role}
              onChange={(event) => setRole(event.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-md"
            >
              <option value="PM">PM</option>
              <option value="ARCHITECT">ARCHITECT</option>
              <option value="DEV">DEV</option>
              <option value="QA">QA</option>
              <option value="DESIGNER">DESIGNER</option>
            </select>
          </label>

          <label className="block">
            <span className="block text-sm font-medium text-gray-700 mb-1">Provider</span>
            <select
              value={provider}
              onChange={(event) => {
                const nextProvider = event.target.value;
                const defaults = providerDefaults[nextProvider];
                setProvider(nextProvider);
                if (nextProvider === 'mock') setModel('mock');
                if (defaults && (model === 'mock' || !model.trim())) {
                  setModel(defaults.model);
                }
                if (defaults?.baseUrl && (!baseUrl.trim() || defaultBaseUrls.has(baseUrl.trim()))) {
                  setBaseUrl(defaults.baseUrl);
                }
                if (defaults?.apiKeyEnv && (!apiKeyEnv.trim() || defaultApiKeyEnvs.has(apiKeyEnv.trim()))) {
                  setApiKeyEnv(defaults.apiKeyEnv);
                }
              }}
              className="w-full px-3 py-2 border border-gray-300 rounded-md"
            >
              {providerOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block md:col-span-2">
            <span className="block text-sm font-medium text-gray-700 mb-1">模型</span>
            <input
              value={model}
              onChange={(event) => setModel(event.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-md"
              placeholder="gpt-4o-mini / deepseek-v4-flash / qwen2.5-coder"
            />
          </label>
        </div>

        {!isMock && (
          <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="block md:col-span-2">
              <span className="block text-sm font-medium text-gray-700 mb-1">Base URL</span>
              <input
                value={baseUrl}
                onChange={(event) => setBaseUrl(event.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-md"
                placeholder="https://api.openai.com/v1"
              />
            </label>

            <label className="block">
              <span className="block text-sm font-medium text-gray-700 mb-1">API Key 环境变量</span>
              <input
                value={apiKeyEnv}
                onChange={(event) => setApiKeyEnv(event.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-md"
                placeholder="OPENAI_API_KEY"
              />
            </label>

            <label className="block">
              <span className="block text-sm font-medium text-gray-700 mb-1">API Key</span>
              <input
                type="password"
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-md"
                placeholder="留空则不覆盖"
              />
            </label>

            <label className="block">
              <span className="block text-sm font-medium text-gray-700 mb-1">Temperature</span>
              <input
                value={temperature}
                onChange={(event) => setTemperature(event.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-md"
                placeholder="0.2"
              />
            </label>

            <label className="block">
              <span className="block text-sm font-medium text-gray-700 mb-1">Max Tokens</span>
              <input
                value={maxTokens}
                onChange={(event) => setMaxTokens(event.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-md"
                placeholder="2048"
              />
            </label>

            <label className="md:col-span-2 flex items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={stream}
                onChange={(event) => setStream(event.target.checked)}
              />
              流式输出
            </label>
          </div>
        )}

        <label className="block mt-5">
          <span className="block text-sm font-medium text-gray-700 mb-1">System Prompt</span>
          <textarea
            value={systemPrompt}
            onChange={(event) => setSystemPrompt(event.target.value)}
            className="w-full min-h-28 px-3 py-2 border border-gray-300 rounded-md"
            placeholder="留空则使用角色默认提示词"
          />
        </label>

        {status && <div className="mt-4 text-sm text-green-700 bg-green-50 px-3 py-2 rounded-md">{status}</div>}
        {error && <div className="mt-4 text-sm text-red-600 bg-red-50 px-3 py-2 rounded-md">{error}</div>}

        <div className="flex items-center justify-end gap-2 mt-5">
          <button
            type="button"
            onClick={handleHealth}
            className="px-3 py-2 text-sm text-gray-700 rounded-md hover:bg-gray-100"
          >
            检查
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-2 text-sm text-gray-600 rounded-md hover:bg-gray-100"
          >
            关闭
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={!selectedAgent || saving}
            className="px-4 py-2 text-sm bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50"
          >
            {saving ? '保存中...' : '保存'}
          </button>
        </div>
      </div>
    </div>
  );
}
