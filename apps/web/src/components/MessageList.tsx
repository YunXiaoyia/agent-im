import { useEffect, useMemo, useRef, useState, memo } from 'react';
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
  const threads = useChatStore((state) => state.threads);
  const setCurrentThread = useChatStore((state) => state.setCurrentThread);
  const typingAgents = useChatStore((state) => state.typingAgents);
  const agents = useChatStore((state) => state.agents);
  const collaborationsByThread = useChatStore((state) => state.collaborations);
  const [showWorkLog, setShowWorkLog] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamChunks]);

  const currentTyping = currentThread ? typingAgents[currentThread.id] || [] : [];
  const parentThreadId = currentThread?.parentThreadId || null;
  const isWorkroom = currentThread?.type === 'WORKROOM';
  const collaborationThreadId = parentThreadId || currentThread?.id || '';
  const currentCollaborations = collaborationsByThread[collaborationThreadId] || [];
  const currentWorkroomRun = isWorkroom
    ? currentCollaborations.find((run) => run.workroomThreadId === currentThread?.id || run.id === currentThread?.collaborationId)
    : null;
  const pmMember = currentThread?.members.find((member) => {
    const agent = agents.find((item) => item.id === member.userId);
    return agent?.config?.role === 'PM';
  }) || null;
  const visibleMessages = useMemo(() => {
    if (showWorkLog || !pmMember) {
      return messages;
    }

    return messages.filter((message) => {
      if (message.sender.type !== 'AGENT') {
        return true;
      }
      return message.senderId === pmMember.userId;
    });
  }, [messages, pmMember?.userId, showWorkLog, isWorkroom]);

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
  const hiddenWorkLogCount = Math.max(0, messages.length - visibleMessages.length);
  const openWorkroom = (workroomThreadId: string | null) => {
    if (!workroomThreadId) {
      return;
    }
    const thread = threads.find((item) => item.id === workroomThreadId);
    if (thread) {
      setCurrentThread(thread);
    }
  };
  const backToMainThread = () => {
    if (!parentThreadId) {
      return;
    }
    const thread = threads.find((item) => item.id === parentThreadId);
    if (thread) {
      setCurrentThread(thread);
    }
  };

  // Group messages for date dividers
  const messageGroups: { date: string; messages: typeof messages }[] = [];
  visibleMessages.forEach((msg) => {
    const dateKey = formatDateDivider(msg.createdAt);
    const lastGroup = messageGroups[messageGroups.length - 1];
    if (lastGroup && lastGroup.date === dateKey) {
      lastGroup.messages.push(msg);
    } else {
      messageGroups.push({ date: dateKey, messages: [msg] });
    }
  });

  return (
    <div className="flex-1 flex flex-col bg-[#f5f6f7] min-h-0 relative">
      {/* Header */}
      <div className="px-6 py-3.5 bg-white/85 backdrop-blur-md border-b border-[#dee0e3]/80 flex items-center justify-between flex-shrink-0 z-10 shadow-[0_1px_4px_rgba(31,35,41,0.02)]">
        <div className="max-w-4xl mx-auto w-full flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8.5 h-8.5 rounded-xl bg-gradient-to-tr from-[#3370ff] to-[#4e83ff] flex items-center justify-center text-white text-xs font-bold shadow-[0_2px_6px_rgba(51,112,255,0.15)]">
              {currentThread.name ? currentThread.name.charAt(0) : '#'}
            </div>
            <div>
              <h2 className="font-bold text-[#1f2329] text-xs">
                {currentThread.name || currentThread.members.map((m) => m.user.nickname || m.user.username).join(', ')}
              </h2>
              <div className="text-[10px] text-[#646a73] font-medium mt-0.5">
              {isWorkroom ? 'PM 工作室' : pmMember ? 'PM 主线程' : currentThread.type === 'DIRECT' ? '私聊' : '群聊'} · {currentThread.members.length} 人
              </div>
            </div>
          </div>
          {isWorkroom && parentThreadId ? (
            <button
              type="button"
              onClick={backToMainThread}
              className="text-[11px] font-semibold text-[#3370ff] border border-[#3370ff]/20 bg-[#e8f3ff]/60 hover:bg-[#e8f3ff] rounded-lg px-3 py-1.5 transition-colors"
            >
              返回 PM 主线程
            </button>
          ) : pmMember && (
            <button
              type="button"
              onClick={() => setShowWorkLog((value) => !value)}
              className="text-[11px] font-semibold text-[#3370ff] border border-[#3370ff]/20 bg-[#e8f3ff]/60 hover:bg-[#e8f3ff] rounded-lg px-3 py-1.5 transition-colors"
            >
              {showWorkLog ? '收起工作记录' : `查看工作记录${hiddenWorkLogCount > 0 ? ` · ${hiddenWorkLogCount}` : ''}`}
            </button>
          )}
        </div>
      </div>

      {isWorkroom && currentWorkroomRun && (
        <div className="px-6 py-2 bg-white/60 border-b border-[#dee0e3]/60 flex-shrink-0">
          <div className="max-w-4xl mx-auto w-full flex flex-col gap-1 text-[11px] text-[#646a73]">
            <div className="flex items-center justify-between gap-3">
              <span className="truncate">
                run {currentWorkroomRun.id} · 主线程 {currentWorkroomRun.threadId}
              </span>
              <span className="flex-shrink-0">
                {currentWorkroomRun.state} · {currentWorkroomRun.participants.length} 个子任务
              </span>
            </div>
            {currentWorkroomRun.workspace && (
              <div className="flex items-center justify-between gap-3 text-[#3370ff]">
                <span className="truncate">workspace {currentWorkroomRun.workspace.relativePath}</span>
                <span className="flex-shrink-0">
                  {currentWorkroomRun.workspace.files.length} 文件 · {currentWorkroomRun.workspace.executions.length} 执行
                </span>
              </div>
            )}
            {currentWorkroomRun.loopState && (
              <div className="flex items-center justify-between gap-3 text-[#1f2329]">
                <span className="truncate">
                  PM 循环 {currentWorkroomRun.loopState.status} · #{currentWorkroomRun.loopState.iteration}/{currentWorkroomRun.loopState.maxIterations}
                  {currentWorkroomRun.loopState.terminationReason ? ` · ${currentWorkroomRun.loopState.terminationReason}` : ''}
                </span>
                <span className="flex-shrink-0">
                  无进展 {currentWorkroomRun.loopState.noProgressCount}/{currentWorkroomRun.loopState.noProgressLimit}
                </span>
              </div>
            )}
            {currentWorkroomRun.finalReport && (
              <div className="flex items-center justify-between gap-3 text-[#646a73]">
                <span className="truncate">final report · 部署 {currentWorkroomRun.finalReport.deploymentStatus}</span>
                <span className="flex-shrink-0">
                  风险 {currentWorkroomRun.finalReport.unresolvedRisks.length} · 失败 {currentWorkroomRun.finalReport.failedItems.length}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {!isWorkroom && pmMember && (
        <div className="px-6 py-2 bg-white/60 border-b border-[#dee0e3]/60 flex-shrink-0">
          <div className="max-w-4xl mx-auto w-full flex items-center justify-between gap-3 text-[11px] text-[#646a73]">
            <span className="truncate">
              {pmMember.user.nickname || pmMember.user.username} · 默认 PM 主线程
            </span>
            <span className="flex-shrink-0">
              {currentCollaborations.length > 0
                ? `协作 ${currentCollaborations[0].state} · ${currentCollaborations[0].participants.length} 个子任务`
                : '暂无协作 run'}
            </span>
          </div>
        </div>
      )}

      {!isWorkroom && showWorkLog && currentCollaborations.length > 0 && (
        <div className="px-6 py-3 bg-[#f8fbff] border-b border-[#dee0e3]/60 flex-shrink-0">
          <div className="max-w-4xl mx-auto w-full grid gap-2">
            {currentCollaborations.slice(0, 3).map((run) => (
              <div key={run.id} className="border border-[#dee0e3]/80 bg-white rounded-lg px-3 py-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#1f2329] truncate">{run.question}</div>
                    <div className="text-[10px] text-[#646a73] mt-1 truncate">
                      {run.participants.map((participant) => `${participant.targetUser.nickname || participant.targetUser.username}:${participant.state}`).join(' · ')}
                    </div>
                    {run.loopState && (
                      <div className="text-[10px] text-[#3370ff] mt-1 truncate">
                        PM 循环 {run.loopState.status} · #{run.loopState.iteration}/{run.loopState.maxIterations}
                        {run.finalReport ? ` · final report · 部署 ${run.finalReport.deploymentStatus}` : ''}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <span className="text-[10px] font-bold text-[#3370ff] bg-[#e8f3ff] rounded px-2 py-1">
                      {run.state}
                    </span>
                    <button
                      type="button"
                      onClick={() => openWorkroom(run.workroomThreadId)}
                      disabled={!run.workroomThreadId}
                      className="text-[10px] font-bold text-white bg-[#3370ff] rounded px-2 py-1 disabled:bg-[#c5c7ca]"
                    >
                      进入工作室
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Messages */}
      <div ref={scrollContainerRef} className="flex-1 overflow-y-auto px-6 py-5 custom-scrollbar" data-testid="message-list">
        <div className="max-w-4xl mx-auto w-full space-y-4">
        {messageGroups.map((group) => (
          <div key={group.date} className="space-y-4">
            {/* Date divider */}
            <div className="flex justify-center my-6">
              <span className="px-3.5 py-1 bg-[#dee0e3]/60 text-[#646a73] text-[10px] font-semibold rounded-full tracking-wide">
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
                  className={`flex ${isHuman ? 'justify-end' : 'justify-start'} mb-5 group/msg`}
                  data-testid={isAgent ? 'agent-message' : isHuman ? 'human-message' : undefined}
                >
                  {!isHuman && (
                    <div className="mr-3 mt-1.5 transition-transform group-hover/msg:scale-105 duration-200">
                      <Avatar name={msg.sender.nickname || msg.sender.username} isAgent={isAgent} />
                    </div>
                  )}

                  <div className={`max-w-[68%] ${isHuman ? 'items-end' : 'items-start'} flex flex-col`}>
                    {/* Sender name */}
                    {!isHuman && (
                      <span className="text-[11px] font-semibold text-[#646a73] mb-1.5 ml-1 flex items-center gap-1.5">
                        {msg.sender.nickname || msg.sender.username}
                        {isAgent && (
                          <span className="text-[9px] bg-purple-50 text-[#7f3eff] border border-[#7f3eff]/20 px-1.5 py-0.5 rounded-full font-bold">
                            智能体
                          </span>
                        )}
                      </span>
                    )}

                    {/* Bubble */}
                    <div
                      className={`relative px-4 py-3 rounded-2xl text-xs leading-relaxed transition-premium ${
                        isHuman
                          ? 'bg-[#3370ff] text-white rounded-br-sm shadow-[0_2px_8px_rgba(51,112,255,0.12)]'
                          : isAgent
                          ? 'bg-[#f9f5ff] text-[#1f2329] border border-purple-200/50 rounded-bl-sm shadow-[0_2px_8px_rgba(127,62,255,0.03)]'
                          : 'bg-white text-[#1f2329] border border-[#dee0e3]/60 rounded-bl-sm shadow-[0_2px_6px_rgba(31,35,41,0.02)]'
                      }`}
                    >
                      <div className="whitespace-pre-wrap break-words">{renderContent(displayContent)}</div>
                      {msg.artifacts && msg.artifacts.length > 0 && (
                        <div className={`mt-3.5 pt-3.5 border-t space-y-2.5 ${isHuman ? 'border-white/20' : 'border-gray-200/80'}`}>
                          {msg.artifacts.map((artifact) => (
                            <button
                              key={artifact.id}
                              type="button"
                              onClick={() => onOpenArtifact?.(artifact)}
                              className={`w-full text-left flex items-center gap-3 rounded-xl border px-3.5 py-3 transition-premium cursor-pointer ${
                                isHuman
                                  ? 'border-white/10 bg-white/10 hover:bg-white/20 hover:border-white/20 text-white'
                                  : 'border-[#dee0e3] bg-white hover:border-[#3370ff] hover:bg-[#e8f3ff]/30 text-[#1f2329]'
                              }`}
                            >
                              <span className={`w-9.5 h-9.5 rounded-lg border flex items-center justify-center text-sm font-bold flex-shrink-0 shadow-sm ${
                                isHuman
                                  ? 'bg-white/15 border-white/10 text-white'
                                  : 'bg-[#e8f3ff] border-[#3370ff]/10 text-[#3370ff]'
                              }`}>
                                {artifactIcon(artifact.kind)}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className={`block text-xs font-bold truncate ${isHuman ? 'text-white' : 'text-[#1f2329]'}`}>{artifact.title}</span>
                                <span className={`block text-[10px] mt-0.5 font-medium ${isHuman ? 'text-white/70' : 'text-[#646a73]'}`}>
                                  {artifactLabel(artifact.kind)} · v{artifact.latestVersion.version} · {artifact.versionCount} 个版本
                                </span>
                              </span>
                              <span className={`text-[11px] font-bold ${isHuman ? 'text-white' : 'text-[#3370ff]'}`}>打开</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Time */}
                    <span className={`text-[9px] font-medium text-[#8f959e] mt-1.5 ${isHuman ? 'mr-1' : 'ml-1'}`}>
                      {formatTime(msg.createdAt)}
                    </span>
                  </div>

                  {isHuman && (
                    <div className="ml-3 mt-1.5 transition-transform group-hover/msg:scale-105 duration-200">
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
          <div className="flex justify-start mb-5 animate-pulse">
            <div className="mr-3 mt-1.5">
              <Avatar name={currentTyping[0]?.agentName || 'Agent'} isAgent={true} />
            </div>
            <div className="bg-white px-4.5 py-3 rounded-2xl rounded-bl-sm border border-[#dee0e3]/60 shadow-[0_2px_8px_rgba(31,35,41,0.03)]">
              <div className="text-[10px] font-semibold text-[#646a73] mb-2 flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-ping" />
                {currentTyping.map((t) => t.agentName).join(', ')} 正在输入
              </div>
              <div className="flex gap-1 items-center h-3 pl-1">
                <span
                  className="w-1.5 h-1.5 bg-[#8f959e] rounded-full animate-bounce"
                  style={{ animationDelay: '0ms' }}
                />
                <span
                  className="w-1.5 h-1.5 bg-[#8f959e] rounded-full animate-bounce"
                  style={{ animationDelay: '150ms' }}
                />
                <span
                  className="w-1.5 h-1.5 bg-[#8f959e] rounded-full animate-bounce"
                  style={{ animationDelay: '300ms' }}
                />
              </div>
            </div>
          </div>
        )}
        </div>

        <div ref={bottomRef} />
      </div>
    </div>
  );
}
