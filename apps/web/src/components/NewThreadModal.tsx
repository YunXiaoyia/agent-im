import { useState } from 'react';
import { useChatStore } from '../store/chatStore';
import { useAuthStore } from '../store/authStore';
import { threadApi } from '../services/api';
import { uniqueUsersById } from '../utils/users';

interface Props {
  onClose: () => void;
  onCreated: () => void;
}

export default function NewThreadModal({ onClose, onCreated }: Props) {
  const [type, setType] = useState<'DIRECT' | 'GROUP'>('DIRECT');
  const [name, setName] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const currentUser = useAuthStore((state) => state.user);
  const users = useChatStore((state) => state.users);
  const agents = useChatStore((state) => state.agents);

  const allUsers = uniqueUsersById([...users, ...agents]).filter((user) => user.id !== currentUser?.id);
  const defaultPm = agents.find((agent) => agent.config?.role === 'PM');
  const hasSelectedAgent = selectedIds.some((id) => allUsers.find((user) => user.id === id)?.type === 'AGENT');
  const shouldUseTaskThread = type === 'GROUP' || hasSelectedAgent;
  const finalMemberIds =
    shouldUseTaskThread && defaultPm && !selectedIds.includes(defaultPm.id)
      ? [...selectedIds, defaultPm.id]
      : selectedIds;

  const toggleUser = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSubmit = async () => {
    if (selectedIds.length === 0) return;
    setLoading(true);
    try {
      await threadApi.create({
        type: shouldUseTaskThread ? 'GROUP' : type,
        name: shouldUseTaskThread ? name || undefined : undefined,
        memberIds: finalMemberIds,
        defaultPmId: shouldUseTaskThread ? defaultPm?.id : undefined,
      });
      onCreated();
      onClose();
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-[#1f2329]/60 backdrop-blur-sm flex items-center justify-center z-50 transition-opacity duration-300">
      <div className="bg-white rounded-2xl shadow-[0_8px_30px_rgb(29,33,41,0.08)] w-full max-w-md p-6 border border-[#dee0e3]/80 transform scale-100 transition-all duration-300 animate-scale-up">
        <h2 className="text-[#1f2329] text-base font-bold mb-5 flex items-center gap-2">
          <svg className="w-5 h-5 text-[#3370ff]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M17 8h2a2 2 0 012 2v6a2 2 0 01-2 2h-2v4l-4-4H9a1.9 1.9 0 01-1-.26M7 8V4a2 2 0 012-2h6a2 2 0 012 2v4a2 2 0 01-2 2H9l-2.07 2M7 8H5a2 2 0 00-2 2v6a2 2 0 002 2h2v-4H7a1.9 1.9 0 01-1-.26" />
          </svg>
          创建新会话
        </h2>

        <div className="mb-5">
          <label className="block text-xs font-semibold text-[#646a73] mb-2">会话类型</label>
          <div className="flex gap-4">
            <label className={`flex-1 flex items-center justify-center gap-2.5 py-2.5 border rounded-xl cursor-pointer transition-all ${
              type === 'DIRECT'
                ? 'border-[#3370ff] bg-[#e8f3ff]/40 text-[#3370ff] shadow-sm'
                : 'border-[#dee0e3] hover:bg-[#f2f3f5]/80 text-[#646a73]'
            }`}>
              <input
                type="radio"
                value="DIRECT"
                checked={type === 'DIRECT'}
                onChange={() => setType('DIRECT')}
                className="w-4 h-4 accent-[#3370ff] cursor-pointer"
                aria-label="私聊"
              />
              <span className="text-xs font-semibold">私聊</span>
            </label>
            <label className={`flex-1 flex items-center justify-center gap-2.5 py-2.5 border rounded-xl cursor-pointer transition-all ${
              type === 'GROUP'
                ? 'border-[#3370ff] bg-[#e8f3ff]/40 text-[#3370ff] shadow-sm'
                : 'border-[#dee0e3] hover:bg-[#f2f3f5]/80 text-[#646a73]'
            }`}>
              <input
                type="radio"
                value="GROUP"
                checked={type === 'GROUP'}
                onChange={() => setType('GROUP')}
                className="w-4 h-4 accent-[#3370ff] cursor-pointer"
                aria-label="群聊"
              />
              <span className="text-xs font-semibold">群聊</span>
            </label>
          </div>
        </div>

        {shouldUseTaskThread && (
          <div className="mb-5">
            <label className="block text-xs font-semibold text-[#646a73] mb-2">群聊名称</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2.5 text-xs border border-[#dee0e3] rounded-xl focus:outline-none focus:border-[#3370ff] focus:ring-2 focus:ring-[#3370ff]/20 transition-all placeholder-[#c5c7ca]"
              placeholder="输入群聊名称"
            />
          </div>
        )}

        {shouldUseTaskThread && defaultPm && (
          <div className="mb-5 rounded-xl border border-[#dee0e3]/80 bg-[#f8fbff] px-3 py-2.5">
            <div className="text-xs font-semibold text-[#1f2329]">{defaultPm.nickname || defaultPm.username}</div>
            <div className="mt-1 text-[10px] leading-relaxed text-[#646a73]">默认 PM · 主线程接收</div>
          </div>
        )}

        <div className="mb-6">
          <label className="block text-xs font-semibold text-[#646a73] mb-2">选择成员</label>
          <div className="max-h-48 overflow-y-auto border border-[#dee0e3]/80 rounded-xl p-2 space-y-1 custom-scrollbar">
            {allUsers.map((user) => {
              const displayName = user.nickname || user.username;
              const isDefaultPm = shouldUseTaskThread && defaultPm?.id === user.id;
              return (
                <label
                  key={user.id}
                  className={`flex items-center justify-between px-3 py-2 rounded-lg cursor-pointer transition-all border ${
                    selectedIds.includes(user.id)
                      ? 'bg-[#e8f3ff]/50 border-[#3370ff]/30 text-[#3370ff]'
                      : 'border-transparent hover:bg-[#f2f3f5]/80 text-[#1f2329]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`w-6 h-6 rounded-md flex items-center justify-center text-white text-[10px] font-bold ${
                      user.type === 'AGENT'
                        ? 'bg-gradient-to-br from-[#8f3ff2] to-[#b066ff]'
                        : 'bg-gradient-to-br from-[#3370ff] to-[#4e83ff]'
                    }`}>
                      {user.type === 'AGENT' ? '🤖' : displayName.charAt(0).toUpperCase()}
                    </div>
                    <span className="text-xs font-medium truncate">{displayName}</span>
                    {isDefaultPm && (
                      <span className="text-[9px] bg-blue-50 text-[#3370ff] px-1.5 py-0.5 rounded font-semibold flex-shrink-0">
                        默认 PM
                      </span>
                    )}
                    {user.type === 'AGENT' && (
                      <span className="text-[9px] bg-purple-50 text-purple-600 px-1.5 py-0.5 rounded font-semibold flex-shrink-0">
                        智能体
                      </span>
                    )}
                  </div>
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(user.id) || isDefaultPm}
                    onChange={() => toggleUser(user.id)}
                    disabled={isDefaultPm}
                    className="w-4 h-4 rounded text-[#3370ff] border-[#dee0e3] focus:ring-[#3370ff] cursor-pointer transition-all"
                    aria-label={displayName}
                  />
                </label>
              );
            })}
          </div>
        </div>

        <div className="flex justify-end gap-2.5">
          <button
            onClick={onClose}
            className="px-4 py-2 border border-[#dee0e3] text-[#646a73] hover:bg-[#f2f3f5] rounded-xl text-xs font-semibold transition-all cursor-pointer active:scale-95"
          >
            取消
          </button>
          <button
            onClick={handleSubmit}
            disabled={selectedIds.length === 0 || loading}
            className="px-4 py-2 bg-[#3370ff] text-white hover:bg-[#4e83ff] disabled:opacity-50 rounded-xl text-xs font-semibold transition-all cursor-pointer shadow-[0_2px_6px_rgba(51,112,255,0.15)] active:scale-95"
          >
            {loading ? '创建中...' : '创建'}
          </button>
        </div>
      </div>
    </div>
  );
}
