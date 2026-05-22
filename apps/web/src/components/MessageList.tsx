import { useEffect, useRef, memo } from 'react';
import { ArtifactSummary, useChatStore } from '../store/chatStore';

function formatTime(iso: string) {
  const d = new Date(iso);
  return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
}

function formatDateDivider(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  const isYesterday = new Date(now.getTime() - 86400000).toDateString() === d.toDateString();

  if (isToday) return '今天';
  if (isYesterday) return '昨天';
  return `${d.getFullYear()}-${(d.getMonth() + 1).toString().padStart(2, '0')}-${d.getDate().toString().padStart(2, '0')}`;
}

function getAvatarColor(name: string) {
  const colors = [
    'bg-red-500',
    'bg-orange-500',
    'bg-amber-500',
    'bg-green-500',
    'bg-emerald-500',
    'bg-teal-500',
    'bg-cyan-500',
    'bg-sky-500',
    'bg-blue-500',
    'bg-indigo-500',
    'bg-violet-500',
    'bg-purple-500',
    'bg-fuchsia-500',
    'bg-pink-500',
    'bg-rose-500',
  ];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return colors[Math.abs(hash) % colors.length];
}

const Avatar = memo(function Avatar({ name, isAgent }: { name: string; isAgent: boolean }) {
  const initial = name ? name.charAt(0).toUpperCase() : '?';
  if (isAgent) {
    return (
      <div className="w-9 h-9 rounded-full bg-gradient-to-br from-purple-500 to-indigo-600 flex items-center justify-center text-white text-sm font-bold shadow-sm flex-shrink-0">
        🤖
      </div>
    );
  }
  return (
    <div
      className={`w-9 h-9 rounded-full ${getAvatarColor(name)} flex items-center justify-center text-white text-sm font-bold shadow-sm flex-shrink-0`}
    >
      {initial}
    </div>
  );
});

