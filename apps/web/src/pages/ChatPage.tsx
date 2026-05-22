import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import { useChatStore } from '../store/chatStore';
import { authApi, threadApi, userApi, agentApi } from '../services/api';
import { connectSocket, disconnectSocket, joinThread, leaveThread } from '../services/socket';
import ThreadList from '../components/ThreadList';
import MessageList from '../components/MessageList';
import MessageInput from '../components/MessageInput';
import OnlineUsers from '../components/OnlineUsers';
import NewThreadModal from '../components/NewThreadModal';
import SettingsModal from '../components/SettingsModal';
import AgentSettingsModal from '../components/AgentSettingsModal';

export default function ChatPage() {
  const navigate = useNavigate();
  const { token, user, logout } = useAuthStore();
  const {
    currentThread,
    setThreads,
    setMessages,
    setOnlineUsers,
    setUsers,
    setAgents,
  } = useChatStore();
  const [showNewThread, setShowNewThread] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showAgentSettings, setShowAgentSettings] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) {
      navigate('/login');
      return;
    }

    const init = async () => {
      try {
        const [meRes, threadsRes, usersRes, onlineRes, agentsRes] = await Promise.all([
          authApi.me(),
          threadApi.list(),
          userApi.list(),
          userApi.online(),
          agentApi.list(),
        ]);
        useAuthStore.setState({ user: meRes.data.user });
        setThreads(threadsRes.data.threads || []);
        setUsers(usersRes.data.users || []);
        setOnlineUsers(onlineRes.data.users || []);
        setAgents(agentsRes.data.agents || []);
        connectSocket();
      } catch (err) {
        console.error('Init error', err);
        logout();
        navigate('/login');
      } finally {
        setLoading(false);
      }
    };

    init();

    return () => {
      disconnectSocket();
    };
  }, [token, navigate, logout, setThreads, setUsers, setOnlineUsers, setAgents]);

  useEffect(() => {
    if (currentThread) {
      joinThread(currentThread.id);
      threadApi.messages(currentThread.id).then((res) => {
        setMessages(res.data.messages || []);
      });
    }
    return () => {
      if (currentThread) {
        leaveThread(currentThread.id);
      }
    };
  }, [currentThread?.id]);

  const handleRefresh = async () => {
    const res = await threadApi.list();
    setThreads(res.data.threads || []);
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-100">
        <div className="text-gray-500">加载中...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-gray-100">
      <header className="bg-white border-b border-gray-200 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <h1 className="text-lg font-bold text-gray-800">AgentHub IM</h1>
          <span className="text-xs text-gray-500">
            {user?.nickname || user?.username}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowNewThread(true)}
            data-testid="new-thread-btn"
            className="px-3 py-1.5 bg-blue-600 text-white text-sm rounded-md hover:bg-blue-700 transition-colors"
          >
            新建会话
          </button>
          <button
            onClick={() => setShowSettings(true)}
            className="px-3 py-1.5 text-gray-600 text-sm hover:bg-gray-100 rounded-md transition-colors"
          >
            设置
          </button>
          <button
            onClick={() => setShowAgentSettings(true)}
            className="px-3 py-1.5 text-gray-600 text-sm hover:bg-gray-100 rounded-md transition-colors"
          >
            智能体
          </button>
          <button
            onClick={() => {
              logout();
              navigate('/login');
            }}
            className="px-3 py-1.5 text-gray-600 text-sm hover:bg-gray-100 rounded-md transition-colors"
          >
            退出
          </button>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        <ThreadList />
        <div className="flex-1 flex flex-col min-w-0">
          <MessageList />
          <MessageInput />
        </div>
        <OnlineUsers />
      </div>

      {showNewThread && (
        <NewThreadModal
          onClose={() => setShowNewThread(false)}
          onCreated={handleRefresh}
        />
      )}
      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}
      {showAgentSettings && <AgentSettingsModal onClose={() => setShowAgentSettings(false)} />}
    </div>
  );
}
