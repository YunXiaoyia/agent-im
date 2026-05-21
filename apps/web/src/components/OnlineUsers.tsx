import { useChatStore } from '../store/chatStore';

export default function OnlineUsers() {
  const onlineUsers = useChatStore((state) => state.onlineUsers);
  const users = useChatStore((state) => state.users);

  const allUsers = users.length > 0 ? users : onlineUsers;

  return (
    <div className="w-56 bg-gray-50 border-l border-gray-200 flex flex-col">
      <div className="p-4 border-b border-gray-200">
        <h2 className="font-semibold text-gray-800">在线用户</h2>
      </div>
      <div className="flex-1 overflow-y-auto">
        {allUsers.length === 0 && (
          <div className="p-4 text-sm text-gray-500 text-center">暂无用户</div>
        )}
        {allUsers.map((user) => (
          <div key={user.id} className="px-4 py-2 flex items-center gap-2">
            <span
              className={`w-2 h-2 rounded-full ${
                user.status === 'ONLINE' ? 'bg-green-500' : 'bg-gray-400'
              }`}
            />
            <span className="text-sm text-gray-700 truncate">
              {user.nickname || user.username}
            </span>
            {user.type === 'AGENT' && (
              <span className="text-xs bg-purple-100 text-purple-700 px-1.5 py-0.5 rounded">
                智能体
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
