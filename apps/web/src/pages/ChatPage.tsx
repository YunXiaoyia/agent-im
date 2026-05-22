import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import { Artifact, ArtifactSummary, useChatStore } from '../store/chatStore';
import { authApi, threadApi, userApi, agentApi } from '../services/api';
import { connectSocket, disconnectSocket, joinThread, leaveThread } from '../services/socket';
import ThreadList from '../components/ThreadList';
import MessageList from '../components/MessageList';
import MessageInput from '../components/MessageInput';
import OnlineUsers from '../components/OnlineUsers';
import NewThreadModal from '../components/NewThreadModal';
import SettingsModal from '../components/SettingsModal';
import AgentSettingsModal from '../components/AgentSettingsModal';
import ArtifactPanel from '../components/ArtifactPanel';

export default function ChatPage() {
  const navigate = useNavigate();
  const { token, user, logout } = useAuthStore();
  const {
    currentThread,
    setThreads,
    setMessages,
    setCollaborations,
    setOnlineUsers,
    setUsers,
    setAgents,
  } = useChatStore();
  const [showNewThread, setShowNewThread] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showAgentSettings, setShowAgentSettings] = useState(false);
  const [selectedArtifact, setSelectedArtifact] = useState<ArtifactSummary | null>(null);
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
      const collaborationThreadId = currentThread.parentThreadId || currentThread.id;
      const collaborationDetailRequest =
        currentThread.parentThreadId && currentThread.collaborationId
          ? threadApi.collaborationWorkroom(currentThread.collaborationId)
          : Promise.resolve(null);
      Promise.all([
        threadApi.messages(currentThread.id),
        currentThread.parentThreadId ? Promise.resolve(null) : threadApi.collaborations(currentThread.id),
        collaborationDetailRequest,
      ]).then(([messagesRes, collaborationsRes, workroomRes]) => {
        setMessages(messagesRes.data.messages || []);
        if (collaborationsRes) {
          setCollaborations(collaborationThreadId, collaborationsRes.data.collaborations || []);
        }
        if (workroomRes?.data?.collaboration) {
          setCollaborations(collaborationThreadId, [workroomRes.data.collaboration]);
        }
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

  const handleArtifactUpdated = (artifact: Artifact) => {
    setSelectedArtifact(artifact);
    useChatStore.setState((state) => ({
      messages: state.messages.map((message) => {
        if (message.id !== artifact.messageId) {
          return message;
        }

        return {
          ...message,
          artifacts: message.artifacts.map((item) => (item.id === artifact.id ? artifact : item)),
        };
      }),
    }));
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-100">
        <div className="text-gray-500">加载中...</div>
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col bg-[#f5f6f7] overflow-hidden">
      <header className="bg-white/80 backdrop-blur-md border-b border-[#dee0e3]/80 px-6 py-3 flex items-center justify-between flex-shrink-0 z-20 shadow-[0_1px_4px_rgba(31,35,41,0.03)]">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-[#3370ff] to-[#4e83ff] flex items-center justify-center text-white shadow-[0_4px_10px_rgba(51,112,255,0.2)]">
            <svg className="w-5.5 h-5.5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M8.625 12a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H8.25m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H12m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 01-2.555-.337A5.972 5.972 0 015.41 20.97a5.969 5.969 0 01-.474-.065 4.48 4.48 0 00.978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25z" />
            </svg>
          </div>
          <div>
            <h1 className="text-sm font-bold text-[#1f2329] leading-tight">AgentHub IM</h1>
            <span className="text-[11px] text-[#646a73] font-medium block mt-0.5">
              {user?.nickname || user?.username}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setShowNewThread(true)}
            data-testid="new-thread-btn"
            className="px-3.5 py-2 bg-[#3370ff] text-white text-xs font-semibold rounded-lg hover:bg-[#4e83ff] active:bg-[#2559df] transition-all shadow-[0_2px_6px_rgba(51,112,255,0.15)] active:scale-95 flex items-center gap-1.5 cursor-pointer"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4.5v15m7.5-7.5h-15" />
            </svg>
            新建会话
          </button>
          <button
            onClick={() => setShowSettings(true)}
            className="px-3 py-2 text-[#646a73] text-xs font-medium hover:bg-gray-100 hover:text-[#1f2329] rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.324.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 011.37.49l1.296 2.247a1.125 1.125 0 01-.26 1.431l-1.003.827c-.293.24-.438.613-.431.992a6.759 6.759 0 010 .255c-.007.378.138.75.43.99l1.005.828c.424.35.534.954.26 1.43l-1.298 2.247a1.125 1.125 0 01-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.57 6.57 0 01-.22.128c-.331.183-.581.495-.644.869l-.213 1.28c-.09.543-.56.941-1.11.941h-2.594c-.55 0-1.02-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 01-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 01-1.369-.49l-1.297-2.247a1.125 1.125 0 01.26-1.431l1.004-.827c.292-.24.437-.613.43-.992a6.932 6.932 0 010-.255c.007-.378-.138-.75-.43-.99l-1.004-.828a1.125 1.125 0 01-.26-1.43l1.297-2.247a1.125 1.125 0 011.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.087.22-.128.332-.183.582-.495.644-.869l.214-1.281z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
            设置
          </button>
          <button
            onClick={() => setShowAgentSettings(true)}
            className="px-3 py-2 text-[#646a73] text-xs font-medium hover:bg-gray-100 hover:text-[#1f2329] rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456zM16.894 20.567L16.5 21.75l-.394-1.183a2.25 2.25 0 00-1.423-1.423L13.5 18.75l1.183-.394a2.25 2.25 0 001.423-1.423l.394-1.183.394 1.183a2.25 2.25 0 001.423 1.423l1.183.394-1.183.394a2.25 2.25 0 00-1.423 1.423z" />
            </svg>
            智能体
          </button>
          <button
            onClick={() => {
              logout();
              navigate('/login');
            }}
            className="px-3 py-2 text-[#646a73] text-xs font-medium hover:bg-red-50 hover:text-red-600 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15M12 9l-3 3m0 0l3 3m-3-3h12.75" />
            </svg>
            退出
          </button>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        <ThreadList />
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          <MessageList onOpenArtifact={setSelectedArtifact} />
          <MessageInput />
        </div>
        {selectedArtifact && (
          <ArtifactPanel
            artifact={selectedArtifact}
            onClose={() => setSelectedArtifact(null)}
            onUpdated={handleArtifactUpdated}
          />
        )}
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
