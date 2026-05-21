import { useEffect, useRef } from 'react';
import { useChatStore } from '../store/chatStore';

function formatTime(iso: string) {
  const d = new Date(iso);
  return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
}

function renderContent(content: string) {
  // Simple markdown-like rendering
  const lines = content.split('\n');
  return lines.map((line, idx) => {
    if (line.startsWith('```')) {
      return <div key={idx} className="text-gray-400 text-xs">{line}</div>;
    }
    if (line.startsWith('# ')) {
      return <h3 key={idx} className="font-bold text-lg mt-2">{line.slice(2)}</h3>;
    }
    if (line.startsWith('## ')) {
      return <h4 key={idx} className="font-bold text-base mt-2">{line.slice(3)}</h4>;
    }
    if (line.startsWith('- ')) {
      return <li key={idx} className="ml-4 list-disc">{line.slice(2)}</li>;
    }
    if (line.startsWith('> ')) {
      return <blockquote key={idx} className="border-l-4 border-gray-300 pl-3 text-gray-600 italic">{line.slice(2)}</blockquote>;
    }
    // Inline code
    const parts = line.split(/(`[^`]+`)/g);
    return (
      <p key={idx} className="mb-1">
        {parts.map((part, pidx) => {
          if (part.startsWith('`') && part.endsWith('`')) {
            return <code key={pidx} className="bg-gray-100 px-1 rounded text-sm font-mono">{part.slice(1, -1)}</code>;
          }
          return <span key={pidx}>{part}</span>;
        })}
      </p>
    );
  });
}

export default function MessageList() {
  const messages = useChatStore((state) => state.messages);
  const streamChunks = useChatStore((state) => state.streamChunks);
  const currentThread = useChatStore((state) => state.currentThread);
  const typingAgents = useChatStore((state) => state.typingAgents);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamChunks]);

  if (!currentThread) {
    return (
      <div className="flex-1 flex items-center justify-center bg-white">
        <div className="text-gray-400">请选择一个会话</div>
      </div>
    );
  }

  const currentTyping = typingAgents[currentThread.id] || [];

  return (
    <div className="flex-1 flex flex-col bg-white">
      <div className="p-4 border-b border-gray-200 flex items-center justify-between">
        <div>
          <h2 className="font-semibold text-gray-800">
            {currentThread.name || currentThread.members.map((m) => m.user.nickname || m.user.username).join(', ')}
          </h2>
          <div className="text-xs text-gray-500">
            {currentThread.type === 'DIRECT' ? '私聊' : '群聊'} · {currentThread.members.length} 人
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4" data-testid="message-list">
        {messages.map((msg) => {
          const isHuman = msg.sender.type === 'HUMAN';
          const isAgent = msg.sender.type === 'AGENT';
          const streamContent = streamChunks[msg.id];
          const displayContent = streamContent || msg.content;

          return (
            <div
              key={msg.id}
              className={`flex ${isHuman ? 'justify-end' : 'justify-start'}`}
              data-testid={isAgent ? 'agent-message' : isHuman ? 'human-message' : undefined}
            >
              <div
                className={`max-w-[70%] px-4 py-2 rounded-lg ${
                  isHuman
                    ? 'bg-blue-600 text-white'
                    : isAgent
                    ? 'bg-purple-50 text-gray-800 border border-purple-100'
                    : 'bg-gray-100 text-gray-800'
                }`}
              >
                <div className="text-xs opacity-75 mb-1 flex items-center gap-2">
                  <span>{msg.sender.nickname || msg.sender.username}</span>
                  {isAgent && (
                    <span className="bg-purple-200 text-purple-800 px-1 rounded text-[10px]">智能体</span>
                  )}
                  <span>{formatTime(msg.createdAt)}</span>
                </div>
                <div className="text-sm whitespace-pre-wrap">
                  {renderContent(displayContent)}
                </div>
              </div>
            </div>
          );
        })}

        {currentTyping.length > 0 && (
          <div className="flex justify-start">
            <div className="bg-gray-50 px-4 py-2 rounded-lg border border-gray-200">
              <div className="text-xs text-gray-500 mb-1">
                {currentTyping.map((t) => t.agentName).join(', ')} 正在输入...
              </div>
              <div className="flex gap-1">
                <span className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                <span className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                <span className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
              </div>
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>
    </div>
  );
}
