import { useChatStore } from '../store/chatStore';
import { uniqueUsersById } from '../utils/users';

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

export default function OnlineUsers() {
  const onlineUsers = useChatStore((state) => state.onlineUsers);
  const users = useChatStore((state) => state.users);

  const allUsers = uniqueUsersById(users.length > 0 ? users : onlineUsers);

  const onlineCount = allUsers.filter((u) => u.status === 'ONLINE').length;

  return (
    <div className="w-64 bg-white border-l border-gray-200/80 flex flex-col overflow-hidden">
      {/* Header */}
      <div className="px-5 py-4 border-b border-gray-200/80">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-gray-800 text-base">在线用户</h2>
          <span className="text-xs text-green-600 bg-green-50 px-2 py-0.5 rounded-full font-medium">
            {onlineCount} 在线
          </span>
        </div>
      </div>

      {/* User list */}
      <div className="flex-1 overflow-y-auto custom-scrollbar">
        {allUsers.length === 0 && (
          <div className="p-8 text-sm text-gray-400 text-center">
            <div className="w-12 h-12 mx-auto mb-3 rounded-full bg-gray-100 flex items-center justify-center">
              <svg className="w-6 h-6 text-gray-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
              </svg>
            </div>
            暂无用户
          </div>
        )}

        {allUsers.map((user) => {
          const isOnline = user.status === 'ONLINE';
          const name = user.nickname || user.username;

          return (
            <div
              key={user.id}
              className="px-4 py-2.5 flex items-center gap-3 hover:bg-gray-50 transition-colors cursor-default"
            >
              {/* Avatar with status dot */}
              <div className="relative flex-shrink-0">
                <div
                  className={`w-9 h-9 rounded-full flex items-center justify-center text-white text-xs font-bold shadow-sm ${
                    user.type === 'AGENT'
                      ? 'bg-gradient-to-br from-purple-500 to-indigo-600'
                      : getAvatarColor(name)
                  }`}
                >
                  {user.type === 'AGENT' ? '🤖' : name.charAt(0).toUpperCase()}
                </div>
                <span
                  className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white ${
                    isOnline ? 'bg-green-500' : 'bg-gray-300'
                  }`}
                />
              </div>

              {/* Info */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm text-gray-700 font-medium truncate">
                    {name}
                  </span>
                  {user.type === 'AGENT' && (
                    <span className="text-[10px] bg-purple-100 text-purple-600 px-1.5 py-0.5 rounded-full font-medium flex-shrink-0">
                      智能体
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-gray-400 truncate">
                  {isOnline ? '在线' : '离线'}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
