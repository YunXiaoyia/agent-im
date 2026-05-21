import { useChatStore } from '../store/chatStore';

export default function ThreadList() {
  const threads = useChatStore((state) => state.threads);
  const currentThread = useChatStore((state) => state.currentThread);
  const setCurrentThread = useChatStore((state) => state.setCurrentThread);

  return (
    <div className="w-64 bg-gray-50 border-r border-gray-200 flex flex-col">
      <div className="p-4 border-b border-gray-200">
        <h2 className="font-semibold text-gray-800">会话列表</h2>
      </div>
      <div className="flex-1 overflow-y-auto" data-testid="thread-list">
        {threads.length === 0 && (
          <div className="p-4 text-sm text-gray-500 text-center">暂无会话</div>
        )}
        {threads.map((thread) => {
          const isActive = currentThread?.id === thread.id;
          const displayName = thread.name || thread.members.map((m) => m.user.nickname || m.user.username).join(', ');
          return (
            <button
              key={thread.id}
              onClick={() => setCurrentThread(thread)}
              className={`w-full text-left px-4 py-3 hover:bg-gray-100 transition-colors ${
                isActive ? 'bg-blue-50 border-l-4 border-blue-500' : 'border-l-4 border-transparent'
              }`}
            >
              <div className="font-medium text-sm text-gray-800 truncate">{displayName}</div>
              <div className="text-xs text-gray-500 truncate">{thread.type === 'DIRECT' ? '私聊' : '群聊'}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
