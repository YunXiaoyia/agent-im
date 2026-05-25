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
const savedApiKeyMask = '•••••••• 已保存';

function getStringParam(agent: Agent | null, key: string): string {
  const value = agent?.config?.parameters?.[key];
  return typeof value === 'string' && value !== '***' ? value : '';
}

function hasSavedApiKey(agent: Agent | null): boolean {
  return agent?.config?.parameters?.apiKey === '***';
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

  const refreshAgents = async () => {
    const [agentsRes, usersRes] = await Promise.all([
      agentApi.list(),
      userApi.list(),
    ]);
    setAgents(agentsRes.data.agents || []);
    setUsers(usersRes.data.users || []);
  };

  useEffect(() => {
    refreshAgents().catch((err) => {
      setError(err.response?.data?.error || '加载智能体配置失败');
    });
  }, []);

  useEffect(() => {
    if (!agents.length) return;
    if (!selectedId || !agents.some((agent) => agent.id === selectedId)) {
      setSelectedId(agents[0].id);
    }
  }, [agents, selectedId]);

  useEffect(() => {
    if (!selectedAgent) return;
    setNickname(selectedAgent.nickname || selectedAgent.username);
    setRole(selectedAgent.config?.role || 'DEV');
    setProvider(selectedAgent.config?.provider || 'mock');
    setModel(selectedAgent.config?.model || 'mock');
    setSystemPrompt(selectedAgent.config?.systemPrompt || '');
    setBaseUrl(getStringParam(selectedAgent, 'baseUrl'));
    setApiKeyEnv(getStringParam(selectedAgent, 'apiKeyEnv'));
    setApiKey(hasSavedApiKey(selectedAgent) ? savedApiKeyMask : '');
    setTemperature(getNumberParam(selectedAgent, 'temperature'));
    setMaxTokens(getNumberParam(selectedAgent, 'maxTokens'));
    setStream(getBooleanParam(selectedAgent, 'stream', true));
    setStatus('');
    setError('');
  }, [selectedAgent]);

  const isMock = provider === 'mock';

  const buildParameters = () => {
    if (isMock) return null;
    const parameters: Record<string, unknown> = { stream };
    if (baseUrl.trim()) parameters.baseUrl = baseUrl.trim();
    if (apiKeyEnv.trim()) parameters.apiKeyEnv = apiKeyEnv.trim();
    if (apiKey.trim() && apiKey.trim() !== savedApiKeyMask) parameters.apiKey = apiKey.trim();
    if (temperature.trim()) parameters.temperature = Number(temperature);
    if (maxTokens.trim()) parameters.maxTokens = Number(maxTokens);
    return parameters;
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
      const nextApiKey = apiKey.trim();
      const shouldValidateApiKey = Boolean(nextApiKey && nextApiKey !== savedApiKeyMask);
      if (shouldValidateApiKey && !isByteString(nextApiKey)) {
        setError('API Key 只能填写密钥本身，不能包含中文或整段说明文字');
        return;
      }
      if (shouldValidateApiKey && (nextApiKey === model.trim() || looksLikeUrl(nextApiKey))) {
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
    <div className="fixed inset-0 bg-[#1f2329]/60 backdrop-blur-sm flex items-center justify-center z-50 transition-opacity duration-300">
      <div className="bg-white rounded-2xl shadow-[0_8px_30px_rgb(29,33,41,0.08)] w-full max-w-2xl p-6 border border-[#dee0e3]/80 max-h-[90vh] overflow-y-auto custom-scrollbar transform scale-100 transition-all duration-300 animate-scale-up">
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-[#1f2329] text-base font-bold flex items-center gap-2">
            <svg className="w-5 h-5 text-[#3370ff]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456zM16.894 20.567L16.5 21.75l-.394-1.183a2.25 2.25 0 00-1.423-1.423L13.5 18.75l1.183-.394a2.25 2.25 0 001.423-1.423l.394-1.183.394 1.183a2.25 2.25 0 001.423 1.423l1.183.394-1.183.394a2.25 2.25 0 00-1.423 1.423z" />
            </svg>
            智能体配置
          </h2>
          <button
            onClick={onClose}
            className="h-8 w-8 rounded-lg text-[#646a73] hover:bg-[#f2f3f5] hover:text-[#1f2329] flex items-center justify-center transition-colors cursor-pointer"
            aria-label="关闭智能体配置"
            type="button"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="block">
            <span className="block text-xs font-semibold text-[#646a73] mb-1.5">智能体</span>
            <select
              value={selectedId}
              onChange={(event) => setSelectedId(event.target.value)}
              className="w-full px-3 py-2 text-xs border border-[#dee0e3] rounded-xl focus:outline-none focus:border-[#3370ff] focus:ring-2 focus:ring-[#3370ff]/20 bg-white transition-all"
            >
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.nickname || agent.username}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="block text-xs font-semibold text-[#646a73] mb-1.5">昵称</span>
            <input
              value={nickname}
              onChange={(event) => setNickname(event.target.value)}
              className="w-full px-3 py-2.5 text-xs border border-[#dee0e3] rounded-xl focus:outline-none focus:border-[#3370ff] focus:ring-2 focus:ring-[#3370ff]/20 transition-all placeholder-[#c5c7ca]"
            />
          </label>

          <label className="block">
            <span className="block text-xs font-semibold text-[#646a73] mb-1.5">角色</span>
            <select
              value={role}
              onChange={(event) => setRole(event.target.value)}
              className="w-full px-3 py-2 text-xs border border-[#dee0e3] rounded-xl focus:outline-none focus:border-[#3370ff] focus:ring-2 focus:ring-[#3370ff]/20 bg-white transition-all"
            >
              <option value="PM">PM</option>
              <option value="ARCHITECT">ARCHITECT</option>
              <option value="DEV">DEV</option>
              <option value="QA">QA</option>
              <option value="DESIGNER">DESIGNER</option>
            </select>
          </label>

          <label className="block">
            <span className="block text-xs font-semibold text-[#646a73] mb-1.5">Provider</span>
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
              className="w-full px-3 py-2 text-xs border border-[#dee0e3] rounded-xl focus:outline-none focus:border-[#3370ff] focus:ring-2 focus:ring-[#3370ff]/20 bg-white transition-all"
            >
              {providerOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block md:col-span-2">
            <span className="block text-xs font-semibold text-[#646a73] mb-1.5">模型</span>
            <input
              value={model}
              onChange={(event) => setModel(event.target.value)}
              className="w-full px-3 py-2.5 text-xs border border-[#dee0e3] rounded-xl focus:outline-none focus:border-[#3370ff] focus:ring-2 focus:ring-[#3370ff]/20 transition-all placeholder-[#c5c7ca]"
              placeholder="gpt-4o-mini / deepseek-v4-flash / qwen2.5-coder"
            />
          </label>
        </div>

        {!isMock && (
          <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-gray-100">
            <label className="block md:col-span-2">
              <span className="block text-xs font-semibold text-[#646a73] mb-1.5">Base URL</span>
              <input
                value={baseUrl}
                onChange={(event) => setBaseUrl(event.target.value)}
                className="w-full px-3 py-2.5 text-xs border border-[#dee0e3] rounded-xl focus:outline-none focus:border-[#3370ff] focus:ring-2 focus:ring-[#3370ff]/20 transition-all placeholder-[#c5c7ca]"
                placeholder="https://api.openai.com/v1"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-semibold text-[#646a73] mb-1.5">API Key 环境变量</span>
              <input
                value={apiKeyEnv}
                onChange={(event) => setApiKeyEnv(event.target.value)}
                className="w-full px-3 py-2.5 text-xs border border-[#dee0e3] rounded-xl focus:outline-none focus:border-[#3370ff] focus:ring-2 focus:ring-[#3370ff]/20 transition-all placeholder-[#c5c7ca]"
                placeholder="OPENAI_API_KEY"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-semibold text-[#646a73] mb-1.5">API Key</span>
              <input
                type="password"
                value={apiKey}
                onFocus={() => {
                  if (apiKey === savedApiKeyMask) setApiKey('');
                }}
                onBlur={() => {
                  if (!apiKey.trim() && hasSavedApiKey(selectedAgent)) setApiKey(savedApiKeyMask);
                }}
                onChange={(event) => setApiKey(event.target.value)}
                className="w-full px-3 py-2.5 text-xs border border-[#dee0e3] rounded-xl focus:outline-none focus:border-[#3370ff] focus:ring-2 focus:ring-[#3370ff]/20 transition-all placeholder-[#c5c7ca]"
                placeholder={hasSavedApiKey(selectedAgent) ? '已保存，输入新 Key 可替换' : '留空则不设置'}
              />
            </label>

            <label className="block">
              <span className="block text-xs font-semibold text-[#646a73] mb-1.5">Temperature</span>
              <input
                value={temperature}
                onChange={(event) => setTemperature(event.target.value)}
                className="w-full px-3 py-2.5 text-xs border border-[#dee0e3] rounded-xl focus:outline-none focus:border-[#3370ff] focus:ring-2 focus:ring-[#3370ff]/20 transition-all placeholder-[#c5c7ca]"
                placeholder="0.2"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-semibold text-[#646a73] mb-1.5">Max Tokens</span>
              <input
                value={maxTokens}
                onChange={(event) => setMaxTokens(event.target.value)}
                className="w-full px-3 py-2.5 text-xs border border-[#dee0e3] rounded-xl focus:outline-none focus:border-[#3370ff] focus:ring-2 focus:ring-[#3370ff]/20 transition-all placeholder-[#c5c7ca]"
                placeholder="2048"
              />
            </label>

            <label className="md:col-span-2 flex items-center gap-2 text-xs font-semibold text-[#1f2329] cursor-pointer py-1">
              <input
                type="checkbox"
                checked={stream}
                onChange={(event) => setStream(event.target.checked)}
                className="w-4 h-4 rounded text-[#3370ff] border-[#dee0e3] focus:ring-[#3370ff] transition-all cursor-pointer"
              />
              流式输出
            </label>
          </div>
        )}

        <label className="block mt-5 pt-4 border-t border-gray-100">
          <span className="block text-xs font-semibold text-[#646a73] mb-1.5">System Prompt</span>
          <textarea
            value={systemPrompt}
            onChange={(event) => setSystemPrompt(event.target.value)}
            className="w-full min-h-28 px-3 py-2.5 text-xs border border-[#dee0e3] rounded-xl focus:outline-none focus:border-[#3370ff] focus:ring-2 focus:ring-[#3370ff]/20 transition-all placeholder-[#c5c7ca] custom-scrollbar"
            placeholder="留空则使用角色默认提示词"
          />
        </label>

        {status && (
          <div className="mt-4 text-xs text-[#00b578] bg-[#e6f8f3] border border-[#00b578]/20 px-3.5 py-2.5 rounded-xl font-medium">
            {status}
          </div>
        )}
        {error && (
          <div className="text-xs text-red-600 bg-red-50/80 border border-red-100 px-3.5 py-2.5 rounded-xl font-medium">
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 mt-6 pt-4 border-t border-gray-100">
          <button
            type="button"
            onClick={handleHealth}
            className="px-4 py-2 border border-[#dee0e3] text-[#1f2329] hover:bg-[#f2f3f5] rounded-xl text-xs font-semibold transition-all cursor-pointer active:scale-95 flex items-center gap-1.5"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
            </svg>
            检查
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 border border-[#dee0e3] text-[#646a73] hover:bg-[#f2f3f5] rounded-xl text-xs font-semibold transition-all cursor-pointer active:scale-95"
          >
            关闭
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={!selectedAgent || saving}
            className="px-4 py-2 bg-[#3370ff] text-white hover:bg-[#4e83ff] disabled:opacity-50 rounded-xl text-xs font-semibold transition-all cursor-pointer shadow-[0_2px_6px_rgba(51,112,255,0.15)] active:scale-95"
          >
            {saving ? '保存中...' : '保存'}
          </button>
        </div>
      </div>
    </div>
  );
}
