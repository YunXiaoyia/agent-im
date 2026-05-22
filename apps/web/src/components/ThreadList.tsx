import { useChatStore } from '../store/chatStore';
import { threadApi } from '../services/api';

function getAvatarColor(name: string) {
  const colors = [
    'bg-red-500', 'bg-orange-500', 'bg-amber-500', 'bg-green-500',
    'bg-emerald-500', 'bg-teal-500', 'bg-cyan-500', 'bg-sky-500',
    'bg-blue-500', 'bg-indigo-500', 'bg-violet-500', 'bg-purple-500',
    'bg-fuchsia-500', 'bg-pink-500', 'bg-rose-500',
  ];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return colors[Math.abs(hash) % colors.length];
}

export default function ThreadList() {
  const threads = useChatStore((state) => state.threads);
  const currentThread = useChatStore((state) => state.currentThread);
  const setCurrentThread = useChatStore((state) => state.setCurrentThread);
  const updateThread = useChatStore((state) => state.updateThread);
  const removeThread = useChatStore((state) => state.removeThread);

  const handleRename = async (threadId: string, currentName: string) => {
    const nextName = window.prompt('群聊名称', currentName);
    if (nextName === null) return;

    const trimmed = nextName.trim();
    if (!trimmed) return;

    try {
      const res = await threadApi.update(threadId, { name: trimmed });
      updateThread(res.data.thread);
    } catch (err: any) {
      window.alert(err.response?.data?.error || '修改群名失败');
    }
  };

  const handleRemove = async (threadId: string) => {
    if (!window.confirm('从会话列表中移除这个会话？')) return;

    try {
      await threadApi.remove(threadId);
      removeThread(threadId);
    } catch (err: any) {
      window.alert(err.response?.data?.error || '移除会话失败');
    }
  };

  return (
    <div className="w-72 bg-white border-r border-gray-200/80 flex flex-col overflow-hidden">
      {/* Header */}
      <div className="px-5 py-4 border-b border-gray-200/80 flex items-center justify-between">
        <h2 className="font-bold text-gray-800 text-base">会话列表</h2>
        <span className="text-xs text-gray-400 bg-gray-100 px-2 py-0.5 rounded-full">
          {threads.length}
        </span>
      </div>

      {/* Thread list */}
      <div className="flex-1 overflow-y-auto custom-scrollbar" data-testid="thread-list">
        {threads.length === 0 && (
          <div className="p-8 text-sm text-gray-400 text-center">
            <div className="w-12 h-12 mx-auto mb-3 rounded-full bg-gray-100 flex items-center justify-center">
              <svg className="w-6 h-6 text-gray-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
              </svg>
            </div>
            暂无会话
          </div>
        )}
        {threads.map((thread) => {
          const isActive = currentThread?.id === thread.id;
          const displayName = thread.name || thread.members.map((m) => m.user.nickname || m.user.username).join(', ');
          const firstChar = displayName ? displayName.charAt(0).toUpperCase() : '#';
          const isGroup = thread.type !== 'DIRECT';

          return (
            <div
              key={thread.id}
              onClick={() => setCurrentThread(thread)}
              className={`w-full text-left px-4 py-3 transition-all duration-200 flex items-center gap-3 ${
                isActive
                  ? 'bg-blue-50 border-l-[3px] border-blue-500'
                  : 'border-l-[3px] border-transparent hover:bg-gray-50'
              }`}
              role="button"
              tabIndex={0}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  setCurrentThread(thread);
                }
              }}
            >
              {/* Avatar */}
              <div className={`w-11 h-11 rounded-xl flex items-center justify-center text-white text-sm font-bold shadow-sm flex-shrink-0 ${
                isGroup
                  ? 'bg-gradient-to-br from-blue-400 to-blue-600'
                  : getAvatarColor(displayName)
              }`}>
                {isGroup ? (
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                  </svg>
                ) : (
                  firstChar
                )}
              </div>

              {/* Info */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between">
                  <span className={`font-medium text-sm truncate ${isActive ? 'text-blue-700' : 'text-gray-800'}`}>
                    {displayName}
                  </span>
                  <span className="text-[10px] text-gray-400 flex-shrink-0 ml-2">
                    {thread.type === 'DIRECT' ? '私聊' : '群聊'}
                  </span>
                </div>
                <div className="text-xs text-gray-400 truncate mt-0.5">
                  {thread.members.length} 位成员
                </div>
              </div>

              {/* Active indicator */}
              {isActive && (
                <div className="w-2 h-2 rounded-full bg-blue-500 flex-shrink-0" />
              )}
              <div className="flex items-center gap-1 opacity-70">
                {isGroup && (
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      handleRename(thread.id, thread.name || displayName);
                    }}
                    className="px-2 py-1 text-[11px] text-gray-500 rounded hover:bg-gray-100 hover:text-gray-700"
                  >
                    改名
                  </button>
                )}
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    handleRemove(thread.id);
                  }}
                  className="px-2 py-1 text-[11px] text-red-500 rounded hover:bg-red-50"
                >
                  移除
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
