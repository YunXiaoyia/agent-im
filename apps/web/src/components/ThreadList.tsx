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
    <div className="w-72 bg-white border-r border-[#dee0e3]/80 flex flex-col overflow-hidden">
      {/* Header */}
      <div className="px-5 py-4 border-b border-[#dee0e3]/80 flex items-center justify-between">
        <h2 className="font-bold text-[#1f2329] text-sm">会话列表</h2>
        <span className="text-xs text-[#646a73] bg-[#f2f3f5] px-2.5 py-0.5 rounded-full font-semibold">
          {threads.length}
        </span>
      </div>

      {/* Thread list */}
      <div className="flex-1 overflow-y-auto custom-scrollbar" data-testid="thread-list">
        {threads.length === 0 && (
          <div className="p-8 text-sm text-[#8f959e] text-center">
            <div className="w-12 h-12 mx-auto mb-3 rounded-full bg-[#f2f3f5] flex items-center justify-center">
              <svg className="w-6 h-6 text-[#8f959e]/60" fill="none" stroke="currentColor" viewBox="0 0 24 24">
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
            <button
              key={thread.id}
              onClick={() => setCurrentThread(thread)}
              className={`w-full text-left px-5 py-3.5 transition-premium flex items-center gap-3 relative group border-b border-gray-100 outline-none ${
                isActive
                  ? 'bg-[#e8f3ff] border-l-[3px] border-[#3370ff]'
                  : 'border-l-[3px] border-transparent hover:bg-[#f2f3f5]/80'
              }`}
            >
              {/* Avatar */}
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-white text-xs font-bold shadow-[0_2px_6px_rgba(0,0,0,0.05)] flex-shrink-0 transition-transform group-hover:scale-105 duration-200 ${
                isGroup
                  ? 'bg-gradient-to-tr from-[#3370ff] to-[#4e83ff]'
                  : getAvatarColor(displayName)
              }`}>
                {isGroup ? (
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                  </svg>
                ) : (
                  firstChar
                )}
              </div>

              {/* Info */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between">
                  <span className={`font-semibold text-xs truncate ${isActive ? 'text-[#3370ff]' : 'text-[#1f2329]'}`}>
                    {displayName}
                  </span>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded font-semibold flex-shrink-0 ml-2 ${
                    thread.type === 'DIRECT' 
                      ? 'bg-blue-50 text-[#3370ff]' 
                      : 'bg-purple-50 text-purple-600'
                  }`}>
                    {thread.type === 'DIRECT' ? '私聊' : '群聊'}
                  </span>
                </div>
                <div className="text-[11px] text-[#646a73] truncate mt-1">
                  {thread.members.length} 位成员
                </div>
              </div>

              {/* Quick actions overlay - elegant slide in on hover */}
              <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity bg-gradient-to-l from-white pl-4 py-1 pr-1 group-hover:from-[#f2f3f5] group-hover:from-80% active:bg-transparent rounded-lg">
                {isGroup && (
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      handleRename(thread.id, thread.name || displayName);
                    }}
                    className="px-2 py-1 text-[10px] font-semibold text-[#646a73] rounded hover:bg-[#dee0e3] hover:text-[#1f2329] transition-colors cursor-pointer"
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
                  className="px-2 py-1 text-[10px] font-semibold text-red-500 rounded hover:bg-red-50 transition-colors cursor-pointer"
                >
                  移除
                </button>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