function renderContent(content: string) {
  const lines = content.split('\n');
  return lines.map((line, idx) => {
    if (line.startsWith('```')) {
      return (
        <div key={idx} className="text-gray-400 text-xs">
          {line}
        </div>
      );
    }
    if (line.startsWith('# ')) {
      return (
        <h3 key={idx} className="font-bold text-lg mt-2">
          {line.slice(2)}
        </h3>
      );
    }
    if (line.startsWith('## ')) {
      return (
        <h4 key={idx} className="font-bold text-base mt-2">
          {line.slice(3)}
        </h4>
      );
    }
    if (line.startsWith('- ')) {
      return (
        <li key={idx} className="ml-4 list-disc">
          {line.slice(2)}
        </li>
      );
    }
    if (line.startsWith('> ')) {
      return (
        <blockquote key={idx} className="border-l-4 border-gray-300 pl-3 text-gray-600 italic">
          {line.slice(2)}
        </blockquote>
      );
    }
    const parts = line.split(/(`[^`]+`)/g);
    return (
      <p key={idx} className="mb-1 leading-relaxed">
        {parts.map((part, pidx) => {
          if (part.startsWith('`') && part.endsWith('`')) {
            return (
              <code key={pidx} className="bg-black/10 px-1.5 py-0.5 rounded text-sm font-mono">
                {part.slice(1, -1)}
              </code>
            );
          }
          return <span key={pidx}>{part}</span>;
        })}
      </p>
    );
  });
}

function artifactIcon(kind: ArtifactSummary['kind']) {
  switch (kind) {
    case 'WEB':
      return '⌁';
    case 'DOCUMENT':
      return '¶';
    case 'CODE':
      return '</>';
    default:
      return '□';
  }
}

function artifactLabel(kind: ArtifactSummary['kind']) {
  switch (kind) {
    case 'WEB':
      return '网页';
    case 'DOCUMENT':
      return '文档';
    case 'CODE':
      return '代码';
    default:
      return '产物';
  }
}

export default function MessageList({ onOpenArtifact }: { onOpenArtifact?: (artifact: ArtifactSummary) => void }) {
  const messages = useChatStore((state) => state.messages);
  const streamChunks = useChatStore((state) => state.streamChunks);
  const currentThread = useChatStore((state) => state.currentThread);
  const typingAgents = useChatStore((state) => state.typingAgents);
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamChunks]);

  if (!currentThread) {
    return (
      <div className="flex-1 flex items-center justify-center bg-[#f5f5f5]">
        <div className="text-center">
          <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-gray-200 flex items-center justify-center">
            <svg className="w-8 h-8 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
            </svg>
          </div>
          <div className="text-gray-400 text-sm">请选择一个会话开始聊天</div>
        </div>
      </div>
    );
  }

  const currentTyping = typingAgents[currentThread.id] || [];

  // Group messages for date dividers
  const messageGroups: { date: string; messages: typeof messages }[] = [];
  messages.forEach((msg) => {
    const dateKey = formatDateDivider(msg.createdAt);
    const lastGroup = messageGroups[messageGroups.length - 1];
    if (lastGroup && lastGroup.date === dateKey) {
      lastGroup.messages.push(msg);
    } else {
      messageGroups.push({ date: dateKey, messages: [msg] });
    }
  });

  return (
    <div className="flex-1 flex flex-col bg-[#f5f5f5] min-h-0">
      {/* Header */}
      <div className="px-5 py-3 bg-white/80 backdrop-blur-sm border-b border-gray-200/80 flex items-center justify-between flex-shrink-0 z-10">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-blue-400 to-blue-600 flex items-center justify-center text-white text-xs font-bold">
            {currentThread.name ? currentThread.name.charAt(0) : '#'}
          </div>
          <div>
            <h2 className="font-semibold text-gray-800 text-sm">
              {currentThread.name || currentThread.members.map((m) => m.user.nickname || m.user.username).join(', ')}
            </h2>
            <div className="text-xs text-gray-400">
              {currentThread.type === 'DIRECT' ? '私聊' : '群聊'} · {currentThread.members.length} 人
            </div>
          </div>
        </div>
      </div>

      {/* Messages */}
      <div ref={scrollContainerRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-2 custom-scrollbar" data-testid="message-list">
        {messageGroups.map((group) => (
          <div key={group.date}>
            {/* Date divider */}
            <div className="flex justify-center my-4">
              <span className="px-3 py-1 bg-gray-200/70 text-gray-500 text-xs rounded-full">
                {group.date}
              </span>
            </div>

            {group.messages.map((msg) => {
              const isHuman = msg.sender.type === 'HUMAN';
              const isAgent = msg.sender.type === 'AGENT';
              const streamContent = streamChunks[msg.id];
              const displayContent = streamContent || msg.content;

              return (
                <div
                  key={msg.id}
                  className={`flex ${isHuman ? 'justify-end' : 'justify-start'} mb-4`}
                  data-testid={isAgent ? 'agent-message' : isHuman ? 'human-message' : undefined}
                >
                  {!isHuman && (
                    <div className="mr-2.5 mt-1">
                      <Avatar name={msg.sender.nickname || msg.sender.username} isAgent={isAgent} />
                    </div>
                  )}

                  <div className={`max-w-[65%] ${isHuman ? 'items-end' : 'items-start'} flex flex-col`}>
                    {/* Sender name */}
                    {!isHuman && (
                      <span className="text-xs text-gray-400 mb-1 ml-1">
                        {msg.sender.nickname || msg.sender.username}
                        {isAgent && (
                          <span className="ml-1.5 text-[10px] bg-purple-100 text-purple-600 px-1.5 py-0.5 rounded-full font-medium">
                            智能体
                          </span>
                        )}
                      </span>
                    )}

                    {/* Bubble */}
                    <div
                      className={`relative px-4 py-2.5 rounded-2xl text-sm leading-relaxed shadow-sm ${
                        isHuman
                          ? 'bg-[#95ec69] text-gray-900 rounded-br-md'
                          : isAgent
                          ? 'bg-white text-gray-800 border border-purple-100/60 rounded-bl-md'
                          : 'bg-white text-gray-800 border border-gray-100 rounded-bl-md'
                      }`}
                    >
                      <div className="whitespace-pre-wrap break-words">{renderContent(displayContent)}</div>
                      {msg.artifacts && msg.artifacts.length > 0 && (
                        <div className="mt-3 pt-3 border-t border-gray-200/80 space-y-2">
                          {msg.artifacts.map((artifact) => (
                            <button
                              key={artifact.id}
                              type="button"
                              onClick={() => onOpenArtifact?.(artifact)}
                              className="w-full text-left flex items-center gap-3 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 hover:border-blue-300 hover:bg-blue-50 transition-colors"
                            >
                              <span className="w-9 h-9 rounded-md bg-white border border-gray-200 flex items-center justify-center text-xs font-semibold text-blue-700 flex-shrink-0">
                                {artifactIcon(artifact.kind)}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm font-medium text-gray-900 truncate">{artifact.title}</span>
                                <span className="block text-xs text-gray-500">
                                  {artifactLabel(artifact.kind)} · v{artifact.latestVersion.version} · {artifact.versionCount} 个版本
                                </span>
                              </span>
                              <span className="text-xs text-blue-700 font-medium">打开</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Time */}
                    <span className={`text-[11px] text-gray-400 mt-1 ${isHuman ? 'mr-1' : 'ml-1'}`}>
                      {formatTime(msg.createdAt)}
                    </span>
                  </div>

                  {isHuman && (
                    <div className="ml-2.5 mt-1">
                      <Avatar name={msg.sender.nickname || msg.sender.username} isAgent={false} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}

        {/* Typing indicator */}
        {currentTyping.length > 0 && (
          <div className="flex justify-start mb-4">
            <div className="mr-2.5 mt-1">
              <Avatar name={currentTyping[0]?.agentName || 'Agent'} isAgent={true} />
            </div>
            <div className="bg-white px-4 py-3 rounded-2xl rounded-bl-md border border-gray-100 shadow-sm">
              <div className="text-xs text-gray-400 mb-1.5">
                {currentTyping.map((t) => t.agentName).join(', ')} 正在输入
              </div>
              <div className="flex gap-1.5 items-center h-4">
                <span
                  className="w-2 h-2 bg-gray-400 rounded-full animate-bounce"
                  style={{ animationDelay: '0ms' }}
                />
                <span
                  className="w-2 h-2 bg-gray-400 rounded-full animate-bounce"
                  style={{ animationDelay: '150ms' }}
                />
                <span
                  className="w-2 h-2 bg-gray-400 rounded-full animate-bounce"
                  style={{ animationDelay: '300ms' }}
                />
              </div>
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>
    </div>
  );
}
