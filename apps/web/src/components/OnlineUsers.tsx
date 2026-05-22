import { useChatStore } from '../store/chatStore';
import { uniqueUsersById } from '../utils/users';

function getAvatarColor(name: string) {
  const gradients = [
    'bg-gradient-to-br from-[#ff5b5b] to-[#ff8e8e]',
    'bg-gradient-to-br from-[#ff9f2e] to-[#ffbe73]',
    'bg-gradient-to-br from-[#00b578] to-[#2cd299]',
    'bg-gradient-to-br from-[#00b2b2] to-[#33d9d9]',
    'bg-gradient-to-br from-[#3370ff] to-[#4e83ff]',
    'bg-gradient-to-br from-[#7e3ff2] to-[#9966ff]',
    'bg-gradient-to-br from-[#e03fc2] to-[#f582e0]',
    'bg-gradient-to-br from-[#f23f7e] to-[#ff7fa9]',
  ];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return gradients[Math.abs(hash) % gradients.length];
}

export default function OnlineUsers() {
  const onlineUsers = useChatStore((state) => state.onlineUsers);
  const users = useChatStore((state) => state.users);

  const allUsers = uniqueUsersById(users.length > 0 ? users : onlineUsers);

  const onlineCount = allUsers.filter((u) => u.status === 'ONLINE').length;

  return (
    <div className="w-64 bg-white border-l border-[#dee0e3]/80 flex flex-col overflow-hidden">
      {/* Header */}
      <div className="px-5 py-4 border-b border-[#dee0e3]/80">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-[#1f2329] text-sm">在线用户</h2>
          <span className="text-xs text-[#00b578] bg-[#e6f8f3] px-2.5 py-0.5 rounded-full font-semibold">
            {onlineCount} 在线
          </span>
        </div>
      </div>

      {/* User list */}
      <div className="flex-1 overflow-y-auto custom-scrollbar">
        {allUsers.length === 0 && (
          <div className="p-8 text-sm text-[#8f959e] text-center">
            <div className="w-12 h-12 mx-auto mb-3 rounded-full bg-[#f2f3f5] flex items-center justify-center">
              <svg className="w-6 h-6 text-[#8f959e]/60" fill="none" stroke="currentColor" viewBox="0 0 24 24">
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
              className="px-5 py-3 flex items-center gap-3 hover:bg-[#f2f3f5]/80 transition-premium cursor-default border-b border-gray-50"
            >
              {/* Avatar with status dot */}
              <div className="relative flex-shrink-0">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center text-white text-xs font-bold shadow-[0_2px_6px_rgba(0,0,0,0.05)] transition-transform hover:scale-105 duration-200 flex-shrink-0 ${
                    user.type === 'AGENT'
                      ? 'bg-gradient-to-br from-[#8f3ff2] to-[#b066ff]'
                      : getAvatarColor(name)
                  }`}
                >
                  {user.type === 'AGENT' ? '🤖' : name.charAt(0).toUpperCase()}
                </div>
                <span
                  className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white ${
                    isOnline ? 'bg-[#00b578]' : 'bg-[#c5c7ca]'
                  }`}
                />
              </div>

              {/* Info */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 justify-between">
                  <span className="text-xs text-[#1f2329] font-semibold truncate">
                    {name}
                  </span>
                  {user.type === 'AGENT' && (
                    <span className="text-[10px] bg-purple-50 text-purple-600 px-1.5 py-0.5 rounded font-semibold flex-shrink-0">
                      智能体
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-[#646a73] truncate mt-1">
                  {isOnline ? (
                    <span className="text-[#00b578] font-medium">在线</span>
                  ) : (
                    <span>离线</span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
